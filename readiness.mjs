// Readiness = the applicant's own answers compared with each programme's published rules.
// It is NOT an admission probability: there is no admissions-outcome data behind it.
const optional = /optional|no longer required|(?<!normally )not required/i;
const alternative = /assessment|or submit/i;
// Does the applicant's degree feed into this kind of programme, or are they changing field?
export const backgroundLabels = {quant:"Mathematics, statistics, CS or data science", econ:"Economics or finance", business:"Business or management",
  engineering:"Engineering or physics", science:"Natural sciences", social:"Social sciences or humanities", law:"Law", other:"Other"};
const feeds = {quant:["quant","engineering"], data:["quant","engineering","science","econ"], computing:["quant","engineering"],
  finance:["econ","quant","business","engineering"], econ:["econ","quant","business"], management:["business","econ","engineering","quant","science","social","law","other"],
  marketing:["business","social","econ","other","quant","law","science","engineering"], policy:["social","econ","law","business","quant","science","engineering","other"]};
export const prerequisites = {quant:"calculus, linear algebra, probability and programming", data:"statistics, linear algebra and programming",
  computing:"programming and discrete maths (or a conversion MSc)", finance:"maths, statistics and introductory finance or economics",
  econ:"micro- and macroeconomics and econometrics", management:"none in particular", marketing:"none in particular", policy:"none in particular"};
// Programmes that bridge a degree into a new field (accept the old degree, teach the new skills).
export function bridges(track, background) {
  if (!["computing", "data", "quant"].includes(track)) return "";
  return {science: "bioinformatics, computational biology or data science for life sciences", social: "computational social science or applied statistics",
    law: "information law, legal tech or AI governance", econ: "business informatics, data science or econometrics", business: "business informatics or information systems",
    other: "conversion master’s in computer science or information systems", engineering: "", quant: ""}[background] || "";
}
export function fieldFit(track, background) {
  if (!background || !feeds[track]) return "unknown";
  if (feeds[track].includes(background)) return "fits";
  // Computer science and quant finance master's normally require a bachelor's in the field: a switch there is an eligibility risk, not just a gap.
  return ["computing", "quant"].includes(track) ? "hard" : "switch";
}
// How a programme treats GRE/GMAT, from its published wording.
export function greClass(p) {
  const g = p.gre || "";
  if (!g) return "unknown";
  if (/assessment|admission test|online (bocconi )?test|bocconi online test|CFA|recommendation letter|BT Methods/i.test(g)) return "alternative";
  const negated = /not required|no longer required|not normally required|normally not required|not compulsory/i;
  if (/required|\bneed|must|no (gre\/gmat )?waiver|checklist includes/i.test(g.replace(negated, ""))) return "required";
  if (/waiver/i.test(g)) return "waivable";
  if (/optional/i.test(g) || negated.test(g)) return "optional";
  return "unknown";
}
export const englishEvidenceAfterApplication = new Set(["ox-mafe","ox-mfe","imp-fin"]);

export function readiness(p, profile, hasDate) {
  const gaps = [], ok = [];
  const gre = p.gre || "";
  if (profile.test === "valid") ok.push(profile.greScore ? "GRE/GMAT "+profile.greScore+" in hand" : "GRE/GMAT score in hand");
  else if (optional.test(gre)) ok.push("GRE/GMAT optional on the programme page");
  else if (/normally not required|not normally required|exception|waiver|exempt/i.test(gre) && !/no (test |GRE\/GMAT )?waiver/i.test(gre)) {
    gaps.push({t:"Check whether your profile needs a GRE/GMAT score", d:7});
  }
  else if (alternative.test(gre) || greClass(p)==="alternative") gaps.push({t:profile.test==="no"?"Take the programme’s own admission test instead of GRE/GMAT":"Take the programme’s own assessment or a GRE/GMAT", d:21});

  else if (greClass(p)==="required" || /submit .*score|official, valid/i.test(gre)) gaps.push({t:profile.test==="no"?"GRE/GMAT required — you said you won’t take it":"GRE/GMAT score needed", d:profile.test==="no"?99:42});
  else if (["US","CA"].includes(p.country)) gaps.push({t:"Confirm whether a GRE/GMAT score is needed", d:7});
  else ok.push("No GRE/GMAT rule published — rarely needed here");
  const ielts = parseFloat(profile.ieltsScore);
  const needIelts = parseFloat((String(p.english||"").match(/IELTS(?: score)?(?: of)? ?(?:≥ ?|minimum (?:score )?(?:of )?)?(\d(?:\.\d)?)/i)||[])[1]);
  if (profile.english === "valid" && ielts && needIelts && ielts < needIelts) gaps.push({t:"IELTS "+ielts.toFixed(1)+" → this programme asks for "+needIelts.toFixed(1), d:28});
  else if (profile.english === "valid") ok.push(ielts ? "IELTS "+ielts.toFixed(1)+" in hand" : "English result in hand");
  else if (profile.english === "waiver") gaps.push({t:"Confirm the English waiver applies to you", d:7});
  else if (englishEvidenceAfterApplication.has(p.id)) {
    gaps.push({t:"Confirm the separate deadline for English evidence", d:0});
  } else {
    gaps.push({t:"Check which English test or exemption applies and when evidence is due", d:7});
  }
  const fit = fieldFit(p.track, profile.background);
  if (fit==="switch") gaps.push({t:"Changing field: show courses in "+prerequisites[p.track], d:21});
  if (fit==="hard") gaps.push({t:"Usually requires a bachelor’s in this field ("+prerequisites[p.track]+"). Check eligibility, or look for a conversion master’s", d:99});
  if (!hasDate) gaps.push({t:"Confirm the application deadline", d:3});
  const n = gaps.filter(g=>g.d>3).length;
  const band = n===0 ? {k:"ready",label:"Ready to apply"} : n===1 ? {k:"close",label:"Close · 1 gap"} : {k:"work",label:"Needs work · "+n+" gaps"};
  return {band, gaps, ok, weeks: Math.ceil(Math.max(0,...gaps.map(g=>g.d))/7)};
}
