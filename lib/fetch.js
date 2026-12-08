// Fetch a public image URL safely (no private network targets, size and time limits).
import { lookup } from "node:dns/promises";
import net from "node:net";

export const MAX_FETCH_BYTES = 60 * 1024 * 1024;

export function normalizeShareLink(u) {
  const url = new URL(u);
  const host = url.hostname.toLowerCase();
  const m = url.pathname.match(/^\/file\/d\/([\w-]+)/);
  if (host === "drive.google.com" && m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  if (host === "drive.google.com" && url.searchParams.get("id")) return `https://drive.google.com/uc?export=download&id=${url.searchParams.get("id")}`;
  if (host.endsWith("dropbox.com")) { url.searchParams.set("dl", "1"); return url.toString(); }
  return url.toString();
}

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

async function assertPublic(urlStr) {
  const url = new URL(urlStr);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http and https image URLs are supported.");
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("That address is not a public internet host.");
  return url;
}

export async function fetchImage(rawUrl, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  let current = normalizeShareLink(rawUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; hop < 5; hop++) {
      await assertPublic(current);
      const res = await fetchImpl(current, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "pod-preflight/1.0 (+https://pod-preflight.vercel.app)", accept: "image/*,*/*" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { current = new URL(res.headers.get("location"), current).toString(); continue; }
      if (!res.ok) throw new Error(`Image URL returned HTTP ${res.status}. Make sure the link is public.`);
      const declared = Number(res.headers.get("content-length") || 0);
      if (declared > MAX_FETCH_BYTES) throw new Error(`File is ${(declared / 1048576).toFixed(0)} MB; this checker reads files up to ${MAX_FETCH_BYTES / 1048576} MB.`);
      const chunks = []; let total = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_FETCH_BYTES) { ctrl.abort(); throw new Error(`File is over ${MAX_FETCH_BYTES / 1048576} MB; this checker reads files up to that size.`); }
        chunks.push(value);
      }
      const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      if ((res.headers.get("content-type") || "").includes("text/html") && buf.subarray(0, 200).toString().toLowerCase().includes("<html")) {
        throw new Error("The link returned a web page, not an image file. Use a direct or public download link.");
      }
      return buf;
    }
    throw new Error("Too many redirects.");
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Timed out downloading the image.");
    throw e;
  } finally { clearTimeout(timer); }
}
