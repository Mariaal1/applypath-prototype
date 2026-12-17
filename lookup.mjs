// Programme lookup by name, with catalogue and live web results.
// Programmes found this way are stored in this browser and join the catalogue like any other record.
import {programmes, countries, tracks} from "./catalogue.mjs?v=p16";
import {index} from "./logic.mjs?v=p16";
import {getSample} from "./coach.mjs?v=p16";

const KEY = "applypath.custom.v1";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
let custom = load();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(custom)); } catch {} };

function addToCatalogue(rec) {
  if (!countries[rec.country] && rec.countryName) countries[rec.country] = rec.countryName;
  if (index.has(rec.id)) return;
  programmes.push(rec); index.set(rec.id, rec);
}
// Called once at start-up, before the first render.
export function loadCustomProgrammes() { custom.forEach(addToCatalogue); }
export const isCustom = id => custom.some(r => r.id === id);

const safeUrl = u => /^https:\/\/[^\s"<>]+$/i.test(String(u || "")) ? String(u) : "";
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); };

function lookupPrompt(uni, programme, year) {
  return [
    "Find the OFFICIAL page of this graduate programme and extract its admission requirements for the " + year + " intake.",
    "University: " + (uni.name ? uni.name + " (" + uni.country + ", website " + (uni.web || "unknown") + ")" : "Not specified. Find the best exact programme match and provide its university."),
    "Programme the applicant typed: " + programme,
    "Use the university's own website (and its admissions or programme pages) as the source. Do not use rankings, agencies or forums as the source of a requirement.",
    "If a field is not stated on an official page, use null. Never guess numbers or dates. Dates must be for the " + year + " intake; if the page only shows another cycle, leave deadlines empty.",
    "Return ONLY a JSON object, no prose, with keys:",
    "{\"found\": boolean, \"degree\": exact programme title, \"university\": exact university name, \"country\": country name, \"country_code\": ISO alpha-2 code, \"city\": string|null, \"track\": one of " + JSON.stringify(Object.keys(tracks)) + ", " +
    "\"gre\": one sentence on GRE/GMAT policy or null, \"academics\": one sentence on academic entry requirements or null, " +
    "\"english\": one sentence with the English test minimums (e.g. 'IELTS 7.0 overall') or null, \"documents\": one sentence listing required documents or null, " +
    "\"deadlines\": [{\"date\": \"YYYY-MM-DD\", \"label\": string}], \"cycle\": string like 'Fall " + year + "' or 'Check intake', " +
    "\"source\": the official https URL you used, \"note\": one short sentence on anything uncertain}"
  ].join("\n");
}

function parseJSON(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function toRecord(uni, typed, v, year) {
  const slug = (uni.name + "-" + (v.degree || typed)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const clean = x => (typeof x === "string" && x.trim()) ? x.trim().slice(0, 400) : null;
  const dates = Array.isArray(v.deadlines) ? v.deadlines
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d?.date || "") && [Number(year) - 1, Number(year)].includes(Number(d.date.slice(0, 4))))
    .map(d => [d.date, String(d.label || "Application deadline").slice(0, 80)]) : [];
  const cycle = dates.length ? (clean(v.cycle) && String(v.cycle).includes(year) ? clean(v.cycle) : year + " entry") : "Check intake";
  return Object.freeze({
    id: "x-" + slug, school: uni.name, degree: clean(v.degree) || typed, country: uni.cc, countryName: uni.country,
    city: clean(v.city) || uni.country, track: Object.hasOwn(tracks, v.track) ? v.track : "finance",
    gre: clean(v.gre), academics: clean(v.academics), english: clean(v.english), documents: clean(v.documents),
    source: safeUrl(v.source) || safeUrl(uni.web), dates, cycle, scheduleSource: safeUrl(v.source) || safeUrl(uni.web),
    custom: true, checked: today(), note: clean(v.note)
  });
}

