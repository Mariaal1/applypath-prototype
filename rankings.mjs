// University and programme rankings used for the "how top" filter.
// QS World University Rankings 2027 (published 18 June 2026): overall rank of the university.
// null = not in the QS 2027 top 100 or not ranked overall (many specialist business schools are not).
// FT Masters in Finance (pre-experience) 2026: rank of the school's finance master's among 70 ranked.
export const rankingSources = {
  qs: {name: "QS World University Rankings 2027", short: "QS 2027", url: "https://www.topuniversities.com/world-university-rankings"},
  ft: {name: "FT Masters in Finance 2026", short: "FT MiF 2026", url: "https://rankings.ft.com/rankings/3036/masters-in-finance-pre-experience-2026"}
};

export const bySchool = {
  "Carnegie Mellon University": {qs: 55},
  "UC Berkeley Haas": {qs: 20},
  "University of Oxford · Saïd": {qs: 4, ft: 13},
  "MIT Sloan": {qs: 1, ft: 25},
  "Princeton University": {qs: 27},
  "Columbia University": {qs: 43},
  "Columbia University · SIPA": {qs: 43},
  "NYU Tandon": {qs: 58},
  "UCLA Anderson": {qs: 49},
  "University of Washington": {qs: 92},
  "Boston University · Questrom": {qs: 94},
  "University of Cambridge": {qs: 6},
  "London School of Economics": {qs: 62},
  "Imperial College London": {qs: 2, ft: 17},
  "University College London": {qs: 8},
  "King’s College London": {qs: 37},
  "Bayes Business School": {ft: 16},
  "University of Manchester": {qs: 40},
  "University of Warwick": {qs: 68, ft: 37},
  "University of Edinburgh": {qs: 35, ft: 49},
  "University of Bristol": {qs: 57},
  "Lancaster University": {ft: 56},
  "Duke University": {qs: 70},
  "University of British Columbia": {qs: 45},
  "University of Toronto": {qs: 32},
  "Delft University of Technology": {qs: 48},
  "Erasmus University Rotterdam · RSM": {ft: 32},
  "Technical University of Munich": {qs: 25},
  "HEC Paris": {ft: 7},
  "ETH Zurich": {qs: 8},
  "EPFL": {qs: 22},
  "Esade": {ft: 12},
  "Bocconi University": {ft: 26},
  "Trinity College Dublin": {qs: 75, ft: 34},
  "UCD Michael Smurfit Graduate Business School": {ft: 64},
  "Stockholm School of Economics": {ft: 23},
  "University of Zurich & ETH Zurich": {qs: 8},
  "Frankfurt School of Finance & Management": {ft: 41},
  "IE Business School": {ft: 10},
  "National University of Singapore": {qs: 10},
  "Nanyang Technological University": {qs: 12},
  "Hong Kong University of Science and Technology": {qs: 33},
  "HKUST Business School": {qs: 33},
  "University of Hong Kong": {qs: 11},
  "University of Melbourne": {qs: 22}
};

export function rankOf(p) {
  if (p.rank) return p.rank;
  const r = bySchool[p.school] || {};
  // The FT ranking covers finance master's only, so it is not shown for other subjects.
  return {qs: r.qs ?? null, ft: ["finance", "quant", "econ"].includes(p.track) ? (r.ft ?? null) : null};
}

// Does the programme meet the level the applicant asked for?
export function meetsLevel(p, profile) {
  const max = Number(profile.rankMax);
  if (!max) return true;
  const r = rankOf(p);
  if (profile.rankSource === "ft") return r.ft !== null && r.ft <= max;
  if (profile.rankSource === "either") return (r.qs !== null && r.qs <= max) || (r.ft !== null && r.ft <= max);
  return r.qs !== null && r.qs <= max;
}

export function rankLabel(p) {
  const r = rankOf(p), parts = [];
  if (r.qs) parts.push("QS 2027 #" + r.qs);
  if (r.ft) parts.push("FT MiF 2026 #" + r.ft);
  return parts.length ? parts.join(" · ") : ["finance", "quant", "econ"].includes(p.track) ? "Not in QS top 100 or FT MiF" : "Not in QS 2027 top 100";
}

