// Image inspection for print-on-demand artwork. No native deps: parses PNG/JPEG headers
// and decodes PNG pixels (zlib is built into Node) to measure transparency and trim margins.
import { inflateSync } from "node:zlib";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const MAX_DECODE_PIXELS = 45_000_000; // ~6700x6700; keeps memory well under 1 GB

export function detectFormat(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf.length >= 6 && (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a")) return "gif";
  if (buf.length >= 4 && buf.toString("ascii", 0, 4) === "%PDF") return "pdf";
  if (buf.length >= 12 && buf.toString("ascii", 4, 8) === "ftyp") return "heic_or_avif";
  if (buf.length >= 4 && (buf.toString("ascii", 0, 4) === "II*\0" || buf.toString("ascii", 0, 4) === "MM\0*")) return "tiff";
  return "unknown";
}

const COLOR_TYPES = { 0: "grayscale", 2: "rgb", 3: "palette", 4: "grayscale_alpha", 6: "rgba" };
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function parsePng(buf) {
  let off = 8;
  const info = { format: "png", fileSizeBytes: buf.length, dpi: null, colorProfile: "none", hasTrns: false };
  const idat = [];
  let palette = null, trns = null;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      info.width = data.readUInt32BE(0);
      info.height = data.readUInt32BE(4);
      info.bitDepth = data[8];
      info.colorTypeCode = data[9];
      info.colorType = COLOR_TYPES[data[9]] ?? "unknown";
      info.interlaced = data[12] === 1;
    } else if (type === "pHYs" && len >= 9) {
      const x = data.readUInt32BE(0), y = data.readUInt32BE(4), unit = data[8];
      if (unit === 1) info.dpi = { x: Math.round(x * 0.0254), y: Math.round(y * 0.0254) };
    } else if (type === "sRGB") {
      info.colorProfile = "sRGB";
    } else if (type === "iCCP") {
      const nul = data.indexOf(0);
      info.colorProfile = "ICC: " + data.toString("latin1", 0, nul > 0 ? Math.min(nul, 79) : 0);
    } else if (type === "PLTE") {
      palette = data;
    } else if (type === "tRNS") {
      trns = data; info.hasTrns = true;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") break;
    off += 12 + len;
  }
  if (!info.width) throw new Error("PNG has no IHDR header (file is damaged)");
  info.hasAlphaChannel = info.colorTypeCode === 4 || info.colorTypeCode === 6 || info.hasTrns;
  info.isRgbFamily = true; // PNG has no CMYK
  info._idat = idat; info._palette = palette; info._trns = trns;
  return info;
}

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Returns per-pixel alpha analysis for non-interlaced PNGs.
export function analyzePngAlpha(info) {
  const { width: w, height: h, bitDepth: bd, colorTypeCode: ct } = info;
  if (info.interlaced) return { skipped: "interlaced PNG; pixel analysis not supported" };
  if (w * h > MAX_DECODE_PIXELS) return { skipped: `image too large to analyse (${w}x${h})` };
  const raw = inflateSync(Buffer.concat(info._idat));
  const channels = CHANNELS[ct];
  const bitsPP = channels * bd;
  const bpp = Math.max(1, bitsPP >> 3);
  const stride = Math.ceil((w * bitsPP) / 8);
  if (raw.length < h * (stride + 1)) throw new Error("PNG pixel data is truncated");
  let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  const trnsAlpha = ct === 3 && info._trns ? info._trns : null;
  let keyGray = null, keyRgb = null;
  if (info._trns && ct === 0) keyGray = info._trns.readUInt16BE(0);
  if (info._trns && ct === 2) keyRgb = [info._trns.readUInt16BE(0), info._trns.readUInt16BE(2), info._trns.readUInt16BE(4)];
  let transparent = 0, partial = 0, minX = w, minY = h, maxX = -1, maxY = -1;
  const corners = [];
  for (let y = 0; y < h; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: v = x + paeth(a, b, c); break;
        default: throw new Error(`bad PNG filter ${filter}`);
      }
      cur[i] = v & 0xff;
    }
    for (let px = 0; px < w; px++) {
      let alpha = 255, rgb = null;
      if (ct === 6) {
        const o = px * (bd === 16 ? 8 : 4);
        alpha = cur[o + (bd === 16 ? 6 : 3)];
        if ((y === 0 || y === h - 1) && (px === 0 || px === w - 1)) rgb = [cur[o], cur[o + (bd === 16 ? 2 : 1)], cur[o + (bd === 16 ? 4 : 2)]];
      } else if (ct === 4) {
        const o = px * (bd === 16 ? 4 : 2);
        alpha = cur[o + (bd === 16 ? 2 : 1)];
        if ((y === 0 || y === h - 1) && (px === 0 || px === w - 1)) rgb = [cur[o], cur[o], cur[o]];
      } else if (ct === 2) {
        const o = px * (bd === 16 ? 6 : 3);
        const r = bd === 16 ? cur.readUInt16BE(o) : cur[o], g = bd === 16 ? cur.readUInt16BE(o + 2) : cur[o + 1], bl = bd === 16 ? cur.readUInt16BE(o + 4) : cur[o + 2];
        if (keyRgb && r === keyRgb[0] && g === keyRgb[1] && bl === keyRgb[2]) alpha = 0;
        if ((y === 0 || y === h - 1) && (px === 0 || px === w - 1)) rgb = bd === 16 ? [cur[o], cur[o + 2], cur[o + 4]] : [r, g, bl];
      } else if (ct === 0) {
        let gv;
        if (bd === 16) gv = cur.readUInt16BE(px * 2);
        else { const bitOff = px * bd; gv = (cur[bitOff >> 3] >> (8 - bd - (bitOff & 7))) & ((1 << bd) - 1); }
        if (keyGray !== null && gv === keyGray) alpha = 0;
        if ((y === 0 || y === h - 1) && (px === 0 || px === w - 1)) { const g8 = bd === 16 ? gv >> 8 : Math.round((gv * 255) / ((1 << bd) - 1)); rgb = [g8, g8, g8]; }
      } else if (ct === 3) {
        const bitOff = px * bd;
        const idx = bd === 8 ? cur[px] : (cur[bitOff >> 3] >> (8 - bd - (bitOff & 7))) & ((1 << bd) - 1);
        alpha = trnsAlpha && idx < trnsAlpha.length ? trnsAlpha[idx] : 255;
        if ((y === 0 || y === h - 1) && (px === 0 || px === w - 1) && info._palette) rgb = [info._palette[idx * 3], info._palette[idx * 3 + 1], info._palette[idx * 3 + 2]];
      }
      if (rgb) corners.push({ rgb, alpha });
      if (alpha === 0) { transparent++; continue; }
      if (alpha < 255) partial++;
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const t = prev; prev = cur; cur = t;
  }
  const total = w * h;
  const visible = maxX >= 0;
  const opaqueCorners = corners.filter((c) => c.alpha === 255);
  const nearWhite = (c) => c.rgb.every((v) => v >= 235);
  const nearBlack = (c) => c.rgb.every((v) => v <= 20);
  return {
    transparentPixelPct: +((transparent / total) * 100).toFixed(2),
    semiTransparentPixelPct: +((partial / total) * 100).toFixed(2),
    visibleArtwork: visible ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
    allCornersOpaque: corners.length === 4 && opaqueCorners.length === 4,
    cornerBackground: corners.length === 4 && opaqueCorners.length === 4
      ? (corners.every(nearWhite) ? "white" : corners.every(nearBlack) ? "black" : "other")
      : "transparent",
  };
}

