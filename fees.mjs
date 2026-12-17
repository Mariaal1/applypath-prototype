const oxfordMafe = "https://www.sbs.ox.ac.uk/programmes/degrees/msc-applied-financial-economics/application-requirements";
const oxfordMfe = "https://www.sbs.ox.ac.uk/programmes/degrees/msc-financial-economics/application-requirements";
const imperialFees = "https://www.imperial.ac.uk/study/help-centre/postgraduate-admissions/how-do-i-apply-for-postgraduate-study.php";
const uclFees = "https://www.ucl.ac.uk/study/prospective-students/graduate/how-apply/application-fees";
const knownCurrency = {US:"USD",UK:"GBP",CA:"CAD",NL:"EUR",DE:"EUR",FR:"EUR",CH:"CHF",ES:"EUR",IT:"EUR",IE:"EUR",SE:"SEK",DK:"DKK",AT:"EUR",
  SG:"SGD",HK:"HKD",AU:"AUD",NZ:"NZD",JP:"JPY",CN:"CNY",KR:"KRW",BE:"EUR",FI:"EUR",PT:"EUR",NO:"NOK",PL:"PLN",IL:"ILS",AE:"AED",IN:"INR"};
// Unknown countries fall back to USD so the budget never breaks.
const feeCurrency = new Proxy(knownCurrency,{get:(t,k)=>t[k]??"USD"});

// Standard single-application fees checked on 13 December 2026. Unlisted fees are unknown.
const publishedFees = {
  cmu: [125, "https://www.cmu.edu/mscf/admissions/"],
  berkeley: [275, "https://mfe.haas.berkeley.edu/admissions/requirements"],
  "duke-mem": [75, "https://masters.pratt.duke.edu/management/requirements/"],
  "ox-mafe": [75, oxfordMafe],
  "ox-mfe": [75, oxfordMfe],
  "imp-fin": [125, "https://www.imperial.ac.uk/study/courses/postgraduate-taught/finance/"],
  "imp-risk": [125, imperialFees],
  "imperial-ai": [90, imperialFees],
  "imperial-innovation": [125, imperialFees],
  "imperial-marketing": [125, imperialFees],
  ucl: [160, uclFees],
  "ucl-ml": [90, uclFees],
  "ucl-data": [90, uclFees],
  "lse-mpa": [95, "https://www.lse.ac.uk/study-at-lse/Graduate/Prospective-students/Supporting-documents"],
  manchester: [60, "https://www.manchester.ac.uk/study/masters/courses/list/01383/msc-finance/"],
};

export function feeAmount(value) {
  if (value===null || value===undefined || typeof value==="string" && !value.trim()) return null;
  const amount = Number(value);
  const cents = Math.round(amount*100);
  return Number.isSafeInteger(cents) && cents>=0 ? cents : null;
}

export function feeMoney(cents,currency) {
  if (!currency) currency="USD";
  return new Intl.NumberFormat("en-GB",{
    style:"currency",currency,
    minimumFractionDigits:cents%100===0?0:2,maximumFractionDigits:2
  }).format(cents/100);
}

export function feeScenario(programmes,{limits={},estimates={},deferred=[]}={}) {
  const paused = new Set(deferred);
  const currencies = [...new Set(programmes.map(programme=>feeCurrency[programme.country]))];
  const totals = Object.fromEntries(currencies.map(currency=>[currency,{
    budget: feeAmount(limits[currency]), planned: 0, fits: 0, unknown: 0
  }]));
  const rows = programmes.map(programme=>{
    const currency = feeCurrency[programme.country];
    const [published,source] = publishedFees[programme.id] ?? [];
    const estimate = feeAmount(estimates[programme.id]);
    const amount = estimate ?? feeAmount(published);
    const total = totals[currency];
    const row = {programme,currency,amount,source,estimate:estimate!==null};
    if (paused.has(programme.id)) return {...row,status:"deferred"};
    if (amount===null) {
      total.unknown++;
      return {...row,status:"unknown"};
    }
    total.planned += amount;
    if (total.budget===null) return {...row,status:"planned"};
    if (total.fits+amount>total.budget) return {...row,status:"over"};
    total.fits += amount;
    return {...row,status:"in"};
  });
  return {rows,totals};
}
