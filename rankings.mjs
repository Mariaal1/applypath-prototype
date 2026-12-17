// University and programme rankings used for the "how top" filter.
// QS World University Rankings 2027 (published 18 June 2026): overall rank of the university.
// null = not in the QS 2027 top 100 or not ranked overall (many specialist business schools are not).
// FT Masters in Finance (pre-experience) 2026: rank of the school's finance master's among 70 ranked.
export const rankingSources = {
  qs: {name: "QS World University Rankings 2027", short: "QS 2027", url: "https://www.topuniversities.com/world-university-rankings"},
  ft: {name: "FT Masters in Finance 2026", short: "FT MiF 2026", url: "https://rankings.ft.com/rankings/3036/masters-in-finance-pre-experience-2026"}
};

const bySchool = {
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
  return {qs: r.qs ?? null, ft: r.ft ?? null};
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
  return parts.length ? parts.join(" · ") : "Not in QS 2027 top 100 or FT MiF 2026";
}

// A rough admission-difficulty guide from ranking tier, grades and tests. Not a probability.
export function chance(p, profile) {
  if (!profile.grades) return null;
  const r = rankOf(p);
  const tier = (r.qs && r.qs <= 15) || (r.ft && r.ft <= 15) ? 3 : (r.qs && r.qs <= 60) || (r.ft && r.ft <= 40) ? 2 : 1;
  let strength = {top: 3, strong: 2, good: 1, average: 0}[profile.grades] ?? 1;
  if (profile.test === "valid") strength += 0.5;
  if (Number(profile.workYears) >= 1) strength += 0.25;
  const gap = tier - strength;
  if (gap >= 1.5) return {k: "reach", label: "Reach"};
  if (gap >= 0.25) return {k: "target", label: "Target, competitive"};
  if (gap > -1) return {k: "target", label: "Target"};
  return {k: "safer", label: "Safer choice"};
}