export function parseJpeg(buf) {
  const info = { format: "jpeg", fileSizeBytes: buf.length, dpi: null, colorProfile: "none", hasAlphaChannel: false, isRgbFamily: true };
  let off = 2;
  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff) { off++; continue; }
    const marker = buf[off + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker >= 0xd0 && marker <= 0xd7) { off += 2; continue; }
    const len = buf.readUInt16BE(off + 2);
    const seg = buf.subarray(off + 4, off + 2 + len);
    if (marker === 0xe0 && seg.toString("ascii", 0, 5) === "JFIF\0") {
      const unit = seg[7], xd = seg.readUInt16BE(8), yd = seg.readUInt16BE(10);
      if (unit === 1) info.dpi = { x: xd, y: yd };
      else if (unit === 2) info.dpi = { x: Math.round(xd * 2.54), y: Math.round(yd * 2.54) };
    } else if (marker === 0xe2 && seg.toString("ascii", 0, 11) === "ICC_PROFILE") {
      info.colorProfile = "ICC";
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      info.bitDepth = seg[0];
      info.height = seg.readUInt16BE(1);
      info.width = seg.readUInt16BE(3);
      const comps = seg[5];
      info.colorType = comps === 1 ? "grayscale" : comps === 3 ? "rgb_or_ycbcr" : comps === 4 ? "cmyk" : `${comps}_components`;
      info.isRgbFamily = comps !== 4;
    }
    off += 2 + len;
  }
  if (!info.width) throw new Error("JPEG has no frame header (file is damaged)");
  return info;
}

export function inspectImage(buf) {
  const format = detectFormat(buf);
  if (format === "png") {
    const info = parsePng(buf);
    let analysis;
    try { analysis = analyzePngAlpha(info); } catch (e) { analysis = { skipped: `pixel analysis failed: ${e.message}` }; }
    delete info._idat; delete info._palette; delete info._trns; delete info.colorTypeCode;
    return { ...info, analysis };
  }
  if (format === "jpeg") return { ...parseJpeg(buf), analysis: { skipped: "JPEG has no transparency" } };
  return { format, fileSizeBytes: buf.length, analysis: { skipped: `unsupported format: ${format}` } };
}
