import { countries, profileCountries, programmes, tracks } from "./catalogue.mjs?v=p16";
import {englishEvidenceAfterApplication,greClass} from "./readiness.mjs?v=p16";
import {meetsLevel} from "./rankings.mjs?v=p16";

export const index = new Map(programmes.map(p => [p.id, p]));
export const relatedTracks = {quant:["finance","econ","data"],finance:["quant","econ"],econ:["finance","quant","policy"],data:["computing","quant"],
  computing:["data"],management:["marketing"],marketing:["management"],policy:["econ"]};
export const defaultProfile = {track:"explore",interest:"",country:"both",year:"2027",background:"quant",test:"maybe",english:"none",greScore:"",ieltsScore:"",grades:"",gpa:"",gpaScale:"5",workYears:"0",rankSource:"qs",rankMax:"any",budget:"any",funding:"",residence:"RU",countryAny:"",degreeTitle:"",goal:""};
export const labels = {quant:"Mathematics, statistics or computer science",econ:"Economics or finance",engineering:"Engineering or physics",other:"Other discipline"};
export const checkedOn = "2026-12-13";

export function safe(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
}

export const dateLabel = iso => new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(iso+"T12:00:00Z"));
export function shift(iso, days) {
  const d = new Date(iso+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}

export function todayLocal(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
}

export function rank(profile) {
  const destinations = profileCountries(profile);
  return programmes.map(p => {
    const fit = [];
    let score = 0;
    if (p.track === profile.track) { score += 7; fit.push("Matches your subject"); }
    if (destinations.includes(p.country)) { score += 4; fit.push("Preferred destination"); }
    if (p.cycle.includes(profile.year)) { score += 3; fit.push("Target entry year"); }
    if (p.cycle !== "Check intake" && !p.cycle.includes(profile.year)) score -= 4;
    if (profile.test !== "valid" && /optional|or submit|no longer required|not normally required/i.test(p.gre ?? "")) {
      score += 1;
      fit.push("A route without a GRE/GMAT score may be available");
    }
    if (p.track === "quant" && ["quant","engineering"].includes(profile.background)) score += 1;
    if (p.track === "econ" && profile.background === "econ") score += 1;
    return {p, score, reason:fit.slice(0,2).join(" · ") || "Catalogue option"};
  }).sort((a,b)=>b.score-a.score || a.p.school.localeCompare(b.p.school));
}

export function filterRank(ranked, {query="",country="all",track="all",shortlist=false}, ids) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return ranked.filter(({p}) => (country==="all"||p.country===country) && (track==="all"||p.track===track) &&
    (!shortlist||ids.includes(p.id)) && terms.every(s=>[p.school,p.degree,p.city,p.country,countries[p.country],tracks[p.track]].join(" ").toLowerCase().includes(s)));
}

const subjectTerms = {
  computing:/\b(?:ai|ml|computer science|computing|machine learning|artificial intelligence|software engineering|informatics)\b|искусственн.*интеллект|машинн.*обучен|информатик|компьютерн\p{L}*\s+наук|программн\p{L}*\s+инженери|(?:^|[^\p{L}])ии(?:$|[^\p{L}])/u,
  data:/\b(?:data science|data analytics|data analysis|big data|business analytics|statistics|statistical science)\b|анализ\p{L}*\s+данн|наук[ауеи] о данн|аналитик\p{L}*\s+данн|статистик|д(?:ата|ейта) сайенс/u,
  management:/\b(?<!risk )(?<!financial )management\b|\b(?:entrepreneurship|entrepreneurial|entrepreneur|innovation|business administration|product design|startups?)\b|менеджмент|предпринимател|инноваци|управлени.*(?:продукт|бизнес|инженер)|продакт/,
  marketing:/\b(?:marketing|advertising|customer insight)\b|маркетинг|реклам/,
  policy:/\b(?:public policy|public administration|policy analysis|policy|government|public affairs)\b|госуправлен|государственн.*(?:политик|управлен)|публичн.*политик/,
  quant:/\b(?:quant|quantitative finance|financial engineering|computational finance|financial mathematics|mathematical finance|risk modelling|risk modeling|risk management|stochastic calculus)\b|квант|количественн.*финанс|финансов.*(?:инженер|математ)|моделирован.*риск/,
  finance:/\b(?:corporate finance|investment|investing)\b|инвестиц|корпоративн.*финанс/,
  econ:/\b(?:economics|financial economics|macroeconomics|microeconomics|econometrics)\b|экономик|макроэконом|микроэконом|эконометрик/
};
const generalFinance = /\b(?:finance|financial)\b|финанс/;
const searchFiller = new Set(("i i'm am want would like to please find show me suggest recommend explore interested in and or " +
  "with without only by a the any top good some more about for of my course courses program programs programme programmes university universities school schools " +
  "master masters msc ms degree postgraduate graduate study studying year entry intake uk usa us united kingdom states " +
  "britain preferred still exploring gre gmat mandatory required optional score scores no только или и в из на по без для мне хочу ищу найти покажи " +
  "подбери интересуют магистратура магистратуру магистратуре программу программы вуз вузы университет университеты сша " +
  "англии англия великобритания великобритании обязательного любой любые куда можно год поступление поступить").split(/\s+/));