// Normalised GPA (0–1) from the number and its scale, or from the "grades" answer.
export function gpaShare(profile) {
  const v = parseFloat(String(profile.gpa || "").replace(",", "."));
  const scale = Number(profile.gpaScale) || 5;
  if (v > 0 && v <= scale) {
    // Russian 5-point averages cluster high: 4.0 ≈ "good", 4.5 ≈ "strong", 4.8+ ≈ top.
    if (scale === 5) return Math.min(1, 0.55 + (v - 3) * 0.2);
    return v / scale;
  }
  return {top: 0.93, strong: 0.86, good: 0.78, average: 0.68}[profile.grades] ?? null;
}

// Typical admit rates for international applicants to taught master's, by how selective the school is.
// Ballpark figures used only to give a rough starting point; schools rarely publish programme-level rates.
// Schools whose finance/quant master's are far more selective than their overall QS rank suggests.
const selective = {"London School of Economics": 0.12, "Carnegie Mellon University": 0.12, "Princeton University": 0.08, "Columbia University": 0.15,
  "UC Berkeley Haas": 0.12, "HEC Paris": 0.15, "Bocconi University": 0.25, "NYU Tandon": 0.3, "University of Toronto": 0.2};
function baseRate(p) {
  if (selective[p.school]) return selective[p.school];
  const r = rankOf(p);
  const best = Math.min(r.qs ?? 999, r.ft ? r.ft * 1.5 : 999);
  if (best <= 10) return 0.12;
  if (best <= 30) return 0.22;
  if (best <= 60) return 0.35;
  if (best <= 100) return 0.5;
  return 0.6;
}

// Rough admission-chance estimate (a range, not a promise) and what would raise it.
export function chance(p, profile, extra = {}) {
  const g = gpaShare(profile);
  if (g === null) return null;
  if (extra.field === "hard") return {k: "reach", label: "Eligibility risk", lo: 0, hi: 5,
    lifts: ["a conversion master’s or pre-master’s", "accredited courses in " + (p.track === "computing" ? "programming, algorithms and discrete maths" : "calculus, linear algebra and probability")]};
  let m = g >= 0.9 ? 1.8 : g >= 0.85 ? 1.4 : g >= 0.8 ? 1.1 : g >= 0.75 ? 0.8 : g >= 0.7 ? 0.55 : 0.35;
  const lifts = [];
  if (g < 0.85) lifts.push("a higher GPA in your remaining terms");
  const gre = extra.greClass || "unknown";
  const score = parseInt(profile.greScore, 10);
  const strongScore = score >= 325 && score <= 340 || score >= 680 && score <= 805;
  if (profile.test === "valid" && strongScore) m *= 1.2;
  else if (profile.test === "valid") m *= 1.05;
  else if (gre === "optional" || gre === "unknown") lifts.push("a strong GRE/GMAT (325+ / 680+)");
  if (extra.ieltsGap) { m *= 0.6; lifts.push("an IELTS score that meets the minimum"); }
  if (extra.field === "switch") { m *= ["management", "marketing", "policy"].includes(p.track) ? 0.9 : 0.65; lifts.push("courses or certificates that cover the prerequisites"); }
  else if (extra.field === "fits" && ["quant", "data", "computing"].includes(p.track) && ["quant", "engineering"].includes(profile.background)) m *= 1.15;
  else if (extra.field === "fits" && ["finance", "econ"].includes(p.track) && ["econ", "quant"].includes(profile.background)) m *= 1.1;
  const work = Number(profile.workYears) || 0;
  if (work >= 1) m *= 1.1; else if (work > 0) m *= 1.05; else lifts.push("a finance or data internship");
  const point = Math.min(0.75, Math.max(0.03, baseRate(p) * m));
  const spread = Math.max(0.04, point * 0.22);
  const lo = Math.max(2, Math.round((point - spread) * 100)), hi = Math.min(85, Math.round((point + spread) * 100));
  const k = point < 0.2 ? "reach" : point < 0.45 ? "target" : "safer";
  return {k, label: "≈" + lo + "–" + hi + "% · " + (k === "reach" ? "Reach" : k === "target" ? "Target" : "Likely"), lo, hi, lifts: lifts.slice(0, 3)};
}