// Adds a ready-made programme record (e.g. from the server database) to the catalogue and this browser.
export function addRecord(rec) {
  const r = Object.freeze({...rec, custom: true});
  if (!custom.some(x => x.id === r.id)) { custom.push(r); persist(); }
  addToCatalogue(r);
  return index.get(r.id) || r;
}

// Adds a programme found elsewhere (e.g. the funding finder). Returns the catalogue record.
export function addFound({university, country_code, country, web}, v, year) {
  let cc = String(country_code || "").toUpperCase().slice(0, 2);
  if (cc === "GB") cc = "UK";
  if (!/^[A-Z]{2}$/.test(cc)) cc = "XX";
  const rec = toRecord({name: String(university || "University").slice(0, 120), cc, country: String(country || cc), web: safeUrl(web)}, v.degree || "Master's", v, year);
  if (!custom.some(r => r.id === rec.id)) { custom.push(rec); persist(); }
  addToCatalogue(rec);
  return rec;
}

const lookupWords = text => String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
const aliases = {ucl:"university college london", lse:"london school of economics", cmu:"carnegie mellon", mit:"mit", kcl:"king s college london", ubc:"british columbia"};

export function catalogueLookup(name, programme) {
  const rawName = lookupWords(name).join(" ");
  const institution = lookupWords(aliases[rawName] || rawName);
  const subject = lookupWords(programme).filter(word=>!["in","of","and","the","msc","ms","ma","master","masters"].includes(word));
  if (!institution.length && !subject.length) return [];
  return programmes.filter(p=>{
    const school = lookupWords(p.school).join(" ");
    const degree = lookupWords(p.degree).join(" ");
    return institution.every(t=>school.includes(t)) &&
      subject.every(t=>degree.includes(t) || (t==="finance" && degree.includes("financial")));
  }).slice(0, 8);
}

export function webSearchLink(query, website = "") {
  let host = "";
  try { host = new URL(website).hostname.replace(/^www\./, ""); } catch {}
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", [host && "site:"+host, query, "postgraduate admissions"].filter(Boolean).join(" "));
  return url.href;
}