const schoolAliases = {ucl:"university college london",lse:"london school of economics",cmu:"carnegie mellon",ubc:"university of british columbia"};
const countryTerms = {
  UK:/\b(?:uk|united kingdom|great britain|britain|england|london)\b|великобритани|британи|англи|лондон/u,
  US:/\b(?:usa|united states|america|the us|us only|only us)\b|\bu\.s\.?(?!\p{L})|сша|америк/u,
  CA:/\b(?:canada|canadian)\b|канад/u,
  NL:/\b(?:the netherlands|netherlands|holland|dutch universities)\b|нидерланд|голланди/u,
  DE:/\b(?:germany|german universities)\b|германи/u,
  FR:/\b(?:france|french universities)\b|франци/u,
  CH:/\b(?:switzerland|swiss universities)\b|швейцари/u,
  ES:/\b(?:spain|spanish universities)\b|испани/u,
  IT:/\b(?:italy|italian universities|milan)\b|итали|милан/u,
  IE:/\b(?:ireland|dublin)\b|ирланди|дублин/u,
  SE:/\b(?:sweden|stockholm)\b|швеци|стокгольм/u,
  DK:/\b(?:denmark|copenhagen)\b|дани[ия]|копенгаген/u,
  AT:/\b(?:austria|vienna)\b|австри|вен[аеу]\b/u,
  SG:/\b(?:singapore)\b|сингапур/u,
  HK:/\b(?:hong kong)\b|гонконг/u,
  AU:/\b(?:australia|melbourne)\b|австрали|мельбурн/u
};
const countryCode = /\b(?:UK|US|CA|NL|DE|FR|CH|ES)\b/g;
const outsideCatalogue = /\b(?:new zealand|portugal|finland|norway|belgium|poland|japan|china|south korea|india|united arab emirates)\b|нов\p{L}*\s+зеланди|португали|финлянди|норвеги|бельги|польш|япони|кита[йеяю]|коре[яиюе]|инди[яиюе]/u;

function searchedSubjects(q) {
  const found = Object.entries(subjectTerms).filter(([,pattern])=>pattern.test(q)).map(([track])=>track);
  if (!found.length && generalFinance.test(q)) return ["finance","quant","econ"];
  return found;
}

