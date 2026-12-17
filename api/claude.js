// Vercel serverless function: lets the hosted ApplyPath page ask Claude.
// Needs the ANTHROPIC_API_KEY environment variable (set it in Vercel → Project → Settings → Environment Variables).
const MODELS = {complex: process.env.CLAUDE_MODEL_COMPLEX || "claude-sonnet-5-5", default: process.env.CLAUDE_MODEL_DEFAULT || "claude-haiku-5-5"};
const hits = new Map(); // best-effort per-IP limit (per warm instance)

module.exports = async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (req.method === "GET") return res.status(200).json({enabled: Boolean(key), webSearch: Boolean(key)});
  if (req.method !== "POST") return res.status(405).json({error: "method"});
  if (!key) return res.status(503).json({error: "not_configured"});

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0] || "?";
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= 20) return res.status(429).json({error: "rate_limited"});
  list.push(now); hits.set(ip, list);

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const prompt = String(body.prompt || "");
  if (!prompt || prompt.length > 60000) return res.status(400).json({error: "bad_prompt"});
  const tier = body.tier === "complex" ? "complex" : "default";

  const payload = {
    model: MODELS[tier],
    max_tokens: tier === "complex" ? 3000 : 1500,
    messages: [{role: "user", content: prompt}]
  };
  if (body.webSearch) payload.tools = [{type: "web_search_20250305", name: "web_search", max_uses: 4}];

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {"content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01"},
      body: JSON.stringify(payload)
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({error: data?.error?.type || "upstream"});
    const blocks = data.content || [];
    const text = blocks.filter(b => b.type === "text").map(b => b.text).join("").trim();
    const sources = [];
    for (const b of blocks) for (const c of b.citations || []) if (c.url && !sources.some(s => s.url === c.url)) sources.push({url: c.url, title: c.title || c.url});
    return res.status(200).json({text, sources});
  } catch (e) {
    return res.status(502).json({error: "upstream"});
  }
};