// Renders the "find any programme" panel into root. onAdded(record) is called after the user adds it.
export function mountLookup(root, {getYear, onAdded}) {
  let preview = null, busy = false;
  root.innerHTML =
    '<details class="surface lookup"><summary><strong>Can’t find your programme?</strong> Look up a university or programme by name</summary>' +
    '<form id="lk-form"><div class="row lookup-row"><label>University<input id="lk-uni" autocomplete="off" maxlength="120" placeholder="e.g. Imperial College London"></label>' +
    '<label>Programme<input id="lk-prog" autocomplete="off" maxlength="120" placeholder="e.g. MS in Financial Engineering"></label></div>' +
    '<div class="actions"><button class="primary" type="submit" id="lk-go">Find with AI</button></div></form>' +
    '<p class="hint" id="lk-status" role="status"></p><div id="lk-preview"></div>' +
    '<p class="hint">Enter a university, a programme, or both. Results include links to the source.</p></details>';
  const $ = s => root.querySelector(s);
  const status = t => { $("#lk-status").textContent = t; };
  $("#lk-form").addEventListener("submit", async event=>{
    event.preventDefault();
    if (busy) return;
    const b = $("#lk-go");
    const name = $("#lk-uni").value.trim(), prog = $("#lk-prog").value.trim();
    if (!name && !prog) { status("Enter a university or a programme."); return; }
    const results = $("#lk-preview");
    const local = catalogueLookup(name, prog);
    const known = name && local.length && local.every(p=>p.school===local[0].school) ? local[0] : null;
    const fallback = message => {
      preview = null;
      results.innerHTML = local.map(p=>'<article class="card lookup-card"><div class="meta">From the ApplyPath catalogue</div><h2>' + esc(p.degree) + '</h2><p class="school">' + esc(p.school) + '</p><dl>' +
        [["Academic entry",p.academics],["GRE / GMAT",p.gre],["English",p.english],["Documents",p.documents]]
          .map(([label,value])=>'<dt>' + label + '</dt><dd>' + esc(value || "Confirm with the programme") + '</dd>').join("") + '</dl>' +
        (safeUrl(p.source) ? '<p><a href="' + esc(p.source) + '" target="_blank" rel="noopener noreferrer">Official admissions source</a></p>' : '') +
        '<button type="button" class="secondary" data-lookup-id="' + esc(p.id) + '">Add to shortlist</button></article>').join("") +
        '<p><a href="' + esc(webSearchLink([name,prog].filter(Boolean).join(" "),known?.source)) + '" target="_blank" rel="noopener noreferrer">Search university pages on Google</a></p>';
      status(message + (local.length ? " Here are matches from the ApplyPath catalogue." : " No catalogue matches for this request."));
    };
    busy = true; b.disabled = true; results.replaceChildren();
    status("Looking for programme sources…");
    try {
      const uni = {name:known?.school || name, cc:known?.country || "XX", country:countries[known?.country] || "Other", web:known?.source || ""};
      const sample = await getSample();
      if (!sample || !(await sample.limits?.())?.webSearch) {
        fallback("Live AI web search is unavailable.");
        return;
      }
      const year = getYear();
      const res = await sample(lookupPrompt(uni, prog, year), {webSearch:true, modelTier:"default", cache:false});
      const v = parseJSON(res.text);
      if (v?.found!==true || !v.degree || !safeUrl(v.source) || (!name && !v.university)) {
        fallback("AI could not verify a specific official programme page.");
        return;
      }
      const inferredCode = String(v.country_code || "").toUpperCase().replace(/^GB$/, "UK");
      const school = known ? uni : {
        name: String(v.university || name).slice(0, 120),
        country: String(v.country || "Other").slice(0, 80),
        cc: /^[A-Z]{2}$/.test(inferredCode) ? inferredCode : "XX"
      };
      preview = toRecord(school, prog, v, year);
      const srcs = (res.sources || []).filter(s => safeUrl(s.url)).slice(0, 4);
      $("#lk-preview").innerHTML = '<article class="card lookup-card"><div class="meta">' + esc(preview.countryName + " · " + preview.city + " · " + preview.cycle) + ' · <span class="badge">Found by AI · check source</span></div>' +
        '<h2>' + esc(preview.degree) + '</h2><p class="school">' + esc(preview.school) + '</p><dl>' +
        [["Academic entry", preview.academics], ["GRE / GMAT", preview.gre], ["English", preview.english], ["Documents", preview.documents],
         ["Application date", preview.dates.map(d => d[0] + " · " + d[1]).join("; ") || "Not found for this intake — confirm on the source"]]
          .map(([k, x]) => '<dt>' + esc(k) + '</dt><dd>' + esc(x || "Not stated on the official page") + '</dd>').join("") + '</dl>' +
        (preview.note ? '<p class="hint">' + esc(preview.note) + '</p>' : '') +
        (preview.source ? '<p><a href="' + esc(preview.source) + '" target="_blank" rel="noopener noreferrer">Official source</a></p>' : '') +
        (srcs.length ? '<p class="hint">Pages the AI read: ' + srcs.map(s => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || s.url) + '</a>').join(" · ") + '</p>' : '') +
        '<div class="actions"><button class="primary" type="button" id="lk-add">Add to catalogue and shortlist</button></div></article>';
      status("Check the details against the official source before relying on them.");
    } catch (e) {
      fallback(e?.code==="rate_limited" ? "Gemini’s live web search has reached its usage limit." : "Live AI web search did not finish.");
    } finally { busy = false; b.disabled = false; }
  });
  root.addEventListener("click", event=>{
    const b = event.target.closest("button");
    if (!b || busy) return;
    if (b.dataset.lookupId) {
      const record = index.get(b.dataset.lookupId);
      if (record && onAdded(record)) { b.textContent = "On shortlist"; b.disabled = true; }
    }
    if (b.id === "lk-add" && preview && onAdded(addRecord(preview))) {
      b.textContent = "On shortlist"; b.disabled = true;
      status(preview.degree + " at " + preview.school + " was added to your shortlist.");
    }
  });
}
