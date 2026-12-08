import { handleBody, SERVER_INFO, TOOLS } from "../lib/server.js";
import { flush } from "../lib/usage.js";

export const config = { maxDuration: 60 };

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS, DELETE");
  res.setHeader("Access-Control-Allow-Headers", "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id, mcp-protocol-version");
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    if (typeof req.body === "string") return JSON.parse(req.body);
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString("utf8"));
    return req.body;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    // No server-initiated SSE stream in this stateless server.
    if ((req.headers.accept || "").includes("text/event-stream")) return res.status(405).setHeader("Allow", "POST").end();
    return res.status(200).json({ server: SERVER_INFO, transport: "streamable-http", endpoint: "POST /mcp", tools: TOOLS.map((t) => t.name) });
  }
  if (req.method === "DELETE") return res.status(405).setHeader("Allow", "POST").end();
  if (req.method !== "POST") return res.status(405).setHeader("Allow", "POST").end();
  let body;
  try { body = await readBody(req); } catch {
    return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const out = await handleBody(body);
  try { await flush(); } catch (e) { console.error("usage flush failed", e && e.message); }
  if (!out) return res.status(202).end();
  res.setHeader("Content-Type", "application/json");
  return res.status(200).send(JSON.stringify(out));
}