export function interpretQuery(query) {
  const q = query.toLowerCase();
  const explicitCodes = query.match(countryCode) ?? [];
  const matchedCountries = Object.entries(countryTerms).filter(([,pattern])=>pattern.test(q)).map(([code])=>code);
  const requestedCountries = [...new Set([...explicitCodes,...matchedCountries])];
  const unavailableDestination = !requestedCountries.length && outsideCatalogue.test(q);
  const testOptional = /no (mandatory |required )?(gre|gmat)|without (a |the )?(gre|gmat)|(?:gre|gmat) optional|без (обязательн\S* )?(gre|gmat)/i.test(q);
  const subjects = searchedSubjects(q);
  const yearMatch = q.match(/\b20(27|28)\b/);
  const school = q.match(/berkeley|oxford|carnegie mellon|cambridge|baruch|warwick|edinburgh|princeton|imperial|rutgers|lancaster|manchester|boston|bristol|columbia|duke|bayes|delft|eth zurich|epfl|toronto|british columbia|mannheim|hec paris|sciences po|esade|\b(?:cmu|ucl|mit|lse|ubc)\b/)?.[0];
  const requestedSchool = schoolAliases[school] ?? school;
  const queryWithoutSchool = school ? q.replace(school," ") : q;
  const queryWithoutDestinations = Object.values(countryTerms).reduce((text,pattern)=>
    text.replace(new RegExp(pattern.source,pattern.flags+"g")," "),queryWithoutSchool);
  const keywords = subjects.length ? [] : (queryWithoutDestinations.match(/[\p{L}]+/gu) ?? [])
    .filter(word=>word.length>2 && !searchFiller.has(word));
  const terms = [
    ...requestedCountries.map(code=>countries[code]),...subjects.map(track=>tracks[track]),testOptional&&"GRE or GMAT optional",
    /programming|coding|код|программир/.test(q)&&"programming computation",
    /risk|риск/.test(q)&&"risk management",/data|данн/.test(q)&&"data analytics"
  ].filter(Boolean);
  const tags = [testOptional&&"No mandatory GRE/GMAT",yearMatch?.[0]].filter(Boolean);
  return {requestedCountries,unavailableDestination,testOptional,subjects,keywords,requestedSchool,year:yearMatch?.[0],expanded:[query,...terms].join(". "),tags};
}

export function queryCandidates(query,profile) {
  const request = interpretQuery(query);
  const destinations = request.requestedCountries.length ? request.requestedCountries : profileCountries(profile);
  if (destinations.length && !request.unavailableDestination) request.tags.unshift(destinations.map(code=>countries[code]).join(", "));
  const related = new Set(request.subjects.flatMap(s=>relatedTracks[s]||[]).filter(t=>!request.subjects.includes(t)));
  const subjectMatches = rank(profile).filter(({p})=>{
    if (request.subjects.length) return request.subjects.includes(p.track) || related.has(p.track);
    const catalogueWords = [p.school,p.degree,p.city,countries[p.country],tracks[p.track]].join(" ").toLowerCase();
    return request.keywords.every(word=>catalogueWords.includes(word));
  });
  const providers=subjectMatches.filter(({p})=>{
    if (request.unavailableDestination || (destinations.length && !destinations.includes(p.country))) return false;
    if (!meetsLevel(p,profile)) return false;
    if (profile.test==="no" && greClass(p)==="required") return false;
    if (request.year && p.cycle!=="Check intake" && !p.cycle.includes(request.year)) return false;
    return !request.testOptional || /optional|no longer required|not normally required|free mscf assessment/i.test(p.gre??"");
  }).map(row=>{
    const {p}=row;
    const reason=[];
    let score=row.score*.08;
    if (request.requestedSchool && p.school.toLowerCase().includes(request.requestedSchool)) {score+=6;reason.push("Requested institution");}
    if (destinations.includes(p.country)) {score+=2;reason.push("Matches requested destination");}
    if (request.subjects.includes(p.track)) {
      score+=2.6;reason.push("Matches requested subject");
    } else if (related.has(p.track)) {
      score+=0.8;reason.push("Related subject: "+tracks[p.track]);
    }
    if (request.testOptional) reason.push("Published policy allows a route without GRE/GMAT");
    if (request.year && p.cycle.includes(request.year)) {score+=.6;reason.push("Matches stated intake year");}
    return {...row,score,reason:reason.slice(0,2).join(" · ")||row.reason};
  }).sort((a,b)=>b.score-a.score);
  return {request,providers,subjectAvailable:subjectMatches.length>0};
}

export function availableRounds(p, year, now) {
  return p.cycle.includes(year) ? p.dates.filter(([date]) => date >= now) : [];
}

