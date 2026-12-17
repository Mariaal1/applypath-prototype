// Vercel serverless function: lets the hosted ApplyPath page call an LLM.
// Provider: Gemini if GEMINI_API_KEY is set (free tier available in Google AI Studio), otherwise Claude if ANTHROPIC_API_KEY is set.
// Set LLM_PROVIDER=gemini or LLM_PROVIDER=anthropic to choose explicitly when both keys exist.
// Optional model overrides: GEMINI_MODEL, GEMINI_SEARCH_MODEL, CLAUDE_MODEL_COMPLEX, CLAUDE_MODEL_DEFAULT.
const CLAUDE = {complex: process.env.CLAUDE_MODEL_COMPLEX || "claude-sonnet-5-5", default: process.env.CLAUDE_MODEL_DEFAULT || "claude-haiku-5-5"};
// gemini-3.5-flash is on the free tier; free Google Search grounding is offered on gemini-2.5-flash (500 requests a day).
const GEMINI = {text: process.env.GEMINI_MODEL || "gemini-3.8-flash", search: process.env.GEMINI_SEARCH_MODEL || process.env.GEMINI_MODEL || "gemini-3.8-flash",
  fallback: process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash"};
const hits = new Map(); // best-effort per-IP limit (per warm instance)

function provider() {
  const pick = String(process.env.LLM_PROVIDER || "").toLowerCase();
  if (pick === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (pick === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}

async function askClaude(prompt, tier, webSearch) {
  const payload = {model: CLAUDE[tier], max_tokens: tier === "complex" ? 3000 : 1500, messages: [{role: "user", content: prompt}]};
  if (webSearch) payload.tools = [{type: "web_search_20250305", name: "web_search", max_uses: 4}];
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {"content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01"},
    body: JSON.stringify(payload)
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error("upstream"), {status: r.status, type: data?.error?.type});
  const blocks = data.content || [];
  const text = blocks.filter(b => b.type === "text").map(b => b.text).join("").trim();
  const sources = [];
  for (const b of blocks) for (const c of b.citations || []) if (c.url && !sources.some(s => s.url === c.url)) sources.push({url: c.url, title: c.title || c.url});
  return {text, sources};
}

// Thinking tokens count towards maxOutputTokens, so the limits leave room for a full statement after the model has reasoned.
// If the configured model is unknown (renamed or retired), the call is retried once on a stable fallback model.
async function geminiCall(model, prompt, tier, webSearch, withThinking) {
  const generationConfig = {maxOutputTokens: tier === "complex" ? 16384 : 8192};
  if (withThinking) generationConfig.thinkingConfig = {thinkingLevel: tier === "complex" ? "medium" : "low"};
  const payload = {contents: [{role: "user", parts: [{text: prompt}]}], generationConfig};
  if (webSearch) payload.tools = [{google_search: {}}];
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: {"content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY},
    body: JSON.stringify(payload)
  });
  const data = await r.json().catch(() => ({}));
  return {ok: r.ok, status: r.status, data};
}

async function askGemini(prompt, tier, webSearch) {
  let model = webSearch ? GEMINI.search : GEMINI.text;
  let res = await geminiCall(model, prompt, tier, webSearch, true);
  if (!res.ok && (res.status === 404 || res.status === 400)) {
    model = GEMINI.fallback;
    res = await geminiCall(model, prompt, tier, webSearch, false);
  }
  const data = res.data;
  if (!res.ok) throw Object.assign(new Error("upstream"), {status: res.status, type: data?.error?.status});
  const cand = (data.candidates || [])[0] || {};
  const text = (cand.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("").trim();
  if (!text) throw Object.assign(new Error("empty"), {status: 502, type: cand.finishReason || data?.promptFeedback?.blockReason || "empty"});
  const sources = [];
  for (const c of cand.groundingMetadata?.groundingChunks || []) {
    const url = c.web?.uri; if (url && !sources.some(s => s.url === url)) sources.push({url, title: c.web?.title || url});
  }
  return {text, sources, truncated: cand.finishReason === "MAX_TOKENS"};
}

module.exports = async (req, res) => {
  const which = provider();
  if (req.method === "GET") return res.status(200).json({enabled: Boolean(which), webSearch: Boolean(which), provider: which});
  if (req.method !== "POST") return res.status(405).json({error: "method"});
  if (!which) return res.status(503).json({error: "not_configured"});

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0] || "?";
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= 20) return res.status(429).json({error: "rate_limited"});
  list.push(now); hits.set(ip, list);

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body || "{}"); } catch { body = {}; } }
  const prompt = String(body.prompt || "");
  if (!prompt || prompt.length > 60000) return res.status(400).json({error: "bad_prompt"});
  const tier = body.tier === "complex" ? "complex" : "default";

  try {
    const out = which === "gemini" ? await askGemini(prompt, tier, Boolean(body.webSearch)) : await askClaude(prompt, tier, Boolean(body.webSearch));
    return res.status(200).json({...out, provider: which});
  } catch (e) {
    return res.status(e.status === 429 ? 429 : 502).json({error: e.type || "upstream"});
  }
};
