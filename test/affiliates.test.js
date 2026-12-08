import test from "node:test";
import assert from "node:assert/strict";
import { PARTNERS, affiliateSlots, activeAffiliates, affiliateBlock, cleanUrl, DISCLOSURE, TOOL_AFFILIATES } from "../lib/affiliates.js";
import { makePng } from "./helpers.js";
import { handleBody } from "../lib/server.js";
import { readStats } from "../lib/usage.js";
import goHandler from "../api/go.js";

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

function mockRes() {
  const res = { statusCode: 200, headers: {}, body: undefined, redirected: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; return res; };
  res.send = (s) => { res.body = s; return res; };
  res.end = () => res;
  res.redirect = (c, url) => { res.statusCode = c; res.redirected = url; return res; };
  return res;
}

const withEnv = async (vars, fn) => {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
};
const ALL_EMPTY = Object.fromEntries(PARTNERS.map((p) => [p.env, undefined]));

test("POD affiliate slots exist for Printful, Printify, Gelato, Creative Fabrica and Kittl, empty by default", async () => {
  await withEnv(ALL_EMPTY, () => {
    assert.deepEqual(PARTNERS.map((p) => p.env), [
      "AFFILIATE_PRINTFUL_URL", "AFFILIATE_PRINTIFY_URL", "AFFILIATE_GELATO_URL", "AFFILIATE_CREATIVE_FABRICA_URL", "AFFILIATE_KITTL_URL",
    ]);
    assert.ok(Object.values(affiliateSlots()).every((s) => s.url === ""));
    assert.deepEqual(activeAffiliates(), []);
    assert.equal(affiliateBlock(), null);
  });
});

test("only http(s) URLs are accepted as affiliate links", () => {
  assert.equal(cleanUrl("https://www.printful.com/a/xyz?utm=1"), "https://www.printful.com/a/xyz?utm=1");
  assert.equal(cleanUrl("  http://example.com/  "), "http://example.com/");
  for (const bad of ["", "javascript:alert(1)", "ftp://x.com", "not a url", "https://user:pw@example.com/"]) assert.equal(cleanUrl(bad), "", bad);
});

test("tool results are unchanged while no affiliate link is configured", async () => {
  await withEnv(ALL_EMPTY, async () => {
    const r = await handleBody(rpc("tools/call", { name: "print_size", arguments: { width_px: 3000, height_px: 3000 } }));
    assert.doesNotMatch(r.result.content[0].text, /affiliate/i);
    assert.equal(r.result.structuredContent.affiliate_links, undefined);
  });
});

test("partner-to-tool map: only artwork/spec results carry links; calculators and listing checks never do", () => {
  assert.deepEqual(TOOL_AFFILIATES, {
    check_artwork: ["printful", "printify", "gelato", "creative_fabrica", "kittl"],
    get_platform_specs: ["printful", "printify", "gelato"],
  });
  for (const t of ["print_size", "etsy_fees", "check_listing"]) assert.equal(TOOL_AFFILIATES[t], undefined);
});

test("configured POD affiliate links appear after a disclosure on get_platform_specs, via /go/ tracking links", async () => {
  await withEnv({ ...ALL_EMPTY, AFFILIATE_PRINTFUL_URL: "https://www.printful.com/a/SECRETREF", AFFILIATE_PRINTIFY_URL: "https://partnerstack.example/printify?ref=abc" }, async () => {
    const r = await handleBody(rpc("tools/call", { name: "get_platform_specs", arguments: {} }));
    const text = r.result.content[0].text;
    assert.ok(text.includes(DISCLOSURE));
    assert.ok(text.indexOf(DISCLOSURE) < text.indexOf("https://pod-preflight.vercel.app/go/printful"), "disclosure before first link");
    assert.match(text, /Printful .*affiliate link: https:\/\/pod-preflight\.vercel\.app\/go\/printful/);
    assert.match(text, /Printify .*affiliate link: https:\/\/pod-preflight\.vercel\.app\/go\/printify/);
    assert.doesNotMatch(text, /SECRETREF|partnerstack\.example/); // raw affiliate URLs are not exposed in text
    assert.deepEqual(r.result.structuredContent.affiliate_links.map((l) => l.id), ["printful", "printify"]);
    assert.equal(r.result.structuredContent.affiliate_disclosure, DISCLOSURE);
  });
});

