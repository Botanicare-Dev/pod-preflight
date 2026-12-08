import test from "node:test";
import assert from "node:assert/strict";
import { checkAgainstPlatform, printSize } from "../lib/checks.js";
import { getSpecs, PLATFORM_IDS } from "../lib/specs.js";

const base = { format: "png", fileSizeBytes: 5 * 1048576, width: 4500, height: 5400, bitDepth: 8, hasAlphaChannel: true, isRgbFamily: true, colorProfile: "sRGB",
  analysis: { transparentPixelPct: 40, semiTransparentPixelPct: 1, visibleArtwork: { x: 0, y: 0, width: 4500, height: 5000 }, allCornersOpaque: false, cornerBackground: "transparent" } };

test("good Merch file passes", () => {
  const r = checkAgainstPlatform(base, "merch_on_demand");
  assert.equal(r.status, "pass", JSON.stringify(r.checks));
});

test("Merch: webp fails, oversize fails, tiny fails, 16-bit warns, untrimmed warns", () => {
  assert.equal(checkAgainstPlatform({ ...base, format: "webp" }, "merch_on_demand").status, "fail");
  assert.equal(checkAgainstPlatform({ ...base, fileSizeBytes: 30 * 1048576 }, "merch_on_demand").status, "fail");
  assert.equal(checkAgainstPlatform({ ...base, width: 400, height: 400 }, "merch_on_demand").status, "fail");
  assert.equal(checkAgainstPlatform({ ...base, bitDepth: 16 }, "merch_on_demand").status, "warn");
  const r = checkAgainstPlatform({ ...base, analysis: { ...base.analysis, visibleArtwork: { x: 1000, y: 1000, width: 2000, height: 2000 } } }, "merch_on_demand");
  assert.ok(r.checks.some((c) => c.rule === "transparent_margin" && c.level === "warn"));
});

test("white box background fails where transparency is required", () => {
  const img = { ...base, analysis: { ...base.analysis, transparentPixelPct: 0, allCornersOpaque: true, cornerBackground: "white" } };
  const r = checkAgainstPlatform(img, "teepublic");
  assert.equal(r.status, "fail");
  assert.ok(r.checks.some((c) => c.rule === "transparency" && /white/.test(c.message)));
});

test("Redbubble per-product minimums", () => {
  const small = { ...base, width: 3000, height: 4000 };
  assert.equal(checkAgainstPlatform(small, "redbubble", "graphic_tshirt").status, "fail");
  assert.notEqual(checkAgainstPlatform(small, "redbubble", "premium_tshirt").status, "fail");
});

test("TeePublic measures visible artwork", () => {
  const img = { ...base, analysis: { ...base.analysis, visibleArtwork: { x: 0, y: 0, width: 1200, height: 1500 } } };
  const r = checkAgainstPlatform(img, "teepublic");
  assert.equal(r.status, "fail");
});

test("Printful effective DPI", () => {
  assert.equal(checkAgainstPlatform({ ...base, width: 1800, height: 2160 }, "printful").status, "fail");
  assert.notEqual(checkAgainstPlatform({ ...base, width: 2400, height: 2880 }, "printful").status, "fail");
});

test("CMYK JPEG fails", () => {
  const r = checkAgainstPlatform({ ...base, format: "jpeg", hasAlphaChannel: false, isRgbFamily: false, analysis: { skipped: "JPEG" } }, "printful");
  assert.equal(r.status, "fail");
});

test("specs lookup", () => {
  assert.equal(getSpecs().length, PLATFORM_IDS.length);
  assert.equal(getSpecs("redbubble", "premium_tshirt").products.premium_tshirt.min.width, 2875);
  assert.throws(() => getSpecs("nope"));
  for (const id of PLATFORM_IDS) { const s = getSpecs(id); assert.ok(s.sources.length); assert.ok(s.verified); }
});

test("print size math", () => {
  const r = printSize({ width_px: 4500, height_px: 5400 });
  assert.deepEqual(r.maxPrintInches.at300dpi, { width: 15, height: 18 });
  assert.deepEqual(printSize({ print_width_in: 12, print_height_in: 16, dpi: 300 }).pixelsNeeded, { dpi: 300, width: 3600, height: 4800 });
  assert.equal(printSize({ width_px: 3000, height_px: 3600, print_width_in: 15, print_height_in: 18 }).effectiveDpiAtThatSize, 200);
  assert.throws(() => printSize({}));
});
