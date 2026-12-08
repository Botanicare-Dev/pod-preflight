import { PLATFORMS } from "./specs.js";

const fmtMB = (b) => (b / (1024 * 1024)).toFixed(1) + " MB";

// Compare an inspected image against one platform/product. Returns {status, checks[]}.
export function checkAgainstPlatform(img, platformId, productId) {
  const p = PLATFORMS[platformId];
  if (!p) throw new Error(`Unknown platform "${platformId}"`);
  const product = productId || p.defaultProduct;
  const prod = p.products[product];
  if (!prod) throw new Error(`Unknown product "${product}" for ${platformId}`);
  const checks = [];
  const add = (level, rule, message) => checks.push({ level, rule, message });

  if (!p.formats.includes(img.format)) {
    add("fail", "format", `${p.name} accepts ${p.formats.join(", ").toUpperCase()}; this file is ${img.format.toUpperCase()}. Re-export as PNG.`);
    return finish(platformId, product, checks);
  }
  add("pass", "format", `${img.format.toUpperCase()} is accepted.`);

  if (p.maxFileBytes) {
    if (img.fileSizeBytes > p.maxFileBytes) add("fail", "file_size", `File is ${fmtMB(img.fileSizeBytes)}; the limit is ${fmtMB(p.maxFileBytes)}. Trim transparent margins or reduce bit depth.`);
    else if (img.fileSizeBytes > p.maxFileBytes * 0.9) add("warn", "file_size", `File is ${fmtMB(img.fileSizeBytes)}, close to the ${fmtMB(p.maxFileBytes)} limit.`);
    else add("pass", "file_size", `${fmtMB(img.fileSizeBytes)} is under the ${fmtMB(p.maxFileBytes)} limit.`);
  }

  const { width: w, height: h } = img;
  if (p.maxSidePx && (w > p.maxSidePx || h > p.maxSidePx)) add("fail", "max_dimensions", `${w}x${h} px exceeds the ${p.maxSidePx} px per side limit.`);
  if (p.hardMinPx && (w < p.hardMinPx.width || h < p.hardMinPx.height)) add("fail", "min_dimensions", `${w}x${h} px is below the hard minimum of ${p.hardMinPx.width}x${p.hardMinPx.height}.`);

  const vis = img.analysis && img.analysis.visibleArtwork;
  let mw = w, mh = h, measured = "full file";
  if (p.measureVisibleArtwork && vis) { mw = vis.width; mh = vis.height; measured = "visible artwork (outer transparent pixels excluded)"; }
  if (prod.min) {
    if (mw < prod.min.width || mh < prod.min.height) add("fail", "product_min_size", `${product}: needs at least ${prod.min.width}x${prod.min.height} px; ${measured} is ${mw}x${mh}.`);
    else add("pass", "product_min_size", `${product}: ${measured} ${mw}x${mh} meets the ${prod.min.width}x${prod.min.height} minimum.`);
  }
  if (prod.recommended) {
    if (w < prod.recommended.width && h < prod.recommended.height) add("warn", "recommended_size", `${product}: recommended working size is ${prod.recommended.width}x${prod.recommended.height}; this file is ${w}x${h} and will print softer or smaller. Never upscale; re-export from the source.`);
    else add("pass", "recommended_size", `${product}: size is at or near the recommended ${prod.recommended.width}x${prod.recommended.height}.`);
  }
  if (prod.printAreaIn && p.minDpiOverPrintArea) {
    const eff = Math.min(w / prod.printAreaIn.width, h / prod.printAreaIn.height);
    if (eff < p.minDpiOverPrintArea) add("fail", "effective_dpi", `Filling the ${prod.printAreaIn.width}x${prod.printAreaIn.height} in print area gives ${eff.toFixed(0)} DPI; the floor is ${p.minDpiOverPrintArea}.`);
    else add("pass", "effective_dpi", `Effective resolution over the full print area is ${eff.toFixed(0)} DPI.`);
  }

  const needsAlpha = /required|recommended/.test(p.transparency);
  const strict = /required/.test(p.transparency);
  if (needsAlpha) {
    const a = img.analysis || {};
    if (!img.hasAlphaChannel) add(strict ? "fail" : "warn", "transparency", `No transparency. ${p.name}: ${p.transparency}.`);
    else if (a.skipped) add("info", "transparency", `File has an alpha channel (pixel check skipped: ${a.skipped}).`);
    else if (a.transparentPixelPct === 0 && a.allCornersOpaque) add(strict ? "fail" : "warn", "transparency", `File has an alpha channel but no transparent pixels; the ${a.cornerBackground} background will print as a box.`);
    else add("pass", "transparency", `${a.transparentPixelPct}% of pixels are transparent.`);
    if (a.semiTransparentPixelPct > 15) add("warn", "semi_transparency", `${a.semiTransparentPixelPct}% of pixels are semi-transparent; soft fades often print blotchy on DTG. Consider halftones or solid edges.`);
  }

  if (img.analysis && img.analysis.visibleArtwork && !p.measureVisibleArtwork) {
    const v = img.analysis.visibleArtwork;
    const marginPct = 100 - ((v.width * v.height) / (w * h)) * 100;
    if (marginPct > 35) add(platformId === "merch_on_demand" ? "warn" : "info", "transparent_margin", `Visible artwork is only ${v.width}x${v.height} of the ${w}x${h} canvas (${marginPct.toFixed(0)}% empty). ${platformId === "merch_on_demand" ? "Trim it so Merch centers the art correctly." : "Trimming can let the platform scale the art larger."}`);
  }
  if (img.analysis && img.analysis.visibleArtwork === null) add("fail", "empty", "The image is fully transparent; there is nothing to print.");

  if (img.isRgbFamily === false) add("fail", "color_mode", `File is CMYK; ${p.name} expects ${p.colorMode}.`);
  if (img.bitDepth === 16 && platformId === "merch_on_demand") add("warn", "bit_depth", "16-bit PNG: Merch recommends 8 bits per channel, which also halves file size.");
  if (img.colorProfile && img.colorProfile !== "none" && img.colorProfile !== "sRGB" && !/srgb/i.test(img.colorProfile)) add("info", "color_profile", `Embedded profile "${img.colorProfile}". Convert to sRGB if colours look off in the preview.`);
  return finish(platformId, product, checks);
}

function finish(platform, product, checks) {
  const status = checks.some((c) => c.level === "fail") ? "fail" : checks.some((c) => c.level === "warn") ? "warn" : "pass";
  return { platform, platformName: PLATFORMS[platform].name, product, status, checks };
}

// Print size math.
export function printSize({ width_px, height_px, dpi, print_width_in, print_height_in }) {
  const out = {};
  if (width_px && height_px) {
    out.maxPrintInches = {
      at300dpi: { width: +(width_px / 300).toFixed(2), height: +(height_px / 300).toFixed(2) },
      at150dpi: { width: +(width_px / 150).toFixed(2), height: +(height_px / 150).toFixed(2) },
    };
    if (dpi) out.atRequestedDpi = { dpi, width: +(width_px / dpi).toFixed(2), height: +(height_px / dpi).toFixed(2) };
  }
  if (print_width_in && print_height_in) {
    const d = dpi || 300;
    out.pixelsNeeded = { dpi: d, width: Math.ceil(print_width_in * d), height: Math.ceil(print_height_in * d) };
    if (width_px && height_px) out.effectiveDpiAtThatSize = Math.floor(Math.min(width_px / print_width_in, height_px / print_height_in));
  }
  if (!Object.keys(out).length) throw new Error("Give width_px and height_px, or print_width_in and print_height_in.");
  return out;
}
