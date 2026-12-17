// What each admissions test is, and which ones to take for the programmes on the shortlist.
// Facts checked on 17 December 2026 against ETS, mba.com and test-provider pages.
import {greClass} from "./readiness.mjs?v=p16";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

export const exams = {
  gre: {name: "GRE General Test", who: "ETS", url: "https://www.ets.org/gre",
    what: "Graduate admissions test accepted across almost all master’s fields, including business and finance schools.",
    parts: "Verbal and Quantitative Reasoning (130–170 each, total 260–340) plus Analytical Writing (0–6). About 1 h 58 min.",
    cost: "US$249 (from 1 August 2026).", valid: "5 years.", results: "Official scores in 8–10 days.",
    russia: "No test centres in Russia; GRE at Home (online proctored) is open to residents of Russia — check payment and slots in your ETS account.",
    good: "Strong maths applicants: the Quant section is easier to max out than GMAT Quant. Best single test if your list mixes STEM and business programmes."},
  gmat: {name: "GMAT Focus Edition", who: "GMAC", url: "https://www.mba.com/exams/gmat-exam",
    what: "Business-school admissions test. Some finance and management programmes prefer it.",
    parts: "Quantitative Reasoning, Verbal Reasoning and Data Insights, 45 min each (2 h 15 min). Total 205–805.",
    cost: "US$275 at a test centre, US$300 online (US prices; taxes vary by country).", valid: "5 years.", results: "Usually within a few days.",
    russia: "Pearson VUE centres in Russia closed in 2022; check whether the online GMAT is open to you when you register on mba.com.",
    good: "When a programme says it prefers GMAT, or your list is mostly business schools."},
  ielts: {name: "IELTS Academic", who: "British Council / IDP", url: "https://ielts.org",
    what: "English test accepted by virtually every UK, European, Asian and Australian university, and most US ones.",
    parts: "Listening, Reading, Writing, Speaking. Band 0–9 in half bands. About 2 h 45 min.",
    cost: "Set by the test centre in local currency.", valid: "Most universities accept results up to 2 years old.", results: "3–13 days depending on paper or computer test.",
    russia: "Not held in Russia since 2022. Nearest centres: Istanbul, Yerevan, Tbilisi, Almaty, Astana, Dubai.",
    good: "Default choice for UK and European programmes."},
  toefl: {name: "TOEFL iBT", who: "ETS", url: "https://www.ets.org/toefl",
    what: "English test, the usual choice for US programmes and widely accepted in Europe.",
    parts: "Since 21 January 2026: shorter adaptive test (~90 min), scored 1–6 in half points, with a comparable 0–120 score shown until January 2028.",
    cost: "Set by country on the ETS site.", valid: "2 years.", results: "Within a few days.",
    russia: "No test centres in Russia; the TOEFL iBT Home Edition can be taken from home.",
    good: "US-heavy lists, or if you prefer to test from home rather than travel."},
  duolingo: {name: "Duolingo English Test", who: "Duolingo", url: "https://englishtest.duolingo.com",
    what: "Cheap online English test (about 1 hour) that a growing number of universities accept.",
    parts: "Adaptive, scored 10–160.", cost: "US$70.", valid: "2 years.", results: "About 2 days.",
    russia: "Taken online from home.",
    good: "Only if every programme on your list accepts it — many top UK programmes do not."}
};

const own = {
  cmu: "CMU MSCF Quantitative Assessment (free)", baruch: "Baruch Quantitative Background Assessment",
  "bocconi-fin": "Bocconi online test", "bocconi-mafinrisk": "Bocconi online test",
  "frankfurt-mof": "Frankfurt School Admission Test (BT Methods, one attempt)", "esade-gmif": "Esade Admission Test (included in the fee)",
  "ie-mif": "CFA Level I or CAIA Level I", "wu-qf": "an academic recommendation letter instead of GMAT"
};

function accepted(p) {
  const g = p.gre || "";
  return {gre: /GRE/.test(g), gmat: /GMAT/.test(g), prefersGmat: /prefers? GMAT/i.test(g)};
}

function ieltsMin(p) {
  const m = String(p.english || "").match(/IELTS(?: score)?(?: of)? ?(?:≥ ?|minimum (?:score )?(?:of )?)?(\d(?:\.\d)?)/i);
  return m ? parseFloat(m[1]) : null;
}

