// Print the weekly usage summary from the live stats endpoint.
// Usage: node scripts/stats.mjs [days] [baseUrl]
const days = process.argv[2] || 7;
const base = process.argv[3] || "https://pod-preflight.vercel.app";
const r = await fetch(`${base}/stats?days=${days}`);
const s = await r.json();
console.log(`POD Preflight usage ${s.from} to ${s.to} (UTC days, source: ${s.source})`);
console.log(`Tool calls: ${s.totals.toolCalls} (errors ${s.totals.toolErrors}), sessions started: ${s.totals.sessionsStarted}`);
console.log("By tool:", JSON.stringify(s.byTool));
console.log("By client:", JSON.stringify(s.byClient));
console.log("Affiliate clicks:", JSON.stringify(s.byClick || {}));