export function deadlineFor(p, profile, choice = {}, now) {
  if (choice.date && /^\d{4}-\d{2}-\d{2}$/.test(choice.date) && choice.date >= now &&
      (!choice.official || availableRounds(p, profile.year, now).some(([iso])=>iso===choice.date))) {
    return {date:choice.date, official:Boolean(choice.official)};
  }
  if (choice.unset) return null;
  const first = availableRounds(p, profile.year, now)[0];
  return first ? {date:first[0], official:true} : null;
}

const mscfAssessment = {
  roundDeadline:"2027-03-01",
  date:"2027-03-16",
  source:"https://www.cmu.edu/mscf/admissions/mscf-quantitative-assessment"
};

function greSteps(p, profile, deadline, today, before, add) {
  const area = "GRE / GMAT";
  const task = (code,title,date,detail,source=p.source) => add(code,title,date,area,detail,source);
  const checkDate = deadline ? before(49) : today;
  const rule = p.gre ?? "Confirm the accepted tests and any exemptions on the programme page.";

  if (p.id==="baruch") {
    task("test","Plan for Baruch’s Quantitative Background Assessment",checkDate,rule);
    return;
  }
  if (p.id==="cmu" && profile.test!=="valid") {
    task("test","Choose the MSCF assessment or send a valid GRE / GMAT score",checkDate,rule,mscfAssessment.source);
    if (deadline?.official && deadline.date===mscfAssessment.roundDeadline && profile.test!=="valid") {
      task("assessment-prep","Prepare for the MSCF assessment if you choose this route",deadline.date,
        "Submit the application for this round first. Carnegie Mellon sends assessment scheduling instructions after the application deadline.",
        mscfAssessment.source);
      add("assessment","MSCF Quantitative Assessment · Round 2",mscfAssessment.date,area,
        "Published Fall 2027 session. This appointment applies if you choose the assessment route and have an active Round 2 application.",
        mscfAssessment.source,"Official assessment date");
    }
    return;
  }

  if (profile.test==="valid") {
    task("test","Check score validity and reporting instructions",checkDate,rule);
    return;
  }
  if (/optional|normally not required|no longer required/i.test(rule)) {
    task("test","Check whether an optional GRE / GMAT score would help",checkDate,rule);
    return;
  }
  if (p.id==="ox-mafe" || p.id==="ox-mfe") {
    if (!deadline || before(21)===today) {
      task("test","Check the earliest GRE / GMAT date and score delivery",today,deadline ?
        "Oxford requires a valid score by the deadline for this round. Check test availability and delivery today, and consider another round if the score will arrive too late." :
        "Oxford requires a valid score by its application deadline. Confirm the application round and delivery times before booking.");
      return;
    }
    task("test","Choose GRE or GMAT and book your test",checkDate,rule);
    task("test-sit","Aim to sit the GRE or GMAT",before(21),
      "Suggested test target. Check the provider’s reporting time and available appointments before booking.");
    task("test-send","Aim to send and upload your official score",before(7),
      "Suggested buffer. Oxford requires the official score by the chosen application deadline.");
    return;
  }

  task("test","Confirm whether you need GRE / GMAT for this programme",checkDate,rule);
  if (deadline && p.gre && /required|waiver|exemption/i.test(p.gre)) {
    task("test-route","Check test availability if your application needs a score",before(28),
      "Confirm any exception first. If you need a score, check appointment and reporting dates with the provider before committing to this round.");
  }
}