export function examPlan(programmes, profile) {
  const need = [], helps = [], alt = [], unknown = [];
  let greOnly = 0, gmatOnly = 0, prefer = 0;
  for (const p of programmes) {
    const c = greClass(p), a = accepted(p);
    if (c === "required" || c === "waivable") need.push(p);
    else if (c === "alternative") alt.push(p);
    else if (c === "optional") helps.push(p);
    else unknown.push(p);
    if (c !== "unknown") {
      if (a.gre && !a.gmat) greOnly++;
      if (a.gmat && !a.gre) gmatOnly++;
      if (a.prefersGmat) prefer++;
    }
  }
  const quantish = programmes.filter(p => ["quant", "data", "computing"].includes(p.track)).length;
  let pick, why;
  if (gmatOnly && !greOnly) { pick = "gmat"; why = gmatOnly + " programme(s) on your list mention only the GMAT."; }
  else if (greOnly && !gmatOnly) { pick = "gre"; why = greOnly + " programme(s) on your list mention only the GRE."; }
  else if (greOnly && gmatOnly) { pick = "gre"; why = "Your list has GRE-only and GMAT-only programmes. Start with the GRE (accepted more widely) and check whether the GMAT-only ones take it too."; }
  else if (prefer > programmes.length / 3) { pick = "gmat"; why = "Several of your programmes say they prefer the GMAT."; }
  else if (quantish >= programmes.length / 2) { pick = "gre"; why = "Most of your programmes are quantitative or STEM, where the GRE is the usual test and its Quant section rewards strong maths."; }
  else { pick = "gre"; why = "Every programme that asks for a test accepts either; the GRE costs less and is accepted more widely."; }
  if (!need.length && !alt.length && !helps.length) { pick = null; why = "None of your programmes publish a GRE/GMAT requirement — confirm on each official page."; }

  const mins = programmes.map(p => [p, ieltsMin(p)]).filter(([, v]) => v);
  const target = mins.length ? Math.max(...mins.map(([, v]) => v)) : null;
  const us = programmes.filter(p => p.country === "US").length;
  const english = us > programmes.length / 2 ? "toefl" : "ielts";
  const have = parseFloat(profile.ieltsScore);
  const below = target && have && have < target ? mins.filter(([, v]) => v > have).map(([p]) => p) : [];
  return {need, helps, alt, unknown, pick, why, english, target, below, have};
}

export function renderExamAdvice(root, programmes, profile, source) {
  if (!root) return;
  const card = k => {
    const e = exams[k];
    return '<details class="exam-card"><summary><strong>' + esc(e.name) + '</strong> — ' + esc(e.what) + '</summary><dl>' +
      '<dt>Format</dt><dd>' + esc(e.parts) + '</dd><dt>Cost</dt><dd>' + esc(e.cost) + '</dd><dt>Valid for</dt><dd>' + esc(e.valid) + '</dd>' +
      '<dt>Results</dt><dd>' + esc(e.results) + '</dd><dt>From Russia</dt><dd>' + esc(e.russia) + '</dd><dt>Best for</dt><dd>' + esc(e.good) + '</dd></dl>' +
      '<a href="' + e.url + '" target="_blank" rel="noopener noreferrer">Official site (' + esc(e.who) + ')</a></details>';
  };
  let advice = "";
  if (programmes.length) {
    const x = examPlan(programmes, profile);
    const names = list => list.map(p => esc(p.school.replace(/ ·.*/, ""))).join(", ");
    const gmatGre = profile.test === "no"
      ? (x.need.length ? '<p><strong>You chose not to take GRE/GMAT.</strong> These need one, so they are hidden from your matches: ' + names(x.need) + '.</p>' : '<p>None of these programmes strictly require GRE/GMAT. ✓</p>') +
        (x.alt.length ? '<p>Programmes with their own alternative: ' + x.alt.map(p => esc(p.school.replace(/ ·.*/, "")) + " — " + esc(own[p.id] || "own test")).join("; ") + '.</p>' : '')
      : (x.pick ? '<p><strong>GRE or GMAT: take the ' + exams[x.pick].name + '.</strong> ' + esc(x.why) + '</p>' : '<p>' + esc(x.why) + '</p>') +
        (x.need.length ? '<p>Required by: ' + names(x.need) + '.</p>' : '') +
        (x.helps.length ? '<p>Optional but a strong score helps: ' + names(x.helps) + '.</p>' : '') +
        (x.alt.length ? '<p>Accept their own test instead: ' + x.alt.map(p => esc(p.school.replace(/ ·.*/, "")) + " — " + esc(own[p.id] || "own test")).join("; ") + '.</p>' : '') +
        (x.unknown.length ? '<p class="hint">No published test rule found for: ' + names(x.unknown) + ' — check their pages.</p>' : '');
    const eng = '<p><strong>English: ' + exams[x.english].name + (x.target ? ', aim for IELTS ' + x.target.toFixed(1) + ' or higher' : '') + '.</strong> ' +
      (x.english === "toefl" ? "Most of your list is in the US." : "Accepted by every programme type on your list.") +
      (x.below.length ? ' Your IELTS ' + x.have.toFixed(1) + ' is below the minimum for: ' + names(x.below) + '.' : '') + '</p>';
    advice = '<div class="exam-advice"><h3>Tests to take for ' + esc(source) + '</h3>' + gmatGre + eng + '</div>';
  } else {
    advice = '<p class="hint">Add programmes to your shortlist and ApplyPath will tell you exactly which tests to take.</p>';
  }
  root.innerHTML = advice + '<div class="exam-cards"><p class="hint">What these tests are:</p>' + ["gre", "gmat", "ielts", "toefl", "duolingo"].map(card).join("") + '</div>';
}
