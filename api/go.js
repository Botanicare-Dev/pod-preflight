import { affiliateSlots } from "../lib/affiliates.js";
import { record, flush, sanitize } from "../lib/usage.js";

// /go/<id> -> the partner's configured affiliate link. Counts "click:<id>" (partner id only).
// 404 until that partner's env var holds a valid http(s) URL. HEAD requests are not counted.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).setHeader("Allow", "GET, HEAD").end();
  const id = sanitize(new URL(req.url, "http://x").searchParams.get("id") || "");
  const slots = affiliateSlots();
  const target = Object.hasOwn(slots, id) ? slots[id] : null;
  if (!target || !target.url) return res.status(404).send("Link not configured.");
  if (req.method === "GET") {
    record(`click:${id}`);
    try { await flush(); } catch (e) { console.error("usage flush failed", e && e.message); }
  }
  res.setHeader("Referrer-Policy", "no-referrer-when-downgrade");
  return res.redirect(302, target.url);
}
