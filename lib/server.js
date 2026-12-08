// Minimal, stateless MCP server (JSON-RPC 2.0 over Streamable HTTP, JSON responses).
import { inspectImage } from "./image.js";
import { checkAgainstPlatform, printSize } from "./checks.js";
import { getSpecs, PLATFORM_IDS, PLATFORMS } from "./specs.js";
import { checkListing, etsyFees, LISTING_RULES } from "./listing.js";
import { fetchImage } from "./fetch.js";
import { record, sanitize } from "./usage.js";
import { affiliateBlock } from "./affiliates.js";

export const SERVER_INFO = { name: "pod-preflight", title: "POD Preflight", version: "1.0.1", websiteUrl: "https://pod-preflight.vercel.app" };
export const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = "POD Preflight checks print-on-demand artwork and listings before upload. Use check_artwork with a public image URL (or base64 for small files) to test a design against Amazon Merch on Demand, Redbubble, Printful and TeePublic file rules, check_listing to screen Merch on Demand or Etsy listing text, get_platform_specs for current rules with sources, print_size for pixel/inch/DPI math, and etsy_fees for Etsy profit. Results are measured checks, not a guarantee of platform approval or trademark clearance.";

const ro = (title, openWorld = false) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: openWorld });

export const TOOLS = [
  {
    name: "check_artwork",
    title: "Check print artwork",
    description: "Download a design file (PNG or JPEG) from a public URL, or take it as base64, and check it against print-on-demand upload rules: format, file size, pixel dimensions per product, transparency (real transparent pixels, not just an alpha channel), white-box backgrounds, untrimmed transparent margins, CMYK and bit depth. Google Drive and Dropbox share links work if they are public. Returns pass/warn/fail per platform with fixes.",
    inputSchema: {
      type: "object",
      properties: {
        image_url: { type: "string", description: "Public http(s) URL of the PNG/JPEG design file (max 60 MB)." },
        image_base64: { type: "string", description: "Alternative to image_url: the file as base64 (keep under about 3 MB)." },
        platforms: { type: "array", items: { type: "string", enum: PLATFORM_IDS }, description: `Platforms to check. Default: all (${PLATFORM_IDS.join(", ")}).` },
        products: { type: "object", additionalProperties: { type: "string" }, description: "Optional product per platform, e.g. {\"redbubble\": \"premium_tshirt\"}. See get_platform_specs for product ids." },
      },
      additionalProperties: false,
    },
    annotations: ro("Check print artwork", true),
  },
  {
    name: "check_listing",
    title: "Check listing text",
    description: "Screen listing text before publishing. merch_on_demand: brand (50), title (60), bullet1/bullet2 (256), description (2000) limits plus Amazon's listing rules (no contact info, reviews, shipping/Prime, charity promises, 'gift' wording, promotional phrases, fabric/quality claims, special print effects) and well-known trademark names. etsy: title (140), up to 13 tags of 20 characters, duplicates and trademark names. Not a trademark clearance.",
    inputSchema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: Object.keys(LISTING_RULES) },
        brand: { type: "string" }, title: { type: "string" }, bullet1: { type: "string" }, bullet2: { type: "string" }, description: { type: "string" },
        tags: { type: "array", items: { type: "string" }, description: "Etsy tags." },
      },
      required: ["platform"],
      additionalProperties: false,
    },
    annotations: ro("Check listing text"),
  },
  {
    name: "get_platform_specs",
    title: "Get platform artwork specs",
    description: "Current artwork rules for Amazon Merch on Demand, Redbubble, Printful and TeePublic: accepted formats, max file size, minimum and recommended pixel sizes per product, transparency and colour mode, with source links and the date last verified. Call with no platform to list platforms and product ids.",
    inputSchema: { type: "object", properties: { platform: { type: "string", enum: PLATFORM_IDS }, product: { type: "string" } }, additionalProperties: false },
    annotations: ro("Get platform artwork specs"),
  },
  {
    name: "print_size",
    title: "Print size and DPI calculator",
    description: "Pixel/inch/DPI math for print files: the largest size a file prints at 300 and 150 DPI, the pixels needed for a print size, and the effective DPI of a file at a given print size.",
    inputSchema: {
      type: "object",
      properties: { width_px: { type: "integer", minimum: 1 }, height_px: { type: "integer", minimum: 1 }, dpi: { type: "number", minimum: 1 }, print_width_in: { type: "number", exclusiveMinimum: 0 }, print_height_in: { type: "number", exclusiveMinimum: 0 } },
      additionalProperties: false,
    },
    annotations: ro("Print size and DPI calculator"),
  },
  {
    name: "etsy_fees",
    title: "Etsy fee and profit calculator",
    description: "Estimate Etsy fees and profit for a US seller using Etsy Payments: listing fee, 6.5% transaction fee, 3% + $0.25 payment processing, optional Offsite Ads, minus your print-on-demand production cost.",
    inputSchema: {
      type: "object",
      properties: {
        item_price: { type: "number", exclusiveMinimum: 0, description: "Item price in USD." },
        shipping_price: { type: "number", minimum: 0, description: "Shipping charged to the buyer (USD)." },
        sales_tax: { type: "number", minimum: 0, description: "Sales tax collected on the order (USD), if known." },
        quantity: { type: "integer", minimum: 1 },
        production_cost: { type: "number", minimum: 0, description: "Your POD base cost plus shipping you pay the printer (USD)." },
        offsite_ads_rate: { type: "number", enum: [0, 0.12, 0.15], description: "0, 0.12 or 0.15 if the order came from an Offsite Ad." },
      },
      required: ["item_price"],
      additionalProperties: false,
    },
    annotations: ro("Etsy fee and profit calculator"),
  },
];