function englishSteps(p, profile, hasDeadline, today, before, add) {
  const task = (code,title,date,detail) => add(code,title,date,"English",detail,p.source);
  const checkDate = hasDeadline ? before(42) : shift(today,2);
  const evidenceAfterApplication = englishEvidenceAfterApplication.has(p.id);
  const acceptsIELTS = evidenceAfterApplication || ["cmu","berkeley","princeton"].includes(p.id) || /IELTS/i.test(p.english ?? "");
  const rule = evidenceAfterApplication ?
    "You can submit English test results after applying. Confirm the separate evidence deadline and check which test or waiver is accepted." :
    p.english ?? "Confirm the accepted forms of English evidence, exclusions and the date the programme needs them.";

  if (profile.english==="valid") {
    task("english","Check that your English result is accepted and current",checkDate,rule);
    return;
  }
  task("english",profile.english==="waiver" ? "Confirm your English waiver and supporting evidence" :
    "Confirm which English evidence this programme needs",checkDate,rule);
  if (profile.english==="waiver" || !acceptsIELTS) return;
  if (evidenceAfterApplication) {
    task("english-plan","Choose an IELTS Academic date if you still need the test",shift(today,7),
      "Personal planning target to pick a date. Use the programme’s separate evidence deadline to choose a sitting and allow time for the results.");
  } else if (hasDeadline && before(21)!==today) {
    task("english-book","Book IELTS Academic or another accepted test if needed",before(35),
      "Suggested booking target. Check the accepted test format and any exemptions before booking.");
    task("english-sit","Aim to sit your English test",before(21),
      "Suggested test target. Confirm when the programme needs the result and when the provider can send it.");
  } else if (hasDeadline) {
    task("english-plan","Check English test availability and reporting",today,
      "Confirm whether a test applies, when the programme needs the result and whether the provider can deliver in time.");
  }
}

export function timeline(shortlist, profile, deadlines, today, milestones = {}) {
  const items = [];
  for (const id of shortlist) {
    const p = index.get(id);
    if (!p) continue;
    const d = deadlineFor(p,profile,deadlines[id],today);
    const add = (code,title,date,area,detail,source,type="Suggested") =>
      items.push({key:[id,code,date].join(":"),id,title,date,type,area,detail,source});
    const before = days => {
      const target = shift(d.date,-days);
      return target < today ? today : target;
    };
    const milestone = milestones[id];
    if (typeof milestone?.title==="string" && milestone.title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(milestone.date)) {
      const date = new Date(milestone.date+"T12:00:00Z");
      if (Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===milestone.date) {
        add("milestone",milestone.title.trim(),milestone.date,"Research / project","Personal milestone for this programme.",undefined,"Your milestone");
      }
    }
    greSteps(p,profile,d,today,before,add);
    englishSteps(p,profile,Boolean(d),today,before,add);
    if (!d) {
      add("verify","Confirm the application round and deadline",today,"Submission",
        "Choose a published round or enter a personal target to calculate preparation dates.",p.scheduleSource);
      add("review","Check programme requirements and gather existing records",shift(today,3),"Documents",p.documents,p.source);
      add("draft","Outline your statement and list possible referees",shift(today,7),"Documents");
      continue;
    }
    add("docs","Collect transcripts, check translations and request references",before(28),"Documents",p.documents,p.source);
    add("draft","Prepare and review programme-specific statements",before(14),"Documents",
      "Check this programme’s writing prompt and any rules on AI assistance.",p.source);
    add("check","Check documents and scores, then prepare to submit",before(3),"Submission");
    add("submit","Application submission date",d.date,"Submission",undefined,p.scheduleSource,
      d.official?"Official deadline":"Your target date");
  }
  return items.sort((a,b)=>a.date.localeCompare(b.date) || (a.type==="Suggested"?0:1)-(b.type==="Suggested"?0:1));
}

export function draft(type, programme, content, goal) {
  const facts = content.trim();
  if (!facts) return "";
  const subject = programme.degree+" at "+programme.school;
  if (type==="admissions") return "Subject: Application question about "+programme.degree+"\n\nDear Admissions Team,\n\nI am preparing an application for "+subject+". I would appreciate your guidance on the following point:\n\n"+facts+"\n\nCould you please confirm the applicable rule for my intake and point me to any relevant instructions?\n\nThank you for your time.\n\nBest regards,\n[Your name]";
  if (type==="reference") return "Subject: Recommendation request for "+programme.degree+"\n\nDear [Referee name],\n\nWould you be willing to write a recommendation for my application to "+subject+"? I would be grateful if you could speak to the work we did together.\n\nContext I can share: "+facts+"\n\nIf you are available, I can send my CV, the submission instructions and the confirmed deadline. Please let me know if the timing is workable for you.\n\nBest regards,\n[Your name]";
  return "Statement of purpose outline · "+subject+"\n\n1. Motivation\n"+(goal||"[State your career goal and the question that draws you to this field.]")+"\n\n2. Evidence from your work\n"+facts+"\n[Explain what you did, how you approached it and what you learned.]\n\n3. Programme fit\n[Name one or two verified programme components and explain why they matter to your plan.]\n\n4. Next step\n[Describe the work you plan to pursue after the degree. Check the official prompt before writing the final draft.]";
}

