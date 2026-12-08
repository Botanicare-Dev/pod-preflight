# POD Preflight

A free remote [MCP](https://modelcontextprotocol.io) server that checks print-on-demand artwork and listings **before you upload**. No account, no API key.

**Live endpoint (Streamable HTTP):** `https://pod-preflight.vercel.app/mcp`
Website: https://pod-preflight.vercel.app · Official registry name: `app.vercel.pod-preflight/pod-preflight`

[![POD Preflight MCP connector](https://glama.ai/mcp/connectors/app.vercel.pod-preflight/pod-preflight/badges/score.svg)](https://glama.ai/mcp/connectors/app.vercel.pod-preflight/pod-preflight)

## What it does

| Tool | Purpose |
| --- | --- |
| `check_artwork` | Reads a PNG/JPEG from a public URL (Google Drive and Dropbox share links work) or base64 and checks format, file size, pixel size per product, real transparency, white-box backgrounds, untrimmed margins, CMYK and bit depth for Amazon Merch on Demand, Redbubble, Printful and TeePublic. |
| `check_listing` | Screens Merch on Demand and Etsy listing text: character limits, Amazon listing rules (contact info, reviews, shipping/Prime, charity promises, "gift" wording, promo phrases, fabric claims, print effects) and well-known trademark names. |
| `get_platform_specs` | Current artwork rules per platform and product, with source links and the date checked. |
| `print_size` | Pixels, inches and DPI math. |
| `etsy_fees` | Etsy fee and profit estimate for US sellers. |

Checks are measured against published platform rules. They are **not** a guarantee of approval and **not** a trademark clearance.

## Connect

- **Claude:** Settings → Connectors → Add custom connector → paste the URL.
- **ChatGPT:** Settings → Apps & Connectors → Advanced → Developer mode → Create → paste the URL (no authentication).
- **Cursor / VS Code** (`mcp.json`):

```json
{ "mcpServers": { "pod-preflight": { "url": "https://pod-preflight.vercel.app/mcp" } } }
```

- **Claude Code:** `claude mcp add --transport http pod-preflight https://pod-preflight.vercel.app/mcp`
- **Raycast / clients without HTTP support:** `npx -y mcp-remote https://pod-preflight.vercel.app/mcp`

## Layout

- `api/mcp.js` HTTP handler (stateless JSON-RPC over POST; GET returns server info)
- `api/stats.js` anonymous usage counts (`/stats?days=7`)
- `api/go.js` `/go/<partner>` affiliate redirects with anonymous click counts (`lib/affiliates.js`)
- `lib/` image parsing (PNG decode with Node's built-in zlib, JPEG headers), platform specs with sources, listing rules, safe URL fetch, usage counters
- `test/` node:test suite — run `npm test` (Node 22+, no build step)

## Privacy and usage counts

Images and text are processed in memory and never stored. The only thing kept is an anonymous daily count of tool calls per tool and MCP client name (for example `claude-ai`). No IPs, URLs, files or listing text. See [privacy](https://pod-preflight.vercel.app/privacy.html).

## Affiliate link slots

Empty until a program approves us and gives us a link. Set any of these env vars in Vercel (then redeploy):

| Partner | Env var | Tracking link |
| --- | --- | --- |
| Printful | `AFFILIATE_PRINTFUL_URL` | `https://pod-preflight.vercel.app/go/printful` |
| Printify | `AFFILIATE_PRINTIFY_URL` | `https://pod-preflight.vercel.app/go/printify` |
| Gelato | `AFFILIATE_GELATO_URL` | `https://pod-preflight.vercel.app/go/gelato` |
| Creative Fabrica | `AFFILIATE_CREATIVE_FABRICA_URL` | `https://pod-preflight.vercel.app/go/creative_fabrica` |
| Kittl | `AFFILIATE_KITTL_URL` | `https://pod-preflight.vercel.app/go/kittl` |

Only valid `http(s)` URLs are used. Links are shown only in results of tools where the partner is a natural recommendation: `check_artwork` (Printful, Printify, Gelato, Creative Fabrica, Kittl) and `get_platform_specs` (Printful, Printify, Gelato). `print_size`, `etsy_fees` and `check_listing` never show links. When at least one fitting link is shown, it comes after a disclosure line (also in `structuredContent.affiliate_links` and `affiliate_disclosure`). `/go/<partner>` 302-redirects to the affiliate link and counts `click:<partner>` in `/stats` (`byClick`). While all slots are empty, results are unchanged and `/go/<partner>` returns 404.

## Deploy your own

Deploys on Vercel's free tier with no build step. Optionally connect a private Vercel Blob store (`BLOB_READ_WRITE_TOKEN`) to keep usage counts; without it, counts live in memory only.

## License

[MIT](LICENSE). Independent project, not affiliated with Amazon, Redbubble, Printful, TeePublic or Etsy.
