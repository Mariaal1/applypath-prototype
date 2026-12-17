// Tuition found by Claude with web search, cached in this browser.
const KEY = "applypath.tuition.v1";
let cache = {};
try { cache = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { cache = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {} };

// Fees published on official pages (checked 17 Dec 2026). Used until Claude checks a programme.
const known = {
  "tum-informatics": {found: true, amount: "4,000–6,000", currency: "EUR", period: "per semester (non-EU)", eurPerYear: 8000, source: "https://www.tum.de/en/studies/fees/tuition"},
  "mannheim-mmm": {found: true, amount: "1,500", currency: "EUR", period: "per semester (non-EU, Baden-Württemberg)", eurPerYear: 3000, source: "https://www.uni-mannheim.de/tuitionfees"}
};
export const tuitionOf = id => cache[id] || known[id] || null;

export const budgets = {"10000": "Up to €10,000 a year", "20000": "Up to €20,000 a year", "35000": "Up to €35,000 a year",
  "50000": "Up to €50,000 a year", "70000": "Up to €70,000 a year", "any": "No fixed limit"};

// true = over budget, false = fits, null = unknown
export function overBudget(id, profile) {
  const limit = profile.budget === "free" ? 0 : Number(profile.budget);
  if (profile.budget === "free") { const x = cache[id] || known[id]; return x && Number.isFinite(x.eurPerYear) ? x.eurPerYear > 0 : null; }
  const t = cache[id] || known[id];
  if (!limit || !t || !Number.isFinite(t.eurPerYear)) return null;
  return t.eurPerYear > limit;
}

export function tuitionText(id) {
  const t = cache[id] || known[id];
  if (!t) return null;
  if (!t.found) return "Tuition not found on the official site — check the source";
  return t.amount + " " + t.currency + " " + (t.period || "total") + (t.eurPerYear ? " · about €" + Math.round(t.eurPerYear).toLocaleString("en-GB") + " a year" : "") +
    (t.scholarships ? " · " + t.scholarships : "");
}

export async function checkTuition(sample, p) {
  const limits = await sample.limits?.().catch(() => ({})) ?? {};
  const prompt = [
    "Find the tuition fee for international (non-EU / overseas) students for the programme below, for the 2027 intake or the most recent published year.",
    "Use the university's OFFICIAL website. Do not guess.",
    "Return JSON only: {\"found\": boolean, \"amount\": number (as published), \"currency\": \"GBP|EUR|USD|...\", \"period\": \"per year\"|\"total programme\", \"months\": number (programme length), " +
    "\"eur_per_year\": number (your approximate conversion of the yearly cost to euros), \"year\": \"e.g. 2026/27\", \"scholarships\": \"one short phrase about merit scholarships, or empty\", \"source\": \"https URL of the official page\"}.",
    "Programme: " + p.degree + " at " + p.school + ", " + (p.city || "") + ". Admissions page: " + p.source
  ].join("\n");
  const res = await sample(prompt, {webSearch: Boolean(limits.webSearch), modelTier: "default", cache: false});
  const m = String(res.text || "").match(/\{[\s\S]*\}/);
  if (!m) throw new Error("no json");
  const v = JSON.parse(m[0]);
  const rec = {found: Boolean(v.found) && Number(v.amount) > 0, checked: new Date().toISOString().slice(0, 10)};
  if (rec.found) {
    rec.amount = Math.round(Number(v.amount)).toLocaleString("en-GB");
    rec.currency = String(v.currency || "").slice(0, 4).toUpperCase();
    rec.period = /total/i.test(v.period) ? "total" : "a year";
    rec.eurPerYear = Number(v.eur_per_year) > 0 ? Number(v.eur_per_year) : null;
    rec.year = String(v.year || "").slice(0, 12);
    rec.scholarships = String(v.scholarships || "").slice(0, 120);
  }
  const src = String(v.source || "");
  rec.source = /^https:\/\//.test(src) ? src : (res.sources?.[0]?.url || p.source);
  cache[p.id] = rec; save();
  return rec;
}
