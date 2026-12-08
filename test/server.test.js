import test from "node:test";
import assert from "node:assert/strict";
import { handleBody, TOOLS } from "../lib/server.js";
import { readStats } from "../lib/usage.js";
import { isPrivateIp, normalizeShareLink, fetchImage } from "../lib/fetch.js";
import handler from "../api/mcp.js";
import { makePng } from "./helpers.js";

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

test("initialize negotiates protocol version", async () => {
  const r = await handleBody(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Test Client", version: "1" } }));
  assert.equal(r.result.protocolVersion, "2025-06-18");
  assert.equal(r.result.serverInfo.name, "pod-preflight");
  assert.ok(r.result.capabilities.tools);
  const r2 = await handleBody(rpc("initialize", { protocolVersion: "1999-01-01" }));
  assert.equal(r2.result.protocolVersion, "2025-11-25");
});

test("notifications get no response; unknown methods error", async () => {
  assert.equal(await handleBody({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const r = await handleBody(rpc("nope/nope"));
  assert.equal(r.error.code, -32601);
  const bad = await handleBody({ foo: 1 });
  assert.equal(bad.error.code, -32600);
});

test("tools/list returns all tools with schemas and read-only annotations", async () => {
  const r = await handleBody(rpc("tools/list"));
  assert.equal(r.result.tools.length, TOOLS.length);
  for (const t of r.result.tools) { assert.equal(t.inputSchema.type, "object"); assert.equal(t.annotations.readOnlyHint, true); assert.ok(t.description.length > 40); }
});

test("tools/call check_artwork with base64 PNG", async () => {
  const png = makePng(60, 72, (x, y) => (x > 10 && x < 50 && y > 10 && y < 60 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
  const r = await handleBody(rpc("tools/call", { name: "check_artwork", arguments: { image_base64: png.toString("base64"), platforms: ["merch_on_demand", "teepublic"] } }));
  assert.equal(r.result.isError, false);
  assert.equal(r.result.structuredContent.results.length, 2);
  assert.equal(r.result.structuredContent.results[1].status, "fail"); // too small for TeePublic
  assert.match(r.result.content[0].text, /PNG 60x72/);
});

test("tools/call check_artwork via URL uses fetcher", async () => {
  const png = makePng(10, 10, () => [0, 0, 0, 0]);
  const { callTool } = await import("../lib/server.js");
  const out = await callTool("check_artwork", { image_url: "https://example.com/a.png" }, { fetchImage: async () => png });
  assert.ok(out.data.results.every((r) => r.status === "fail")); // empty image
});

test("tool errors are returned as isError results, unknown tool is a protocol error", async () => {
  const r = await handleBody(rpc("tools/call", { name: "check_artwork", arguments: {} }));
  assert.equal(r.result.isError, true);
  const u = await handleBody(rpc("tools/call", { name: "nope", arguments: {} }));
  assert.equal(u.error.code, -32602);
});

test("batch requests", async () => {
  const r = await handleBody([rpc("ping", {}, 1), { jsonrpc: "2.0", method: "notifications/initialized" }, rpc("tools/call", { name: "etsy_fees", arguments: { item_price: 25, shipping_price: 5 } }, 2)]);
  assert.equal(r.length, 2);
  assert.equal(r[1].result.structuredContent.fees.total, 3.3);
});

test("usage counts land in memory stats without personal data", async () => {
  await handleBody(rpc("tools/call", { name: "print_size", arguments: { width_px: 4500, height_px: 5400 } }));
  const s = await readStats(1);
  assert.ok(s.byTool.print_size >= 1);
  assert.ok(s.byClient["test-client"] >= 1);
  const text = JSON.stringify(s);
  assert.ok(!text.includes("4500"));
});

test("SSRF guard and share-link normalisation", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.ok(isPrivateIp(ip), ip);
  assert.ok(!isPrivateIp("8.8.8.8"));
  await assert.rejects(fetchImage("http://127.0.0.1/a.png"), /public/);
  await assert.rejects(fetchImage("file:///etc/passwd"), /http/);
  assert.equal(normalizeShareLink("https://drive.google.com/file/d/abc123/view?usp=sharing"), "https://drive.google.com/uc?export=download&id=abc123");
  assert.match(normalizeShareLink("https://www.dropbox.com/s/x/a.png?dl=0"), /dl=1/);
});

function mockRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.status = (c) => { res.statusCode = c; return res; };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; return res; };
  res.json = (o) => { res.body = JSON.stringify(o); return res; };
  res.send = (s) => { res.body = s; return res; };
  res.end = () => res;
  return res;
}

test("HTTP handler: POST, notification 202, GET info, SSE GET 405, parse error", async () => {
  let res = mockRes();
  await handler({ method: "POST", headers: {}, body: rpc("tools/list") }, res);
  assert.equal(res.statusCode, 200); assert.equal(JSON.parse(res.body).result.tools.length, TOOLS.length);
  res = mockRes();
  await handler({ method: "POST", headers: {}, body: { jsonrpc: "2.0", method: "notifications/initialized" } }, res);
  assert.equal(res.statusCode, 202);
  res = mockRes();
  await handler({ method: "GET", headers: { accept: "text/event-stream" } }, res);
  assert.equal(res.statusCode, 405);
  res = mockRes();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 200);
  res = mockRes();
  await handler({ method: "POST", headers: {}, body: "{not json" }, res);
  assert.equal(res.statusCode, 400);
});

test("flush is a no-op without a blob store", async () => {
  const { flush } = await import("../lib/usage.js");
  await flush();
});

test("stats endpoint returns only aggregate fields and generic errors", async () => {
  const statsHandler = (await import("../api/stats.js")).default;
  function mockRes() {
    const res = { statusCode: 200, headers: {}, body: undefined };
    res.status = (c) => { res.statusCode = c; return res; };
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; return res; };
    res.json = (o) => { res.body = JSON.stringify(o); return res; };
    res.send = (s) => { res.body = s; return res; };
    res.end = () => res;
    return res;
  }
  let res = mockRes();
  await statsHandler({ method: "GET", url: "/stats?days=7&trace=secret-should-not-echo" }, res);
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.deepEqual(Object.keys(body).sort(), ["byClick", "byClient", "byDay", "byTool", "from", "source", "to", "totals"].sort());
  assert.ok(!JSON.stringify(body).includes("secret-should-not-echo"));
  assert.ok(!JSON.stringify(body).includes("BLOB_"));
  assert.equal(typeof body.totals.toolCalls, "number");
  res = mockRes();
  await statsHandler({ method: "POST", url: "/stats" }, res);
  assert.equal(res.statusCode, 405);
});
