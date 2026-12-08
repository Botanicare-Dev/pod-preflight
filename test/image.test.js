import test from "node:test";
import assert from "node:assert/strict";
import { inspectImage, detectFormat } from "../lib/image.js";
import { makePng, makeJpegHeader } from "./helpers.js";

test("detects formats", () => {
  assert.equal(detectFormat(makePng(2, 2, () => [0, 0, 0, 255])), "png");
  assert.equal(detectFormat(makeJpegHeader(10, 10)), "jpeg");
  assert.equal(detectFormat(Buffer.from("RIFF0000WEBPVP8 ")), "webp");
  assert.equal(detectFormat(Buffer.from("hello")), "unknown");
});

test("PNG header, DPI, sRGB and alpha analysis with all filter types", () => {
  // 40x30 canvas, opaque red block at x 10..19, y 5..14, rest transparent
  const png = makePng(40, 30, (x, y) => (x >= 10 && x < 20 && y >= 5 && y < 15 ? [255, 0, 0, 255] : [0, 0, 0, 0]), { dpi: 300, srgb: true });
  const img = inspectImage(png);
  assert.equal(img.width, 40); assert.equal(img.height, 30);
  assert.equal(img.colorType, "rgba"); assert.equal(img.hasAlphaChannel, true);
  assert.deepEqual(img.dpi, { x: 300, y: 300 });
  assert.equal(img.colorProfile, "sRGB");
  assert.deepEqual(img.analysis.visibleArtwork, { x: 10, y: 5, width: 10, height: 10 });
  assert.equal(img.analysis.transparentPixelPct, +((1 - 100 / 1200) * 100).toFixed(2));
  assert.equal(img.analysis.cornerBackground, "transparent");
});

test("opaque white background is detected", () => {
  const img = inspectImage(makePng(20, 20, (x, y) => (x > 5 && x < 15 ? [0, 0, 0, 255] : [255, 255, 255, 255])));
  assert.equal(img.analysis.transparentPixelPct, 0);
  assert.equal(img.analysis.allCornersOpaque, true);
  assert.equal(img.analysis.cornerBackground, "white");
});

test("RGB PNG has no alpha", () => {
  const img = inspectImage(makePng(8, 8, () => [10, 20, 30], { colorType: 2 }));
  assert.equal(img.hasAlphaChannel, false);
  assert.equal(img.analysis.cornerBackground, "other");
});

test("JPEG header parse incl. CMYK", () => {
  const j = inspectImage(makeJpegHeader(4500, 5400));
  assert.equal(j.width, 4500); assert.equal(j.height, 5400); assert.deepEqual(j.dpi, { x: 300, y: 300 });
  assert.equal(inspectImage(makeJpegHeader(100, 100, 4)).isRgbFamily, false);
});

test("truncated PNG does not crash inspection", () => {
  const png = makePng(10, 10, () => [0, 0, 0, 255]);
  const img = inspectImage(png.subarray(0, 40));
  assert.equal(img.width, 10);
  assert.ok(img.analysis.skipped);
});
