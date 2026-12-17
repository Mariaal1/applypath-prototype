// Vercel serverless function: lets the hosted ApplyPath page call an LLM.
// Provider: Gemini if GEMINI_API_KEY is set (free tier available in Google AI Studio), otherwise Claude if ANTHROPIC_API_KEY is set,
// otherwise Vercel AI Gateway with the project's own OIDC token (no key to manage; needs AI Gateway credit on the Vercel team).
// Set LLM_PROVIDER=gemini or LLM_PROVIDER=anthropic to choose explicitly when both keys exist.
// Optional model overrides: GEMINI_MODEL, GEMINI_SEARCH_MODEL, CLAUDE_MODEL_COMPLEX, CLAUDE_MODEL_DEFAULT, AI_GATEWAY_MODEL, AI_GATEWAY_MODEL_COMPLEX.
const CLAUDE = {complex: process.env.CLAUDE_MODEL_COMPLEX || "claude-sonnet-5-5", default: process.env.CLAUDE_MODEL_DEFAULT || "claude-haiku-5-5"};
// Checked on 17 Dec 2026 with this project's key (GET /api/claude?diag=1&probe=…): gemini-4-hydrogen, gemini-3-flash-preview and
// gemini-3.1-flash-lite answered; gemini-3.8-flash / 3.5-flash were overloaded and the 2.5 models returned NOT_FOUND.
const GEMINI = {text: process.env.GEMINI_MODEL || "gemini-4-hydrogen", search: process.env.GEMINI_SEARCH_MODEL || process.env.GEMINI_MODEL || "gemini-4-hydrogen",
  fallback: process.env.GEMINI_FALLBACK_MODEL || "gemini-3-flash-preview", last: "gemini-3.1-flash-lite"};
const GATEWAY = {default: process.env.AI_GATEWAY_MODEL || "google/gemini-2.5-flash", complex: process.env.AI_GATEWAY_MODEL_COMPLEX || process.env.AI_GATEWAY_MODEL || "google/gemini-2.5-flash"};
const hits = new Map();
let lastTries = []; // model, status and time of each attempt (no keys), for the owner's diagnostics // best-effort per-IP limit (per warm instance)

// Vercel passes the project's OIDC token to every function call in this header; it rotates, so read it per request.
const gatewayToken = req => process.env.AI_GATEWAY_API_KEY || String(req?.headers?.["x-vercel-oidc-token"] || "") || process.env.VERCEL_OIDC_TOKEN || "";

function provider(req) {
  const pick = String(process.env.LLM_PROVIDER || "").toLowerCase();
  if (pick === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (pick === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (gatewayToken(req)) return "gateway";
  return null;
}

async function askGateway(prompt, tier, token) {
  const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
    method: "POST",
    headers: {"content-type": "application/json", authorization: "Bearer " + token},
    body: JSON.stringify({model: GATEWAY[tier], max_tokens: tier === "complex" ? 8000 : 3000, messages: [{role: "user", content: prompt}]})
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error("upstream"), {status: r.status, type: data?.error?.type || data?.error?.code || "gateway"});
  const text = String(data.choices?.[0]?.message?.content || "").trim();
  if (!text) throw Object.assign(new Error("empty"), {status: 502, type: data.choices?.[0]?.finish_reason || "empty"});
  return {text, sources: [], truncated: data.choices?.[0]?.finish_reason === "length"};
}

// The gateway only works once the Vercel team has AI Gateway credit, so check it with a tiny call and remember the answer for 10 minutes.
let gatewayCheck = {at: 0, ok: false, why: ""};
async function gatewayWorks(req) {
  if (Date.now() - gatewayCheck.at < 600000) return gatewayCheck.ok;
  let ok = false, why = "";
  try { ok = Boolean((await askGateway("Reply with the word OK.", "default", gatewayToken(req))).text); }
  catch (e) { why = String(e.status || "") + " " + String(e.type || e.message || ""); }
  gatewayCheck = {at: Date.now(), ok, why: why.trim()};
  return ok;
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
  return {text, sources, truncated: data.stop_reason === "max_tokens"};
}

// Thinking tokens count towards maxOutputTokens, so the limits leave room for a full statement after the model has reasoned.
// If the configured model is unknown (renamed or retired), the call is retried once on a stable fallback model.
async function geminiCall(model, prompt, tier, webSearch, withThinking, share = 1) {
  const generationConfig = {maxOutputTokens: tier === "complex" ? 16384 : 8192};
  if (withThinking) generationConfig.thinkingConfig = {thinkingLevel: "low"}; // "medium" took ~110 s for a statement on gemini-4-hydrogen
  const payload = {contents: [{role: "user", parts: [{text: prompt}]}], generationConfig};
  if (webSearch) payload.tools = [{google_search: {}}];
  // Each attempt has its own time limit so a hanging model leaves time for the fallback within the function's limit (180 s in vercel.json).
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), (tier === "complex" ? 80000 : 25000) * share);
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST", signal: ctl.signal,
      headers: {"content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY},
      body: JSON.stringify(payload)
    });
    const data = await r.json().catch(() => ({}));
    return {ok: r.ok, status: r.status, data};
  } catch (e) {
    return {ok: false, status: 504, data: {error: {status: e.name === "AbortError" ? "TIMEOUT" : "NETWORK"}}};
  } finally { clearTimeout(timer); }
}