test("check_artwork shows Creative Fabrica (and Kittl/POD printers when configured)", async () => {
  const png = makePng(60, 72, (x, y) => (x > 10 && x < 50 && y > 10 && y < 60 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
  await withEnv({ ...ALL_EMPTY, AFFILIATE_CREATIVE_FABRICA_URL: "https://www.creativefabrica.com/ref/TEST/" , AFFILIATE_KITTL_URL: "https://www.kittl.com/?ref=T" }, async () => {
    const r = await handleBody(rpc("tools/call", { name: "check_artwork", arguments: { image_base64: png.toString("base64") } }));
    assert.equal(r.result.isError, false);
    const text = r.result.content[0].text;
    assert.ok(text.includes(DISCLOSURE));
    assert.deepEqual(r.result.structuredContent.affiliate_links.map((l) => l.id), ["creative_fabrica", "kittl"]);
    assert.match(text, /affiliate link: https:\/\/pod-preflight\.vercel\.app\/go\/creative_fabrica/);
  });
});

test("print_size, etsy_fees and check_listing never show affiliate links or the disclosure", async () => {
  const all = { AFFILIATE_PRINTFUL_URL: "https://www.printful.com/a/x", AFFILIATE_PRINTIFY_URL: "https://printify.com/?r=x", AFFILIATE_GELATO_URL: "https://gelato.com/?r=x", AFFILIATE_CREATIVE_FABRICA_URL: "https://www.creativefabrica.com/ref/x/", AFFILIATE_KITTL_URL: "https://www.kittl.com/?r=x" };
  await withEnv(all, async () => {
    for (const [name, args] of [["print_size", { width_px: 3000, height_px: 3000 }], ["etsy_fees", { item_price: 20 }], ["check_listing", { platform: "etsy", title: "Cat shirt" }]]) {
      const r = await handleBody(rpc("tools/call", { name, arguments: args }));
      assert.equal(r.result.isError, false, name);
      assert.doesNotMatch(r.result.content[0].text, /affiliate|\/go\//i, name);
      assert.equal(r.result.structuredContent.affiliate_links, undefined, name);
      assert.equal(r.result.structuredContent.affiliate_disclosure, undefined, name);
    }
    // get_platform_specs with only design-asset partners configured: no links either
  });
  await withEnv({ ...ALL_EMPTY, AFFILIATE_CREATIVE_FABRICA_URL: "https://www.creativefabrica.com/ref/x/" }, async () => {
    const r = await handleBody(rpc("tools/call", { name: "get_platform_specs", arguments: {} }));
    assert.doesNotMatch(r.result.content[0].text, /affiliate/i);
    assert.equal(affiliateBlock("get_platform_specs"), null);
    assert.ok(affiliateBlock("check_artwork"));
  });
});

test("errors do not carry affiliate links", async () => {
  await withEnv({ ...ALL_EMPTY, AFFILIATE_PRINTFUL_URL: "https://www.printful.com/a/x" }, async () => {
    const r = await handleBody(rpc("tools/call", { name: "check_artwork", arguments: {} }));
    assert.equal(r.result.isError, true);
    assert.doesNotMatch(r.result.content[0].text, /affiliate/i);
  });
});

test("/go/<id>: 404 when unset, 302 + click count when set, HEAD not counted, bad methods rejected", async () => {
  await withEnv({ ...ALL_EMPTY, AFFILIATE_GELATO_URL: "https://www.gelato.com/?ref=TEST123" }, async () => {
    let res = mockRes();
    await goHandler({ method: "GET", url: "/api/go?id=printful" }, res);
    assert.equal(res.statusCode, 404);

    res = mockRes();
    await goHandler({ method: "GET", url: "/api/go?id=gelato" }, res);
    assert.equal(res.statusCode, 302);
    assert.equal(res.redirected, "https://www.gelato.com/?ref=TEST123");
    assert.equal(res.headers["cache-control"], "no-store");

    res = mockRes();
    await goHandler({ method: "HEAD", url: "/api/go?id=gelato" }, res);
    assert.equal(res.statusCode, 302);

    res = mockRes();
    await goHandler({ method: "POST", url: "/api/go?id=gelato" }, res);
    assert.equal(res.statusCode, 405);

    res = mockRes();
    await goHandler({ method: "GET", url: "/api/go?id=__proto__" }, res);
    assert.equal(res.statusCode, 404);

    const s = await readStats(1);
    assert.equal(s.byClick.gelato, 1);
  });
});

test("invalid affiliate env value is treated as unset", async () => {
  await withEnv({ ...ALL_EMPTY, AFFILIATE_KITTL_URL: "javascript:alert(1)" }, async () => {
    const res = mockRes();
    await goHandler({ method: "GET", url: "/api/go?id=kittl" }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(affiliateBlock(), null);
  });
});
