// Affiliate link slots. Every slot is empty until its env var is set to the affiliate link the
// program gives us after approval. While all slots are empty, tool output is unchanged and
// /go/<id> returns 404. Links are only ever shown through our own /go/<id> redirect, which
// counts clicks anonymously (partner id only), so the destination can be swapped by changing
// the env var and redeploying.

export const SITE_URL = "https://pod-preflight.vercel.app";

export const DISCLOSURE = "Disclosure: the links below are affiliate links. If you sign up or buy through them, POD Preflight may earn a commission, at no extra cost to you.";

// Which tools may show which partner. A partner is only listed in a result of a tool named here,
// so unrelated results (print_size math, etsy_fees, listing-text checks) never carry links.
// Order here is the order links appear in results.
export const PARTNERS = [
  { id: "printful", label: "Printful", env: "AFFILIATE_PRINTFUL_URL", hint: "print-on-demand printing and fulfillment", tools: ["check_artwork", "get_platform_specs"] },
  { id: "printify", label: "Printify", env: "AFFILIATE_PRINTIFY_URL", hint: "print-on-demand with a network of print providers", tools: ["check_artwork", "get_platform_specs"] },
  { id: "gelato", label: "Gelato", env: "AFFILIATE_GELATO_URL", hint: "print-on-demand with local production in 30+ countries", tools: ["check_artwork", "get_platform_specs"] },
  { id: "creative_fabrica", label: "Creative Fabrica", env: "AFFILIATE_CREATIVE_FABRICA_URL", hint: "fonts, graphics and SVGs for designs", tools: ["check_artwork"] },
  { id: "kittl", label: "Kittl", env: "AFFILIATE_KITTL_URL", hint: "design tool for merch and print-on-demand graphics", tools: ["check_artwork"] },
];

export const TOOL_AFFILIATES = Object.fromEntries(
  [...new Set(PARTNERS.flatMap((p) => p.tools))].map((t) => [t, PARTNERS.filter((p) => p.tools.includes(t)).map((p) => p.id)]),
);

export function cleanUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 2000) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (u.username || u.password) return "";
    return u.toString();
  } catch { return ""; }
}

export function affiliateSlots(env = process.env) {
  const out = {};
  for (const p of PARTNERS) out[p.id] = { ...p, url: cleanUrl(env[p.env]) };
  return out;
}

// Configured partners that fit `toolName`, with the public tracking link (never the raw affiliate URL).
// Without a tool name, nothing is returned.
export function activeAffiliates(toolName, env = process.env, base = SITE_URL) {
  if (!toolName) return [];
  return Object.values(affiliateSlots(env))
    .filter((p) => p.url && p.tools.includes(toolName))
    .map((p) => ({ id: p.id, label: p.label, hint: p.hint, tracking_url: `${base}/go/${p.id}`, affiliate: true }));
}

// Returns null when no configured affiliate link fits this tool.
export function affiliateBlock(toolName, env = process.env, base = SITE_URL) {
  const links = activeAffiliates(toolName, env, base);
  if (!links.length) return null;
  const text = [DISCLOSURE, ...links.map((l) => `- ${l.label} (${l.hint}), affiliate link: ${l.tracking_url}`)].join("\n");
  return { text, disclosure: DISCLOSURE, links };
}