export function draftMailto(draftText) {
  const text = draftText.trim();
  if (!text) return "";
  const subject = text.match(/^Subject:[ \t]*(.*)(?:\r?\n|$)/i);
  const body = subject ? text.slice(subject[0].length).trimStart() : text;
  return "mailto:?subject="+encodeURIComponent(subject?.[1].trim() || "Application enquiry")+
    "&body="+encodeURIComponent(body.replace(/\r?\n/g,"\r\n"));
}

export function acceptRewrite(input,output,kind) {
  const clean=output.trim().replace(/^["“]|["”]$/g,"").replace(/^(?:rewritten(?: question)?|question):\s*/i,"").trim();
  if (!clean || /[\r\n]/.test(clean) || clean.length>Math.min(input.length*1.4+30,440) ||
      (kind==="admissions" && !/\?$/.test(clean))) return "";
  const words=text=>text.toLowerCase().match(/[a-z0-9]+/g)??[];
  const stem=word=>word.length>4?word.replace(/(?:ing|ed|s)$/,""):word;
  const neutral=new Set(words("a an the on to in at by or and of i my we our this that whether about as for from with if please could would can may should do does did was were is are be been has have had applicant applicants provide need require confirm clarify submit share send give want know taught completed result score scores test English instruction language").map(stem));
  const source=new Set(words(input).map(stem));
  const out=new Set(words(clean).map(stem));
  const specific=[...source].filter(w=>!neutral.has(w));
  const supported=[...out].every(w=>source.has(w)||neutral.has(w));
  const preserved=specific.filter(w=>out.has(w)).length>=Math.ceil(specific.length*.75);
  return supported&&preserved?clean:"";
}

// One event in Google Calendar's "add event" page (all-day, prefilled); the user confirms it there.
export function googleEventLink(item) {
  const p = index.get(item.id);
  const day = d => d.replaceAll("-","");
  const q = new URLSearchParams({action:"TEMPLATE", text:(p?.school ? p.school+" · " : "")+item.title,
    dates:day(item.date)+"/"+day(shift(item.date,1)), details:[item.type,item.detail,item.source || p?.scheduleSource].filter(Boolean).join("\n")});
  return "https://calendar.google.com/calendar/render?"+q.toString();
}

export function calendarFile(items) {
  const ical = s => s.replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");
  const day = d => d.replaceAll("-","");
  const stamp = new Date().toISOString().replaceAll(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//ApplyPath//Application planner//EN","CALSCALE:GREGORIAN",
    "X-WR-CALNAME:ApplyPath applications","REFRESH-INTERVAL;VALUE=DURATION:PT12H","X-PUBLISHED-TTL:PT12H"];
  for (const item of items) {
    const p = index.get(item.id);
    const uid = item.key.replace(/[^a-z0-9-]/gi,"-");
    lines.push("BEGIN:VEVENT","UID:"+uid+"@applypath","DTSTAMP:"+stamp,"DTSTART;VALUE=DATE:"+day(item.date),
      "DTEND;VALUE=DATE:"+day(shift(item.date,1)),"SUMMARY:"+ical(p.school+" · "+item.title),
      "DESCRIPTION:"+ical([item.type,item.detail,item.source || p.scheduleSource].filter(Boolean).join("\n")),"END:VEVENT");
  }
  return [...lines,"END:VCALENDAR",""].join("\r\n");
}
