// World university directory (open Hipo list, ~10k universities) + programme lookup with AI web search.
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

let dir = null;
async function directory() {
  if (dir) return dir;
  const res = await fetch("./universities.json");
  dir = await res.json();
  return dir;
}

const safeUrl = u => /^https:\/\/[^\s"<>]+$/i.test(String(u || "")) ? String(u) : "";
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); };

function lookupPrompt(uni, programme, year) {
  return [
    "Find the OFFICIAL page of this graduate programme and extract its admission requirements for the " + year + " intake.",
    "University: " + uni.name + " (" + uni.country + ", website " + (uni.web || "unknown") + ")",
    "Programme the applicant typed: " + programme,
    "Use the university's own website (and its admissions or programme pages) as the source. Do not use rankings, agencies or forums as the source of a requirement.",
    "If a field is not stated on an official page, use null. Never guess numbers or dates. Dates must be for the " + year + " intake; if the page only shows another cycle, leave deadlines empty.",
    "Return ONLY a JSON object, no prose, with keys:",
    "{\"found\": boolean, \"degree\": exact programme title, \"city\": string|null, \"track\": one of " + JSON.stringify(Object.keys(tracks)) + ", " +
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

// Renders the "find any programme" panel into root. onAdded(record) is called after the user adds it.
export function mountLookup(root, {getYear, onAdded}) {
  let picked = null, preview = null, busy = false;
  root.innerHTML =
    '<details class="surface lookup"><summary><strong>Can’t find your programme?</strong> Search 10,000+ universities and let the AI look it up on the official site</summary>' +
    '<div class="row lookup-row"><label>University<input id="lk-uni" autocomplete="off" placeholder="Start typing, e.g. Columbia, LSE, Sorbonne" role="combobox" aria-expanded="false" aria-controls="lk-list"></label>' +
    '<label>Programme<input id="lk-prog" maxlength="120" placeholder="e.g. MS in Financial Engineering"></label></div>' +
    '<ul id="lk-list" class="lookup-list" role="listbox" hidden></ul>' +
    '<div class="actions"><button class="primary" type="button" id="lk-go">Find with AI</button></div>' +
    '<p class="hint" id="lk-status" role="status"></p><div id="lk-preview"></div>' +
    '<p class="hint">University list: open Hipo university-domains list. Requirements come from the programme’s official page via web search; always check the linked source.</p></details>';
  const $ = s => root.querySelector(s);
  const status = t => { $("#lk-status").textContent = t; };
  $("#lk-uni").addEventListener("focus", () => directory().catch(() => status("Could not load the university list.")));
  $("#lk-uni").addEventListener("input", async e => {
    picked = null;
    const q = e.target.value.trim().toLowerCase();
    const list = $("#lk-list");
    if (q.length < 2) { list.hidden = true; return; }
    const d = await directory();
    const scored = [];
    for (const r of d) {
      const n = r[0].toLowerCase(), i = n.indexOf(q);
      if (i < 0) continue;
      const rank = n.startsWith(q) || n.startsWith("university of " + q) || n.startsWith("the " + q) ? 0 : (i === 0 || n[i - 1] === " ") ? 1 : 2;
      scored.push([rank, r[0].length, r]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const hits = scored.slice(0, 8).map(x => x[2]);
    list.innerHTML = hits.map((r, i) => '<li role="option"><button type="button" data-pick="' + i + '">' + esc(r[0]) + ' <small>' + esc(r[2]) + '</small></button></li>').join("") ||
      '<li class="hint">No match in the list — you can still type the full name.</li>';
    list.hidden = false; e.target.setAttribute("aria-expanded", "true");
    list.onclick = ev => {
      const b = ev.target.closest("[data-pick]"); if (!b) return;
      const r = hits[Number(b.dataset.pick)];
      picked = {name: r[0], cc: r[1], country: r[2], web: r[3]};
      $("#lk-uni").value = r[0]; list.hidden = true; $("#lk-uni").setAttribute("aria-expanded", "false"); $("#lk-prog").focus();
    };
  });
  root.addEventListener("click", async ev => {
    const b = ev.target.closest("button"); if (!b || busy) return;
    if (b.id === "lk-go") {
      const name = $("#lk-uni").value.trim(), prog = $("#lk-prog").value.trim();
      if (!name || !prog) { status("Enter both the university and the programme."); return; }
      const uni = picked && picked.name === name ? picked : {name, cc: "XX", country: "Other", web: ""};
      const sample = await getSample();
      if (!sample) { status("Programme lookup needs the AI assistant, which is not switched on for this site yet."); return; }
      busy = true; b.disabled = true; status("AI is searching the official site… this can take up to a minute.");
      try {
        let search = false;
        try { search = Boolean((await sample.limits?.())?.webSearch); } catch {}
        const year = getYear();
        const res = await sample(lookupPrompt(uni, prog, year), {webSearch: search, modelTier: "default", cache: false});
        const v = parseJSON(res.text);
        if (!v || v.found === false) { status("AI could not find an official page for this programme. Check the spelling or the university’s site."); return; }
        preview = toRecord(uni, prog, v, year);
        const srcs = (res.sources || []).filter(s => safeUrl(s.url)).slice(0, 4);
        $("#lk-preview").innerHTML = '<article class="card lookup-card"><div class="meta">' + esc(uni.country + " · " + preview.city + " · " + preview.cycle) + ' · <span class="badge">Found by AI · check source</span></div>' +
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
        status(e?.code === "rate_limited" ? "Too many requests right now. Try again in a minute." : e?.code === "not_granted" ? "AI is not available for this page." : "The lookup did not finish. Try again.");
      } finally { busy = false; b.disabled = false; }
      return;
    }
    if (b.id === "lk-add" && preview) {
      if (!custom.some(r => r.id === preview.id)) { custom.push(preview); persist(); }
      addToCatalogue(preview);
      onAdded(preview);
      $("#lk-preview").innerHTML = ""; $("#lk-prog").value = "";
      status(preview.degree + " at " + preview.school + " was added to the catalogue and your shortlist.");
    }
  });
}