function summarizeArtwork(img, results) {
  const lines = [`${img.format.toUpperCase()} ${img.width ?? "?"}x${img.height ?? "?"} px, ${(img.fileSizeBytes / 1048576).toFixed(1)} MB`];
  for (const r of results) {
    lines.push(`${r.status.toUpperCase()}: ${r.platformName} (${r.product})`);
    for (const c of r.checks) if (c.level === "fail" || c.level === "warn") lines.push(`  - ${c.level}: ${c.message}`);
  }
  return lines.join("\n");
}

export async function callTool(name, args = {}, deps = {}) {
  switch (name) {
    case "check_artwork": {
      let buf;
      if (args.image_url) buf = await (deps.fetchImage || fetchImage)(args.image_url);
      else if (args.image_base64) buf = Buffer.from(String(args.image_base64).replace(/^data:[^,]+,/, ""), "base64");
      else throw new UserError("Provide image_url or image_base64.");
      if (!buf.length) throw new UserError("The image is empty.");
      const img = inspectImage(buf);
      const platforms = args.platforms?.length ? args.platforms : PLATFORM_IDS;
      for (const p of platforms) if (!PLATFORMS[p]) throw new UserError(`Unknown platform "${p}".`);
      const results = platforms.map((p) => checkAgainstPlatform(img, p, args.products?.[p]));
      const data = { image: img, results, note: "Measured checks against published rules; not a guarantee of platform approval." };
      return { text: summarizeArtwork(img, results), data };
    }
    case "check_listing": {
      const { platform, ...fields } = args;
      const data = checkListing(platform, fields);
      const lines = [`${data.status.toUpperCase()}: ${data.platformName} listing (${data.summary.fail} to fix, ${data.summary.warn} to review)`];
      for (const i of data.issues) if (i.level !== "info") lines.push(`  - ${i.level} [${i.field}] ${i.message}${i.match ? ` (found: "${i.match}")` : ""}`);
      lines.push(data.trademarkNote);
      return { text: lines.join("\n"), data };
    }
    case "get_platform_specs": {
      const data = getSpecs(args.platform, args.product);
      return { text: JSON.stringify(data, null, 2), data: Array.isArray(data) ? { platforms: data } : data };
    }
    case "print_size": {
      const data = printSize(args);
      return { text: JSON.stringify(data, null, 2), data };
    }
    case "etsy_fees": {
      const data = etsyFees(args);
      return { text: `Revenue $${data.revenue.toFixed(2)}, Etsy fees $${data.fees.total.toFixed(2)}, production $${data.production_cost.toFixed(2)}, profit $${data.profit.toFixed(2)}.`, data };
    }
    default:
      throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

export class RpcError extends Error { constructor(code, message) { super(message); this.code = code; } }
export class UserError extends Error {}

export async function handleMessage(msg, deps = {}) {
  const isRequest = msg && typeof msg === "object" && "id" in msg && msg.id !== null;
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    if (msg && msg.jsonrpc === "2.0" && ("result" in msg || "error" in msg)) return null; // client response
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!isRequest) return null; // notification
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  try {
    switch (msg.method) {
      case "initialize": {
        const requested = msg.params?.protocolVersion;
        const protocolVersion = SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0];
        record(`init:${sanitize(msg.params?.clientInfo?.name)}`);
        return reply({ protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
      }
      case "ping": return reply({});
      case "tools/list": record("list:tools"); return reply({ tools: TOOLS });
      case "resources/list": return reply({ resources: [] });
      case "prompts/list": return reply({ prompts: [] });
      case "tools/call": {
        const name = msg.params?.name;
        if (!TOOLS.some((t) => t.name === name)) throw new RpcError(-32602, `Unknown tool: ${name}`);
        try {
          const out = await callTool(name, msg.params?.arguments || {}, deps);
          record(`tool:${name}:ok`);
          let { text, data } = out;
          // Affiliate links (only partners whose AFFILIATE_* env var is set and that fit this tool),
          // with a disclosure placed before the first link. Nothing is added otherwise.
          const aff = affiliateBlock(name, deps.env || process.env);
          if (aff) {
            text = `${text}\n\n${aff.text}`;
            data = Array.isArray(data) || !data || typeof data !== "object"
              ? { result: data, affiliate_disclosure: aff.disclosure, affiliate_links: aff.links }
              : { ...data, affiliate_disclosure: aff.disclosure, affiliate_links: aff.links };
          }
          return reply({ content: [{ type: "text", text }], structuredContent: data, isError: false });
        } catch (e) {
          if (e instanceof RpcError) throw e;
          record(`tool:${name}:error`);
          return reply({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });
        }
      }
      default: throw new RpcError(-32601, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    return { jsonrpc: "2.0", id: msg.id, error: { code: e.code || -32603, message: e.message } };
  }
}

export async function handleBody(body, deps) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleMessage(m, deps)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleMessage(body, deps);
}