async function askGemini(prompt, tier, webSearch) {
  // Try the main model, then the fallback models when a model is unknown, overloaded or out of quota.
  const chain = [webSearch ? GEMINI.search : GEMINI.text, GEMINI.fallback, GEMINI.last].filter((m, i, a) => m && a.indexOf(m) === i);
  let res;
  for (const [i, model] of chain.entries()) {
    const t0 = Date.now();
    res = await geminiCall(model, prompt, tier, webSearch, !/^gemini-2/.test(model), i === 0 ? 1 : 0.5);
    lastTries.push({model, status: res.status, error: res.ok ? "" : String(res.data?.error?.status || ""), ms: Date.now() - t0});
    if (res.ok || ![400, 404, 429, 500, 503, 504].includes(res.status)) break;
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
  return {text, sources, truncated: cand.finishReason === "MAX_TOKENS", model: data.modelVersion || ""};
}

module.exports = async (req, res) => {
  const which = provider(req);
  if (req.method === "GET" && /[?&]diag=1/.test(req.url || "") && which === "gemini") {
    lastTries = [];
    const probe = String((req.url || "").match(/[?&]probe=([^&]+)/)?.[1] || "");
    if (probe) {
      const list = decodeURIComponent(probe).split(",").filter(x => /^[a-z0-9.\-]+$/.test(x)).slice(0, 8);
      const out = await Promise.all(list.map(async model => { const t0 = Date.now(); const r = await geminiCall(model, "Reply with one word: hello", "default", false, !/^gemini-2/.test(model));
        return {model, status: r.status, error: r.ok ? "" : String(r.data?.error?.status || ""), ms: Date.now() - t0, text: r.ok ? String(r.data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "").slice(0, 20) : ""}; }));
      return res.status(200).json({probe: out});
    }
    try { await askGemini("Reply with one word: hello", "default", false); } catch {}
    let models = [];
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {headers: {"x-goog-api-key": process.env.GEMINI_API_KEY}});
      const d = await r.json();
      models = (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent")).map(m => String(m.name).replace("models/", ""));
    } catch {}
    return res.status(200).json({provider: which, tries: lastTries, models});
  }
  if (req.method === "GET") {
    const enabled = which === "gateway" ? await gatewayWorks(req) : Boolean(which);
    // reason helps the site owner see what is missing; it never contains a key or token
    const reason = enabled ? "" : which === "gateway" ? "AI Gateway: " + (gatewayCheck.why || "unavailable") : "No GEMINI_API_KEY / ANTHROPIC_API_KEY and no Vercel OIDC token";
    return res.status(200).json({enabled, webSearch: enabled && which !== "gateway", provider: enabled ? which : null, reason, version: 2});
  }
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
    const out = which === "gemini" ? await askGemini(prompt, tier, Boolean(body.webSearch))
      : which === "anthropic" ? await askClaude(prompt, tier, Boolean(body.webSearch))
      : await askGateway(prompt, tier, gatewayToken(req));
    if (which === "gateway") gatewayCheck = {at: Date.now(), ok: true, why: ""};
    return res.status(200).json({...out, provider: which});
  } catch (e) {
    return res.status(e.status === 429 ? 429 : 502).json({error: e.type || "upstream"});
  }
};
