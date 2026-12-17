// Vercel serverless function: lets the hosted ApplyPath page call an LLM.
// Provider: Gemini if GEMINI_API_KEY is set (free tier available in Google AI Studio), otherwise Claude if ANTHROPIC_API_KEY is set,
// otherwise Vercel AI Gateway with the project's own OIDC token (no key to manage; needs AI Gateway credit on the Vercel team).
// Web search: Tavily when TAVILY_API_KEY is set (Gemini and Gateway), otherwise Google Search grounding (Gemini) or Claude's web search.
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

// ---- Web search through Tavily (TAVILY_API_KEY) ----
// The model first turns the task into 1-3 short search queries, Tavily finds pages, and the model answers from those pages only.
// This replaces Google Search grounding, which has its own small quota on free Gemini keys.
// Study-abroad portals and agencies copy (and age) university data, so they are left out; official sites come first.
const AGGREGATORS = ["yocket.com", "edworld.com.pk", "nbyula.com", "shiksha.com", "leverageedu.com", "collegedunia.com", "idp.com", "upgrad.com",
  "gradright.com", "leapscholar.com", "universitykart.com", "geeksforgeeks.org", "quora.com", "reddit.com", "medium.com",
  "edvoy.com", "unipage.net", "uniacco.com", "amberstudent.com", "applyboard.com", "searchmyuni.com", "edmissions.com"];
const officialScore = url => {
  const h = (url.match(/^https?:\/\/([^/]+)/)?.[1] || "").toLowerCase();
  if (/(\.edu|\.ac\.[a-z]{2}|\.edu\.[a-z]{2})$/.test(h) || /(^|\.)(uni|univ|universit|tu|eth|epfl|ucl|lse|kcl|hec|esade|ie|bocconi|tudelft|uu|uva|rug|kuleuven)[a-z-]*\./.test(h)) return 2;
  if (/\.(gov|gouv|gob|gv)(\.[a-z]{2})?$/.test(h) || /(daad|chevening|study-in-germany|studyinnl|nuffic|eacea\.ec\.europa|campusfrance|britishcouncil|ets\.org|ielts\.org)\./.test(h)) return 1;
  return 0;
};
async function tavilySearch(query) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST", signal: ctl.signal,
      headers: {"content-type": "application/json", authorization: "Bearer " + process.env.TAVILY_API_KEY},
      body: JSON.stringify({query: query.slice(0, 380), search_depth: "basic", max_results: 8, chunks_per_source: 3, include_answer: false, include_raw_content: "text", exclude_domains: AGGREGATORS})
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error("tavily"), {status: r.status, type: d?.detail?.error || d?.error || "tavily"});
    // Official pages keep more of their full text (scores, deadlines and fees are often far from the snippet); other pages only the snippet.
    return (d.results || []).map(x => {
      const url = String(x.url || ""), raw = String(x.raw_content || "").replace(/\s+/g, " ");
      return {url, title: String(x.title || url), score: Number(x.score) || 0,
        content: officialScore(url) && raw ? raw.slice(0, 7000) : String(x.content || "").slice(0, 1500)};
    })
      .filter(x => /^https?:\/\//.test(x.url));
  } finally { clearTimeout(timer); }
}

async function searchQueries(prompt, model) {
  try {
    const out = await model("You prepare web searches for the task below. Write 1 to 3 short search queries (max 12 words each, in English) that would find the OFFICIAL pages " +
      "with the answer (university, scholarship or government sites). Return JSON only: {\"queries\": [string]}.\n\nTASK:\n" + prompt.slice(0, 6000), "lite");
    const m = String(out.text || "").match(/\{[\s\S]*\}/);
    const q = m ? JSON.parse(m[0]).queries : [];
    const list = (Array.isArray(q) ? q : []).map(x => String(x).trim()).filter(Boolean).slice(0, 3);
    if (list.length) return list;
  } catch {}
  return [prompt.replace(/\s+/g, " ").slice(0, 300)];
}

async function withTavily(prompt, tier, model) {
  const queries = await searchQueries(prompt, model);
  const found = (await Promise.all(queries.map(q => tavilySearch(q).catch(() => [])))).flat();
  const byUrl = new Map();
  for (const r of found) if (!byUrl.has(r.url) || byUrl.get(r.url).score < r.score) byUrl.set(r.url, r);
  const results = [...byUrl.values()].sort((a, b) => (officialScore(b.url) - officialScore(a.url)) || (b.score - a.score)).slice(0, 8);
  const context = results.length
    ? results.map((r, i) => "[" + (i + 1) + "] " + r.title + "\nURL: " + r.url + "\n" + r.content).join("\n\n")
    : "(The search returned nothing.)";
  const out = await model(prompt + "\n\nWEB SEARCH RESULTS (found just now; use only these pages as sources; official university, scholarship and government pages come first and win over any other page; " +
    "give the URL of the page you rely on, and if they do not contain the answer, say it was not found instead of guessing):\n\n" + context, tier);
  return {...out, sources: results.map(r => ({url: r.url, title: r.title})), search: "tavily", queries};
}

async function askGemini(prompt, tier, webSearch) {
  if (webSearch && process.env.TAVILY_API_KEY) return withTavily(prompt, tier, (p, t) => askGemini(p, t, false));
  // Try the main model, then the fallback models when a model is unknown, overloaded or out of quota.
  // "lite": small helper tasks (search queries) go to the cheapest model first to save quota.
  const chain = (tier === "lite" ? [GEMINI.last, GEMINI.fallback] : [webSearch ? GEMINI.search : GEMINI.text, GEMINI.fallback, GEMINI.last]).filter((m, i, a) => m && a.indexOf(m) === i);
  if (tier === "lite") tier = "default";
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
    const search = !enabled ? null : process.env.TAVILY_API_KEY && which !== "anthropic" ? "tavily" : which === "gateway" ? null : which === "gemini" ? "google" : "claude";
    return res.status(200).json({enabled, webSearch: Boolean(search), search, provider: enabled ? which : null, reason, version: 3});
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
      : body.webSearch && process.env.TAVILY_API_KEY ? await withTavily(prompt, tier, (p, t) => askGateway(p, t, gatewayToken(req)))
      : await askGateway(prompt, tier, gatewayToken(req));
    if (which === "gateway") gatewayCheck = {at: Date.now(), ok: true, why: ""};
    return res.status(200).json({...out, provider: which});
  } catch (e) {
    return res.status(e.status === 429 ? 429 : 502).json({error: e.type || "upstream"});
  }
};
