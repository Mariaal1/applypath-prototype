import {countries,profileCountries,programmes,tracks,regions} from "./catalogue.mjs?v=p16";
import {index,defaultProfile,safe,dateLabel,rank,filterRank,queryCandidates,availableRounds,deadlineFor,timeline,todayLocal,draft,draftMailto,acceptRewrite,calendarFile} from "./logic.mjs?v=p16";
import {runModel,matchLocally,askSopFollowUp,draftSopLocally} from "./model.mjs?v=p16";
import {feeScenario,feeMoney} from "./fees.mjs?v=p16";
import {readiness,greClass,fieldFit,backgroundLabels,prerequisites,bridges} from "./readiness.mjs?v=p16";
import {getSample,getDictation,mountCoach,savedDraft} from "./coach.mjs?v=p22";
import {renderDocuments,saveDraftToFolder} from "./documents.mjs?v=p16";
import {loadCustomProgrammes,mountLookup} from "./lookup.mjs?v=p16";
import {rankLabel,chance,rankingSources} from "./rankings.mjs?v=p16";
import {renderFunding,autoSearch} from "./funding.mjs?v=p16";
import {renderExamAdvice} from "./exams.mjs?v=p16";
import {mountAccount,renderInbox,inboxCount,account,saveAccount} from "./inbox.mjs?v=p16";
import * as server from "./server.mjs?v=p19";
import {mountServerAccount,mountProgrammeDb} from "./dbui.mjs?v=p19";
import {openPlans,canShortlist,canWrite,markWritten,plan,isPaid,useServerPlan,FREE_PROGRAMMES} from "./plans.mjs?v=p16";
import {tuitionOf,tuitionText,overBudget,checkTuition} from "./tuition.mjs?v=p16";
loadCustomProgrammes();
import {curriculum,sampleLetter,interviewQuestions,notesOnlyEssays,prepareInterviewDraft,composeInterviewDraft,sopFollowUpPrompt,readSopFollowUp,sopDraftPrompts,composeAssistedSop} from "./letter.mjs?v=p16";

const $ = id => document.getElementById(id);
const sections = ["profile","match","catalogue","plan","drafts","docs","inbox"];
const initialMatchCount = 8;
let returnToMatch = false;
const interviewSessions = new Map();
let coachSample = null;
let draftRevision = 0;
const storageKey = "applypath.full.v1";
const read = () => { try { return JSON.parse(localStorage.getItem(storageKey)) ?? {}; } catch { return {}; } };
const saved = read();
const savedProfile = saved.profile ?? {};
const hasLegacyProfile = Object.entries(defaultProfile).some(([key,value])=>
  key!=="countries" && Object.hasOwn(savedProfile,key) && savedProfile[key]!==value) || !!saved.shortlist?.length;
const savedCountries = profileCountries(hasLegacyProfile || Array.isArray(savedProfile.countries)?savedProfile:null);
const state = {
  phase:saved.phase==="apply"?"apply":"choose",
  profile:{...defaultProfile,background:"",...savedProfile,countries:savedCountries},
  profileComplete:saved.profileComplete ?? hasLegacyProfile,
  profileStep:Number.isInteger(saved.profileStep) && saved.profileStep>=0 && saved.profileStep<4?saved.profileStep:0,
  shortlist:Array.isArray(saved.shortlist) ? [...new Set(saved.shortlist.filter(id=>index.has(id)))] : [],
  deadlines:saved.deadlines ?? {},
  completed:Array.isArray(saved.completed)?saved.completed:[],
  active:"profile", aiOrder:[], matchResults:[], matchTags:[], matchState:"", showAllMatches:false, matchVersion:0,
  planProgramme:saved.planProgramme==="all" || index.has(saved.planProgramme) ? saved.planProgramme : null,
  milestones:saved.milestones ?? {}, feeLimits:saved.feeLimits ?? {}, feeEstimates:saved.feeEstimates ?? {},
  feeDeferred:Array.isArray(saved.feeDeferred)?saved.feeDeferred:[],
  draftText:"", draftMode:"", lastDraftType:"sop", lastDraftProgramme:""
};
const profileForm = $("profile-form");
const matchForm = $("match-form");
let editingProfileStep = null;
for (const select of [profileForm.elements.track,$("track")]) {
  for (const [id,label] of Object.entries(tracks)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = label;
    select.append(option);
  }
}
for (const [id,label] of Object.entries(countries)) {
  const option = document.createElement("option");
  option.value = id;
  option.textContent = label;
  $("country").append(option);
  const choice = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type="checkbox";
  checkbox.name="countries";
  checkbox.value=id;
  choice.append(checkbox,label);
  $("profile-countries").append(choice);
}
function renderCountryPicker() {
  const any = state.profile.countryAny==="1";
  const picked = any ? [] : (state.profile.countries || []);
  $("country-any").checked = any;
  for (const box of $("profile-countries").querySelectorAll("input")) box.disabled = any;
  $("country-summary").textContent = any ? "Anywhere — cost and fit first" : picked.length ? picked.length+" selected" : "All destinations";
  $("country-chips").innerHTML = picked.map(id=>'<span class="chip">'+safe(countries[id]||id)+'<button type="button" data-unpick="'+id+'" aria-label="Remove '+safe(countries[id]||id)+'">×</button></span>').join("");
  for (const box of $("profile-countries").querySelectorAll("input")) box.checked = picked.includes(box.value);
}
function toggleCountryPanel(open) {
  $("country-panel").hidden=!open; $("country-toggle").setAttribute("aria-expanded",String(open));
  if (open) { $("country-search").value=""; filterCountries(""); $("country-search").focus(); }
}
function filterCountries(q) {
  q=q.trim().toLowerCase();
  for (const label of $("profile-countries").children) label.hidden = q && !label.textContent.toLowerCase().includes(q);
}
for (const [k,r] of Object.entries(regions)) {
  const b=document.createElement("button"); b.type="button"; b.className="chip-btn"; b.dataset.region=k; b.textContent="+ "+r.label; $("country-regions").append(b);
}
$("country-regions").addEventListener("click",e=>{ const b=e.target.closest("[data-region]"); if (!b) return;
  $("country-any").checked=false;
  for (const box of $("profile-countries").querySelectorAll("input")) { box.disabled=false; if (regions[b.dataset.region].codes.includes(box.value)) box.checked=true; }
  profileForm.dispatchEvent(new Event("input")); });
$("country-toggle").addEventListener("click",()=>toggleCountryPanel($("country-panel").hidden));
$("country-done").addEventListener("click",()=>{ toggleCountryPanel(false); $("country-toggle").focus(); });
$("country-clear").addEventListener("click",()=>{ for (const b of $("profile-countries").querySelectorAll("input")) b.checked=false; profileForm.dispatchEvent(new Event("input")); });
$("country-search").addEventListener("input",e=>filterCountries(e.target.value));
$("country-panel").addEventListener("keydown",e=>{ if (e.key==="Escape") { toggleCountryPanel(false); $("country-toggle").focus(); } });
document.addEventListener("click",e=>{ if (!$("country-panel").hidden && !e.target.closest("#country-multi")) toggleCountryPanel(false); });
$("country-chips").addEventListener("click",e=>{ const b=e.target.closest("[data-unpick]"); if (!b) return;
  const box=$("profile-countries").querySelector('input[value="'+b.dataset.unpick+'"]'); if (box) box.checked=false; profileForm.dispatchEvent(new Event("input")); });
{ const pr=state.profile;
  if (pr.test==="none") pr.test="maybe"; if (pr.test==="unsure") pr.test="valid";
  const m=String(pr.gpa||"").match(/^\s*([\d.,]+)\s*\/\s*(\d+)/); if (m) { pr.gpa=m[1]; pr.gpaScale=["4","5","10","100"].includes(m[2])?m[2]:pr.gpaScale; } }
if (!Object.hasOwn(tracks,state.profile.track)) state.profile.track=defaultProfile.track;
let busy = false;

function persist() {
  try {
    localStorage.setItem(storageKey,JSON.stringify({
      profile:state.profile,shortlist:state.shortlist,deadlines:state.deadlines,completed:state.completed,stage:state.active,
      profileComplete:state.profileComplete,profileStep:state.profileStep,phase:state.phase,
      planProgramme:state.planProgramme,milestones:state.milestones,feeLimits:state.feeLimits,
      feeEstimates:state.feeEstimates,feeDeferred:state.feeDeferred
    }));
  } catch {}
}

function syncProfile() {
  for (const input of profileForm.elements) {
    if (input.name==="countries") input.checked=state.profile.countries.includes(input.value);
    else if (input.name==="countryAny") input.checked=state.profile.countryAny==="1";
    else if (input.name && Object.hasOwn(state.profile,input.name)) input.value=state.profile[input.name];
  }
}

function profileValues() {
  const form = new FormData(profileForm);
  const any = form.get("countryAny")==="1";
  const picked = any ? [] : form.getAll("countries");
  return {...state.profile,...Object.fromEntries(form),countryAny:any?"1":"",countries:picked,
    country:picked.length===1 && ["UK","US"].includes(picked[0])?picked[0]:"both"};
}

function profileGroups(profile, editingControls = false) {
  const subjects = profile.interest.trim() || tracks[profile.track] || "Exploring subjects";
  const destinations = profile.countries.map(id=>countries[id]).join(", ") || "All destinations";
  const option = name=>[...profileForm.elements[name].options].find(item=>item.value===profile[name])?.textContent ?? "";
  const sections = [
    {title:"Study plans", edit:"Edit study plans", fields:[["Study interest",subjects],["Destinations",destinations],["Entry year",profile.year]]},
    {title:"Academic background and tests", edit:"Edit background and tests", fields:[
      ["Academic background",option("background")||"Not specified"],
      ["GRE / GMAT",option("test")+(profile.greScore?" · "+profile.greScore:"")],
      ["IELTS or equivalent",option("english")+(profile.ieltsScore?" · "+profile.ieltsScore:"")]
    ]},
    {title:"Level and budget", edit:"Edit level and budget", fields:[
      ["Grades",(option("grades")||"Not specified").replace(/ \(.*$/,"")+(profile.gpa?" · GPA "+profile.gpa:"")],
      ["Experience",option("workYears")],
      ["Level",profile.rankMax==="any"?"Any level":"Top "+profile.rankMax+" · "+option("rankSource").replace(/ \(.*$/,"")],
      ["Tuition budget",option("budget")+(profile.funding?" · "+option("funding"):"")]
    ]}
  ];
  if (editingControls) sections.push({title:"Career goal",edit:"Edit career goal",fields:profile.goal.trim()?[["Career goal",profile.goal]]:[]});
  return sections.map(({title,edit,fields},step)=>
    '<section class="profile-group"><div class="profile-group-heading"><h2>'+safe(title)+'</h2>'+
    (editingControls?'<button class="text-link" type="button" data-edit-profile="'+step+'">'+safe(edit)+'</button>':'')+
    '</div>'+(fields.length?'<dl>'+fields.map(([name,value])=>'<div><dt>'+safe(name)+'</dt><dd>'+safe(value)+'</dd></div>').join("")+'</dl>':
      '<p class="hint">A goal helps tailor your applications and drafts.</p>')+'</section>').join("");
}

function examSource() {
  const short = state.shortlist.map(id=>index.get(id)).filter(Boolean);
  if (short.length) return [short,"your shortlist"];
  const top = state.matchResults.slice(0,8).map(r=>r.p);
  return [top, top.length ? "your top matches" : ""];
}
function renderSwitchNote() {
  const pr=state.profile, note=$("switch-note");
  const fit=fieldFit(pr.track,pr.background);
  note.hidden = !["switch","hard"].includes(fit);
  const from=(backgroundLabels[pr.background]||"your degree")+" → "+(tracks[pr.track]||"new subject");
  if (fit==="switch") note.textContent="You’re changing field: "+from+". ApplyPath keeps programmes that accept other backgrounds and shows the courses to prove: "+prerequisites[pr.track]+".";
  if (fit==="hard") note.textContent="You’re changing field: "+from+". Most "+(tracks[pr.track]||"")+" master’s require a bachelor’s in the field ("+prerequisites[pr.track]+
    "), so standard programmes are marked “Eligibility risk”. Look for conversion master’s"+(bridges(pr.track,pr.background)?" or bridge programmes such as "+bridges(pr.track,pr.background):"")+
    " — the AI search on the Matches page asks for them — or take accredited courses first.";
}
const blockOpen = new Set();
function optText(name) { return [...profileForm.elements[name].options].find(o=>o.value===state.profile[name])?.textContent ?? ""; }
function blockSummary(i) {
  const p=state.profile, short=s=>String(s||"").replace(/ \(.*$/,"");
  if (i===0) return [p.interest?.trim()||tracks[p.track]||"Still exploring", p.countryAny?"Anywhere":(p.countries||[]).length?(regions.europe.codes.every(c=>p.countries.includes(c))?"Europe"+(p.countries.length>regions.europe.codes.length?" +"+(p.countries.length-regions.europe.codes.length):""):p.countries.length>4?p.countries.length+" countries":p.countries.map(c=>countries[c]).join(", ")):"All destinations", p.year].join(" · ");
  if (i===1) return [p.degreeTitle||short(optText("background"))||"Field not set", p.gpa?"GPA "+p.gpa+"/"+p.gpaScale:(p.grades?short(optText("grades")):"no GPA yet"), short(optText("workYears"))].join(" · ");
  if (i===2) return ["GRE/GMAT: "+optText("test")+(p.greScore?" ("+p.greScore+")":""), "English: "+optText("english")+(p.ieltsScore?" ("+p.ieltsScore+")":"")].join(" · ");
  if (i===3) return [p.rankMax==="any"?"Any level":"Top "+p.rankMax, short(optText("budget")), short(optText("funding")), optText("residence")].join(" · ");
  return p.goal?.trim() ? p.goal.trim().slice(0,90)+(p.goal.length>90?"…":"") : "Not written yet";
}
function renderBlocks() {
  [...profileForm.querySelectorAll(".profile-block")].forEach((sec,i)=>{
    const h=sec.querySelector("h2");
    if (!h.querySelector(".block-toggle")) {
      const b=document.createElement("button"); b.type="button"; b.className="block-toggle"; b.dataset.block=i;
      while (h.firstChild) b.append(h.firstChild);
      h.append(b);
      const s=document.createElement("p"); s.className="block-summary"; h.after(s);
    }
    const open = !state.profileComplete || blockOpen.has(i);
    sec.classList.toggle("collapsed",!open);
    h.querySelector(".block-toggle").setAttribute("aria-expanded",String(open));
    sec.querySelector(".block-summary").textContent = blockSummary(i);
  });
  $("profile-expand").hidden=!state.profileComplete;
  $("example").hidden=state.profileComplete;
  const all=[...profileForm.querySelectorAll(".profile-block")].every(s=>!s.classList.contains("collapsed"));
  $("profile-expand").textContent=all?"Collapse all":"Expand all";
}
profileForm.addEventListener("click",e=>{
  const b=e.target.closest(".block-toggle"); if (!b) return;
  const i=Number(b.dataset.block); blockOpen.has(i)?blockOpen.delete(i):blockOpen.add(i); renderBlocks();
});
$("profile-expand").addEventListener("click",()=>{
  const n=profileForm.querySelectorAll(".profile-block").length;
  if (blockOpen.size===n) blockOpen.clear(); else for (let i=0;i<n;i++) blockOpen.add(i);
  renderBlocks();
});
function renderProfile(focus = false) {
  renderBlocks();
  renderCountryPicker(); renderSwitchNote();
  const [list,src]=examSource(); renderExamAdvice($("exam-advice"),list,state.profile,src);
  if (focus) $("pb-study").focus();
}

function profileRequest(profile) {
  return [profile.interest.trim() || tracks[profile.track] || "Graduate programmes","Entry in "+profile.year].join(". ");
}

function saveProfile(nextProfile) {
  const changed=JSON.stringify(nextProfile)!==JSON.stringify(state.profile);
  state.profile=nextProfile;
  if (!changed) return;
  state.phase="choose";
  syncPhase();
  state.aiOrder=[];
  $("rank-status").textContent="Ordered using your questionnaire answers.";
  matchForm.elements.query.value=profileRequest(nextProfile);
  state.matchVersion++;
  state.matchState="";state.matchResults=[];state.matchTags=[];state.showAllMatches=false;
  $("match-status").textContent="";
}

function toggleMatchRequest() { matchForm.hidden=true; }

function syncInboxCount() { const n=inboxCount(state.shortlist); $("inbox-count").textContent=n?n+" new":""; }
function syncPhase() {
  syncInboxCount(); syncPlanUI();
  const apply = state.phase==="apply" && state.shortlist.length>0;
  document.querySelector(".stages .collapse-step").hidden = apply || !state.shortlist.length;
  document.querySelectorAll(".stages .choose-step").forEach(li=>{li.hidden=apply;});
  document.querySelector(".stages .shortlist-step").hidden=!apply;
  $("nav-shortlist-count").textContent=state.shortlist.length;
}
function show(stage, focus = true) {
  if (!sections.includes(stage)) return;
  if (["plan","drafts","docs","inbox"].includes(stage) && state.shortlist.length) state.phase="apply";
  if (["match","catalogue"].includes(stage)) state.phase="choose";
  state.active = stage;
  syncPhase();
  if (focus && location.hash !== "#"+stage) history.replaceState(null,"","#"+stage);
  for (const id of sections) {
    $(id).hidden = id!==stage;
    const tab = document.querySelector(".stages [data-stage='"+id+"']");
    if (id===stage) tab.setAttribute("aria-current","step"); else tab.removeAttribute("aria-current");
  }
  if (stage==="profile") {
    editingProfileStep=null;
    syncProfile();
    renderProfile();
  }
  if (stage==="catalogue") renderCatalogue();
  if (stage==="match") {
    renderMatch();
    renderFundingPanel();
    $("db-matches").refresh?.();
    if (!state.matchState) {
      if (!matchForm.elements.query.value.trim()) matchForm.elements.query.value=profileRequest(state.profile);
      if (!busy) matchForm.requestSubmit();
    }
  }
  if (stage==="plan") { renderPlan(); renderExamAdvice($("plan-exam-advice"),state.shortlist.map(id=>index.get(id)).filter(Boolean),state.profile,"your shortlist"); }
  if (stage==="drafts") renderDrafts();
  if (stage==="inbox") renderInbox($("inbox-body"),{programmes:state.shortlist.map(id=>index.get(id)).filter(Boolean),sample:coachSample,profile:state.profile,
    onAccount:()=>setTimeout(()=>toggleAccount(true),0)});
  if (stage==="docs") renderDocuments($("docs-body"),{programmes:state.shortlist.map(id=>index.get(id)).filter(Boolean),profile:state.profile,
    saveFile,onOpenDrafts:id=>{state.lastDraftProgramme=id;show("drafts");}});
  if (focus) {
    $(stage+"-title").focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  persist();
}

function filters() {
  return {query:$("search").value, country:$("country").value,track:$("track").value,shortlist:$("selected-only").checked};
}

function order() {
  const ranked = rank(state.profile);
  if (!state.aiOrder.length) return ranked;
  const priority = new Map(state.aiOrder.map((id,i)=>[id,i]));
  return ranked.sort((a,b)=>(priority.get(a.p.id)??100)-(priority.get(b.p.id)??100));
}

function overview(p, reason) {
  const selected = state.shortlist.includes(p.id);
  const academic = safe(p.academics ?? "Confirm academic and country-equivalency requirements.");
  const gre = safe(p.gre ?? "Score policy has not been verified for this intake.");
  const english = safe(p.english ?? "Check individual English requirements and waiver rules.");
  const documents = safe(p.documents ?? "A full document checklist has not been verified.");
  const next = deadlineFor(p,state.profile,state.deadlines[p.id],todayLocal());
  const rd = readiness(p,state.profile,true);
  const ch = chance(p,state.profile,{greClass:greClass(p),ieltsGap:rd.gaps.some(g=>/^IELTS/.test(g.t)),field:fieldFit(p.track,state.profile.background)});
  const t = tuitionOf(p.id), over = overBudget(p.id,state.profile);
  const level = '<div class="level"><span class="badge">'+safe(rankLabel(p))+'</span>'+
    (ch?'<span class="chance chance-'+ch.k+'" title="Rough estimate, not official data">'+safe(ch.label)+'</span>':'<span class="chance chance-none">Add your GPA to see chances</span>')+'</div>';
  const chanceNote = ch?'<p class="chance-note">Chance is a rough range from typical admit rates at this level and your GPA, tests, background and experience — not official data.'+(ch.lifts.length?' Would raise it: '+safe(ch.lifts.join(", "))+'.':'')+'</p>':'';
  const fee = '<p class="fee-line"><strong>Tuition:</strong> '+(t?safe(tuitionText(p.id))+(over?' <strong class="over">Over your budget</strong>':over===false?' <span class="fits">Within budget</span>':'')+
      (t.source?' · <a href="'+safe(t.source)+'" target="_blank" rel="noopener noreferrer">source</a>':''):
      'not checked yet'+(coachSample?' <button type="button" class="text-link" data-tuition="'+p.id+'">Check with AI</button>':''))+'</p>';
  const date = next?safe(dateLabel(next.date)+(next.official?" · published round":" · your target")):"Confirm a round for your intake";
  return '<article class="card" data-selected="'+selected+'"><div class="meta">'+safe(countries[p.country]+" · "+p.city+" · "+p.cycle)+'</div><h2>'+safe(p.degree)+'</h2><p class="school">'+safe(p.school)+'</p>'+level+'<p class="match">'+safe(reason)+'</p>'+readyBox(p,!!next)+fee+
    '<p class="fee-line"><strong>Apply by:</strong> '+date+'</p>'+
    '<details class="card-more"><summary>Requirements and how the chance is estimated</summary>'+chanceNote+'<dl>'+
    '<dt>Academic entry</dt><dd>'+academic+'</dd><dt>GRE / GMAT</dt><dd>'+gre+'</dd><dt>English</dt><dd>'+english+'</dd><dt>Documents</dt><dd>'+documents+'</dd></dl></details>'+
    '<div class="card-foot"><a href="'+p.source+'" target="_blank" rel="noopener noreferrer">Official admissions source</a><div class="actions"><button type="button" class="'+(selected?"secondary":"primary")+'" data-toggle="'+p.id+'" aria-pressed="'+selected+'">'+(selected?"Remove from shortlist":"Add to shortlist")+'</button></div></div></article>';
}

function readyBox(p, hasDate) {
  const r = readiness(p,state.profile,hasDate);
  return '<div class="ready ready-'+r.band.k+'"><div class="ready-head"><strong>'+safe(r.band.label)+'</strong><span>your answers vs published rules</span></div>'+
    (r.gaps.length?'<p class="ready-sub">What you still need</p><ul>'+r.gaps.map(g=>'<li>'+safe(g.t)+'</li>').join("")+'</ul>':'')+
    (r.ok.length?'<p class="ready-ok">✓ '+r.ok.map(safe).join(" · ")+'</p>':'')+'</div>';
}

function renderCatalogue() {
  const result = filterRank(order(),filters(),state.shortlist);
  $("result-count").textContent = result.length+" of "+programmes.length+" programmes";
  $("count-nav").textContent = programmes.length;
  $("selection-count").textContent = state.shortlist.length+" shortlisted";
  $("to-plan").disabled = state.shortlist.length===0;
  $("cards").innerHTML = result.length ? result.map(({p,reason})=>overview(p,reason)).join("") :
    '<div class="empty"><h2>No programmes match these filters</h2><p>Try a different term or show all programmes.</p><button type="button" class="secondary" data-clear-filters>Clear filters</button></div>';
}

function renderFundingPanel() {
  renderFunding($("funding"),{profile:state.profile,sample:coachSample,year:state.profile.year||"2027",onAdded:p=>{
    if (!state.shortlist.includes(p.id) && !canShortlist(state.shortlist.length)) { showPlans("Saved to the catalogue. The Free plan covers "+FREE_PROGRAMMES+" programmes on your shortlist — upgrade to add more."); renderMatch(); return; }
    if (!state.shortlist.includes(p.id)) state.shortlist=[...state.shortlist,p.id];
    server.shareProgramme(p);
    $("count-nav").textContent=programmes.length; persist(); renderMatch(); syncPhase(); }});
  autoSearch($("funding"));
}
function renderMatch() {
  const all = state.matchResults;
  const overList = all.filter(({p})=>overBudget(p.id,state.profile)===true);
  const risky = ({p})=>fieldFit(p.track,state.profile.background)==="hard" ? 1 : 0;
  const pool = (state.showOverBudget ? all : all.filter(({p})=>overBudget(p.id,state.profile)!==true)).slice().sort((x,y)=>risky(x)-risky(y));
  const total = pool.length;
  const visible = state.showAllMatches ? pool : pool.slice(0,initialMatchCount);
  const pr = state.profile;
  const unchecked = pool.filter(({p})=>!tuitionOf(p.id)).length;
  $("match-extra").innerHTML =
    (!pr.grades && !pr.gpa && pr.rankMax==="any" && pr.budget==="any" ? '<p class="hint">Add your grades, the level you’re aiming for and a budget to sharpen the list. <button type="button" class="text-link" data-edit-level>Set level and budget</button></p>' :
      '<p class="hint">Level: '+safe(pr.rankMax==="any"?"any":"top "+pr.rankMax+" in "+(pr.rankSource==="ft"?rankingSources.ft.short:pr.rankSource==="either"?"QS 2027 or FT MiF 2026":rankingSources.qs.short))+
      (pr.budget==="free"?' · free or fully funded only':pr.budget!=="any"?' · budget up to €'+Number(pr.budget).toLocaleString("en-GB")+' a year':'')+' <button type="button" class="text-link" data-edit-level>Change</button></p>')+
    (pr.budget==="free" ? '<p class="hint"><strong>Free only:</strong> most programmes below charge tuition unless you win a scholarship. Use “Search with AI” above for tuition-free and fully funded programmes, and check fees here to hide paid ones.</p>' : '')+
    (pr.budget!=="any" && unchecked && coachSample ? '<p class="hint">'+unchecked+' programme'+(unchecked>1?'s':'')+' without a checked fee. <button type="button" class="secondary" id="check-all-tuition">Check tuition for these with AI</button></p>':'')+
    (overList.length?'<p class="hint">'+overList.length+' over your budget '+(state.showOverBudget?'shown':'hidden')+'. <button type="button" class="text-link" id="toggle-over">'+(state.showOverBudget?'Hide them':'Show them')+'</button></p>':'')+
    (state.matchState && total<6?'<p class="hint">Only '+total+' in the catalogue for these choices. Widen the level or countries, or <button type="button" class="text-link" id="go-lookup">search 10,000+ universities</button>.</p>':'');
  $("match-info").hidden = state.matchState === "";
  const tags = state.matchTags.map(t=>t.split(", ").length>4?(regions.europe.codes.every(c=>(state.profile.countries||[]).includes(c))?"Europe":t.split(", ").length+" countries"):t);
  $("match-count").textContent = total ? visible.length+" of "+total+" matches"+(tags.length?" · "+tags.join(" · "):"") :
    state.matchState ? "0 matches" : "";
  const toggle = $("expand-matches");
  toggle.hidden = total<=initialMatchCount;
  toggle.textContent = state.showAllMatches ? "Show top "+initialMatchCount : "Show all "+total+" matches";
  toggle.setAttribute("aria-expanded",String(state.showAllMatches));
  const cards = $("match-cards");
  cards.innerHTML=visible.length?visible.map(({p,reason})=>overview(p,reason)).join(""):
    state.matchState==="destination-gap"?'<div class="empty"><h2>This destination isn’t in the catalogue yet</h2><p>Choose another destination or browse the catalogue for available countries.</p></div>':
    state.matchState==="coverage-gap"?'<div class="empty"><h2>No programmes found for this subject</h2><p>Try another subject or browse the catalogue to see what it covers.</p></div>':
    state.matchState?'<div class="empty"><h2>No programmes match these constraints</h2><p>Try removing a country, test or intake restriction.</p></div>':"";
  $("match-dock").hidden = !visible.length;
  $("match-selection").textContent = state.shortlist.length+" shortlisted";
  $("match-to-plan").disabled = state.shortlist.length===0;
}

async function doMatch(event) {
  event.preventDefault();
  const query = new FormData(event.target).get("query")?.trim();
  if (!query || query.length<2) return;
  const status = $("match-status");
  if (busy) { status.textContent="Another AI request is still running.";return; }
  const matchVersion = ++state.matchVersion;
  const {request,providers,subjectAvailable}=queryCandidates(query,state.profile);
  state.matchState=request.unavailableDestination?"destination-gap":subjectAvailable?"has-results":"coverage-gap";
  state.matchResults=providers;state.showAllMatches=false;
  state.matchTags=request.tags;renderMatch();
  status.textContent="";
  if (!providers.length) return;
  status.textContent="";
}

function timing(p, current, now) {
  const r = readiness(p,state.profile,!!current);
  const box = readyBox(p,!!current);
  if (!current) return box+'<p class="fit fit-warn">No date yet — pick a published round or set your own target to check the timing.</p>';
  const days = Math.round((new Date(current.date+"T12:00:00Z")-new Date(now+"T12:00:00Z"))/864e5);
  const need = r.weeks*7;
  const verdict = need===0 ? ["ok","Nothing blocks this date · "+days+" days left"] :
    days>=need+7 ? ["ok","Fits: about "+r.weeks+" week"+(r.weeks===1?"":"s")+" of work, "+days+" days left"] :
    days>=need ? ["warn","Tight: about "+r.weeks+" week"+(r.weeks===1?"":"s")+" of work, only "+days+" days left"] :
    ["bad","Too tight: about "+r.weeks+" weeks of work but "+days+" days left — consider a later round or a later intake"];
  return box+'<p class="fit fit-'+verdict[0]+'">'+safe(verdict[1])+'</p>';
}

function planCard(p, now) {
  const rounds = availableRounds(p,state.profile.year,now);
  const current = deadlineFor(p,state.profile,state.deadlines[p.id],now);
  const selected = current?.official ? current.date : "";
  const rules = [[p.gre,"GRE / GMAT"],[p.english,"English proficiency"]].map(([rule,label])=>
    '<div><dt>'+label+'</dt><dd>'+safe(rule || "Check the programme’s official requirements.")+'</dd></div>').join("");
  const milestone = state.milestones[p.id];
  return '<article class="surface programme-plan"><p class="hint">'+safe(p.school+" · "+p.cycle)+'</p><h2>'+safe(p.degree)+'</h2>'+
    timing(p,current,now)+'<dl class="plan-rules">'+rules+'</dl><a href="'+safe(p.source)+'" target="_blank" rel="noopener noreferrer">Official application requirements</a>'+
    '<div class="row plan-dates">'+
    '<label>Published round<select data-round="'+p.id+'"><option value="">Confirm the date / use a personal target</option>'+
    rounds.map(([iso,label])=>'<option value="'+iso+'"'+(selected===iso?" selected":"")+'>'+safe(dateLabel(iso)+" · "+label)+'</option>').join("")+
    '</select></label><label class="target">Personal target date<input type="date" min="'+now+'" data-custom="'+p.id+'" value="'+safe(current&&!current.official?current.date:"")+'"></label>'+
    '</div><a href="'+safe(p.scheduleSource)+'" target="_blank" rel="noopener noreferrer">Official schedule source</a>'+
    '<details class="plan-milestone"'+(milestone?' open':'')+'><summary>Personal milestone</summary>'+
    '<form data-milestone="'+p.id+'"><div class="row plan-dates">'+
    '<label>Milestone<input name="title" required maxlength="90" placeholder="e.g. Submit my research article" value="'+safe(milestone?.title)+'"></label>'+
    '<label>Target date<input name="date" type="date" required min="'+now+'" value="'+safe(milestone?.date)+'"></label></div>'+
    '<div class="actions"><button class="secondary" type="submit">Save milestone</button>'+
    (milestone?'<button class="text-link" type="button" data-remove-milestone="'+p.id+'">Remove milestone</button>':'')+
    '</div></form></details></article>';
}

const feeStatus = {deferred:"On hold",unknown:"Fee to confirm",planned:"Planned",over:"Over budget",in:"Fits budget"};
function budgetScenario() {
  return feeScenario(state.shortlist.map(id=>index.get(id)),{
    limits:state.feeLimits,estimates:state.feeEstimates,deferred:state.feeDeferred
  });
}

function budgetValue(row) {
  return row.amount===null?"Amount unverified":feeMoney(row.amount,row.currency)+(row.estimate?" · your estimate":" · published fee");
}

function budgetSummary(currency,total) {
  const planned = feeMoney(total.planned,currency);
  const within = total.budget===null ? planned+" planned" :
    feeMoney(total.fits,currency)+" fits of "+feeMoney(total.budget,currency)+" budget · "+planned+" planned";
  return within+(total.unknown?" · "+total.unknown+" to confirm":"");
}

function renderBudget(open) {
  const {rows,totals} = budgetScenario();
  const currencies = [...new Set(rows.map(row=>row.currency))];
  return '<details id="fee-budget" class="surface plan-budget"'+(open?' open':'')+'>'+
    '<summary>Application fee budget <span class="hint">· '+state.shortlist.length+' shortlisted</span></summary>'+
    '<p class="hint">Prioritise your shortlist within each currency. This estimate counts one application fee per programme. Tuition, test fees, waivers and shared application fees are separate.</p>'+
    '<div class="budget-limits">'+currencies.map(currency=>
      '<label>'+currency+' budget<input type="number" inputmode="decimal" step="0.01" min="0" data-fee-limit="'+currency+'" value="'+safe(state.feeLimits[currency])+'" placeholder="No limit"></label>'+
      '<p class="hint budget-total" data-fee-total="'+currency+'" aria-live="polite">'+safe(budgetSummary(currency,totals[currency]))+'</p>').join("")+
    '</div><ul class="budget-programmes">'+rows.map(row=>{
      const {programme:p,currency,status,source} = row;
      return '<li><div class="budget-programme"><strong>'+safe(p.school)+'</strong><span class="hint">'+safe(p.degree)+'</span>'+
        '<span class="budget-amount" data-fee-value="'+p.id+'">'+safe(budgetValue(row))+'</span>'+
        '<a href="'+safe(source||p.source)+'" target="_blank" rel="noopener noreferrer">'+(source?"Official fee source":"Check with the university")+'</a>'+
        '</div><div class="budget-controls"><span class="fee-status" data-fee-status="'+p.id+'" data-status="'+status+'">'+feeStatus[status]+'</span>'+
        '<label class="check"><input type="checkbox" data-fee-include="'+p.id+'"'+(status!=="deferred"?' checked':'')+'> Include in fee plan</label>'+
        '<label class="fee-estimate">Your estimate ('+currency+')<input type="number" inputmode="decimal" step="0.01" min="0" data-fee-estimate="'+p.id+'" value="'+safe(state.feeEstimates[p.id])+'"></label>'+
        '</div></li>';
    }).join("")+'</ul><p class="hint">Programmes are counted in shortlist order. Unconfirmed fees are kept outside the total until you add an estimate.</p></details>';
}

function syncBudget() {
  const {rows,totals} = budgetScenario();
  const budget = $("fee-budget");
  for (const [currency,total] of Object.entries(totals)) {
    const output = budget.querySelector('[data-fee-total="'+currency+'"]');
    if (output) output.textContent=budgetSummary(currency,total);
  }
  for (const row of rows) {
    const badge = budget.querySelector('[data-fee-status="'+row.programme.id+'"]');
    badge.textContent=feeStatus[row.status];
    badge.dataset.status=row.status;
    budget.querySelector('[data-fee-value="'+row.programme.id+'"]').textContent=budgetValue(row);
  }
}

function plannedTimeline(ids) {
  return timeline(ids,state.profile,state.deadlines,todayLocal(),state.milestones);
}

function renderPlan() {
  const body = $("plan-body");
  const previousBudget = $("fee-budget")?.open ?? false;
  if (!state.shortlist.length) {
    body.innerHTML = '<div class="empty"><h2>Your shortlist is empty</h2><p>Choose the programmes you want to plan for.</p><button class="primary" type="button" data-stage="catalogue">Open catalogue</button></div>';
    return;
  }
  const now = todayLocal();
  if (state.planProgramme!=="all" && !state.shortlist.includes(state.planProgramme)) state.planProgramme=state.shortlist.at(-1);
  const ids = state.planProgramme==="all"?state.shortlist:[state.planProgramme];
  const items = plannedTimeline(ids);
  const programmeOptions = state.shortlist.map(id=>{
    const p = index.get(id);
    return '<option value="'+safe(id)+'"'+(state.planProgramme===id?' selected':'')+'>'+safe(p.school+" · "+p.degree)+'</option>';
  }).join("");
  const missing = ids.filter(id=>!deadlineFor(index.get(id),state.profile,state.deadlines[id],now)).length;
  const urgent = items.find(item=>item.type==="Official deadline" && item.date < (()=>{const d = new Date(now+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+14);return d.toISOString().slice(0,10);})());
  const note = missing ? '<p class="note">'+missing+' programme'+(missing===1?" needs":"s need")+' a date for this intake. The timeline starts with a verification task.</p>' : "";
  body.innerHTML = '<div class="surface plan-scope"><div><h2>Shortlist · '+state.shortlist.length+' programme'+(state.shortlist.length===1?'':'s')+'</h2>'+
    '<label>View plan for<select id="plan-programme">'+programmeOptions+
    (state.shortlist.length>1 || state.planProgramme==="all"?'<option value="all"'+(state.planProgramme==="all"?' selected':'')+'>All shortlisted programmes</option>':'')+
    '</select></label></div><div class="actions"><button type="button" class="secondary" id="open-fee-budget">View fee budget</button>'+
    '<button type="button" class="text-link" id="manage-shortlist">Manage shortlist</button></div></div>'+
    '<div class="plan-options">'+ids.map(id=>planCard(index.get(id),now)).join("")+'</div>'+
    (urgent?'<p class="note">A published deadline is less than two weeks away. Check whether your documents and test reports will arrive in time before committing to this round.</p>':"")+
    note+'<div class="surface"><h2>Your dated checklist</h2><p class="hint">Suggested dates count back from your selected application date. Official dates and your targets have their own labels.</p>'+
    '<ul class="timeline" id="plan-timeline">'+items.map(item=>{
      const checked = state.completed.includes(item.key);
      const actionable = item.type==="Suggested" || item.type==="Your milestone";
      return '<li data-programme="'+safe(item.id)+'"'+(checked?' class="checked"':'')+'><time datetime="'+item.date+'">'+safe(dateLabel(item.date))+'</time><div>'+
        '<span class="task-area">'+safe(item.area || index.get(item.id).school)+(ids.length>1 && item.area?' · '+safe(index.get(item.id).school):'')+'</span>'+
        (actionable?'<label class="check"><input type="checkbox" data-task="'+safe(item.key)+'"'+(checked?' checked':'')+'><span class="task-name">'+safe(item.title)+'</span></label>':'<strong class="task-name">'+safe(item.title)+'</strong>')+
        (item.detail?'<span class="description">'+safe(item.detail)+'</span>':'')+
        (item.source?'<a class="task-source" href="'+safe(item.source)+'" target="_blank" rel="noopener noreferrer">Official source</a>':'')+
        '</div><span class="type">'+safe(item.type)+'</span></li>';
    }).join("")+'</ul><div class="actions">'+
    '<button class="secondary" type="button" id="export-cal">Export shortlist (.ics)</button>'+
    '<button class="primary" type="button" id="plan-drafts">Write my statement →</button></div>'+
    '<p id="ai-plan-status" role="status" class="hint"></p><ol id="ai-plan-output" class="plan-priority" hidden></ol></div>'+renderBudget(previousBudget);
}

function renderDrafts() {
  const body = $("draft-body");
  if (!state.shortlist.length) {
    body.innerHTML = '<div class="empty"><h2>Add a programme first</h2><p>A shortlist lets you draft materials for a specific application.</p><button class="primary" type="button" data-stage="catalogue">Open catalogue</button></div>';
    return;
  }
  if (!state.shortlist.includes(state.lastDraftProgramme)) {
    state.lastDraftProgramme=state.shortlist[0];
    state.draftText="";
    state.draftMode="";
  }
  body.innerHTML = '<form id="draft-form" class="surface"><div class="row"><label>Programme<select name="program">'+state.shortlist.map(id=>
    '<option value="'+id+'"'+(id===state.lastDraftProgramme?" selected":"")+'>'+safe(index.get(id).school+" · "+index.get(id).degree)+'</option>').join("")+
    '</select></label><label>Document type<select name="kind"><option value="sop">Statement of purpose</option><option value="motivation">Motivation letter</option><option value="reference">Recommendation request email</option></select></label></div>'+
    '<section id="letter-fields" aria-labelledby="interview-title"><div class="interview-heading"><h2 id="interview-title">Your writing interview</h2>'+
    '<button class="text-link" type="button" id="sample-letter">Try a fictional example</button></div>'+
    '<p id="essay-policy" class="hint" hidden></p><div id="coach-body" hidden></div><div id="interview-body"></div></section>'+
    '<fieldset id="email-fields" class="draft-fields" hidden disabled><label>Your facts or the question you want to ask<textarea name="notes" maxlength="650" rows="4" required placeholder="For example, ask whether your English result can be accepted."></textarea></label></fieldset>'+
    '<div class="actions" id="draft-submit"><button class="primary" id="draft-ai" type="submit" value="ai">Generate draft</button><button class="secondary" id="draft-template" type="submit" value="template">Build a draft without AI</button></div>'+
    '<p class="hint" id="draft-download"></p><p id="draft-status" class="hint" role="status"></p>'+
    '<div id="draft-output" class="draft-output"'+(state.draftText?"":" hidden")+'><label><span id="draft-mode">'+safe(state.draftMode)+'</span><textarea id="draft-text" rows="14">'+safe(state.draftText)+'</textarea></label>'+
    '<p id="letter-focus" class="hint"></p><div class="actions"><button type="button" class="secondary" id="copy-draft">Copy draft</button><a class="secondary email-draft-link" id="open-draft-email" hidden>Open in email app</a><button type="button" class="secondary" id="download-draft">Download text</button><button type="button" class="primary" id="save-draft-folder">Save to this programme’s folder</button></div></div></form>';
  $("draft-form").elements.kind.value=state.lastDraftType;
  syncDraftForm();
}

function isEssay(kind) {
  return kind==="sop" || kind==="motivation";
}

function draftInterview(programmeId) {
  if (!interviewSessions.has(programmeId)) {
    interviewSessions.set(programmeId,{answers:{},pending:{},followUps:{},step:0,review:false,editReturn:null});
  }
  return interviewSessions.get(programmeId);
}

function interviewLabel(question, programme) {
  return question.key==="fit"?"Why did you choose "+programme.degree+" at "+programme.school+"?":question.label;
}

function renderInterview(programme, session) {
  const root=$("interview-body");
  const question=interviewQuestions[session.step];
  const total=interviewQuestions.length;
  if (session.review) {
    root.innerHTML='<h3 id="interview-review" tabindex="-1">Review your answers</h3><div class="interview-review">'+interviewQuestions.map((item,i)=>
      '<div class="interview-answer"><div><h4>'+safe(interviewLabel(item,programme))+'</h4><p>'+safe(session.answers[item.key])+'</p></div>'+
      '<button class="text-link" type="button" data-interview-edit="'+i+'" aria-label="Edit answer '+(i+1)+'">Edit</button></div>').join("")+'</div>';
    return;
  }
  const history=interviewQuestions.slice(0,session.step).map((item,i)=>
    '<div class="interview-turn"><p class="interview-message">'+safe(interviewLabel(item,programme))+'</p>'+
    '<div class="interview-response"><p class="interview-message">'+safe(session.answers[item.key])+'</p>'+
    '<button class="text-link" type="button" data-interview-edit="'+i+'" aria-label="Edit earlier answer '+(i+1)+'">Edit</button></div></div>').join("");
  const evidence=curriculum[programme.id];
  const source=question.key==="fit"?'<div class="interview-source">'+
    (evidence?'<p>Topics to explore: '+evidence.topics.map(topic=>safe(topic.title)).join(", ")+'.</p>':'')+
    '<a href="'+safe(evidence?.source??programme.source)+'" target="_blank" rel="noopener noreferrer">'+
    (evidence?"Read the official curriculum":"Read the official programme page")+'</a></div>':"";
  const nextLabel=session.editReturn?"Save answer":session.step===total-1?"Review answers":"Send answer";
  const canCoach=!notesOnlyEssays[programme.id];
  const followUp=session.followUps[question.key];
  const coaching=canCoach?'<div id="interview-followup" class="interview-message interview-followup"'+(followUp?"":" hidden")+'>'+
    '<strong>AI follow-up</strong><p id="interview-followup-question" tabindex="-1">'+safe(followUp??"")+'</p></div>':"";
  root.innerHTML='<p class="interview-progress">Question '+(session.step+1)+' of '+total+'</p>'+
    '<div class="interview-thread" aria-label="Writing interview conversation">'+history+
    '<div class="interview-message interview-question"><h3 id="interview-question" tabindex="-1">'+safe(interviewLabel(question,programme))+'</h3>'+
    '<p id="interview-hint">'+question.hint+'</p>'+source+'</div>'+coaching+'</div>'+
    '<label for="interview-reply">Your answer</label>'+
    '<textarea id="interview-reply" name="interviewReply" rows="3" maxlength="650" aria-describedby="interview-question interview-hint" placeholder="Write in your own words in English.">'+
    safe(session.pending[question.key]??session.answers[question.key]??"")+'</textarea><p id="interview-error" class="hint" role="status"></p>'+
    '<div class="actions"><button class="primary" type="submit" value="interview">'+nextLabel+'</button>'+
    (canCoach?'<button class="secondary" type="button" id="ask-sop-ai">Ask AI for a follow-up</button>':'')+
    (session.editReturn?'<button class="text-link" type="button" id="interview-cancel">Cancel edit</button>':'')+'</div>'+
    (canCoach?'<p id="interview-ai-status" class="hint" role="status"></p>':'');
  const thread=root.querySelector(".interview-thread");
  thread.scrollTop=thread.scrollHeight;
}

function syncDraftForm(focusInterview=false) {
  const form=$("draft-form");
  const kind=form.elements.kind.value;
  const programme=index.get(form.elements.program.value);
  const essay=isEssay(kind);
  const session=draftInterview(programme.id);
  const policy=essay?notesOnlyEssays[programme.id]:null;
  $("letter-fields").hidden=!essay;
  $("email-fields").hidden=$("email-fields").disabled=essay;
  $("sample-letter").hidden=Boolean(policy)||Object.keys(session.answers).length>0||Object.values(session.pending).some(answer=>answer.trim());
  $("draft-submit").hidden=essay&&!session.review;
  $("draft-ai").hidden=Boolean(policy);
  $("draft-ai").textContent=kind==="sop"?"Generate statement with AI":kind==="motivation"?"Generate motivation letter with AI":"Generate with local AI";
  $("draft-template").textContent=policy?"Collect my notes":essay?"Use my answers as an outline":"Create an outline without AI";
  $("draft-download").hidden=essay&&Boolean(policy);
  $("draft-download").textContent=essay?
    "First use downloads a writing model (about 388 MB). The model and your text stay on this device.":
    "The first local AI request can download a model. Your text stays on this device.";
  $("essay-policy").hidden=!policy;
  syncEmailLink();
  if (policy) $("essay-policy").innerHTML='This programme asks you to write the admissions essay yourself. Use the interview to collect your own notes. <a href="'+policy+'" target="_blank" rel="noopener noreferrer">Read the official essay instructions</a>.';
  const useCoach = essay && Boolean(coachSample);
  if (essay && !useCoach) { const sd=savedDraft(programme.id,kind,Boolean(policy)); if (sd) setDraft(sd,(kind==="sop"?"Statement of purpose":"Motivation letter")+" · saved draft"); }
  $("coach-body").hidden=!useCoach;
  $("interview-body").hidden=useCoach;
  if (useCoach && !canWrite(programme.id)) {
    $("coach-body").innerHTML='<div class="locked"><h3>Your free statement is used</h3><p>The Free plan includes one statement or motivation letter with AI. With Plus you get one for every programme on your list, with unlimited revisions.</p><button type="button" class="primary" data-plans>See plans</button></div>';
    $("sample-letter").hidden=true; $("draft-submit").hidden=true;
    return;
  }
  if (useCoach) {
    $("sample-letter").hidden=true;
    $("draft-submit").hidden=true;
    $("draft-download").hidden=true;
    $("interview-title").textContent="Interview with the AI coach";
    document.querySelector("#drafts .intro p").textContent="Tell the AI coach about yourself by voice or text. It asks follow-up questions, writes a draft from your answers only, and can review the draft on request.";
    const opt=name=>[...profileForm.elements[name].options].find(o=>o.value===state.profile[name])?.textContent??"";
    mountCoach($("coach-body"),coachSample,{programme,profile:state.profile,kind,notesOnly:Boolean(policy),year:state.profile.year,
      topics:(curriculum[programme.id]?.topics??[]).map(t=>t.title),
      labels:{track:tracks[state.profile.track]??"",background:opt("background"),test:opt("test"),english:opt("english"),
        programmeTrack:tracks[programme.track||state.profile.track]??"",
        fieldChange:["switch","hard"].includes(fieldFit(programme.track||state.profile.track,state.profile.background)),prerequisites:prerequisites[programme.track||state.profile.track]??""},
      setDraft:(text,mode)=>{setDraft(text,mode);}, onDraft:()=>markWritten(programme.id)});
    $("interview-body").replaceChildren();
    return;
  }
  $("interview-title").textContent="Your writing interview";
  document.querySelector("#drafts .intro p").textContent="Talk through a project, what you want to study and why this programme fits. Review your answers before building a draft.";
  if (essay) {
    renderInterview(programme,session);
    if (focusInterview) $(session.review?"interview-review":"interview-question")?.focus();
  } else {
    $("interview-body").replaceChildren();
  }
}

let downloadsPromise=null;
function artifactDownloads() {
  downloadsPromise??=(async()=>{
    try { return typeof globalThis.claude?.use==="function" ? await Promise.race([globalThis.claude.use("downloads"),new Promise(r=>setTimeout(()=>r(null),8000))]) : null; }
    catch { return null; }
  })();
  return downloadsPromise;
}
async function saveFile(name,text,type) {
  const downloads=await artifactDownloads();
  if (downloads) {
    try { await downloads.save({filename:name,data:text instanceof Blob?text:new Blob([text],{type})}); return true; }
    catch { return false; }
  }
  const url = URL.createObjectURL(text instanceof Blob?text:new Blob([text],{type}));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
  return true;
}

async function withModel(button,status,work) {
  if (busy) {
    status.textContent = "Another AI request is still running.";
    return;
  }
  busy=true;button.disabled=true;
  try {
    await work(msg=>{status.textContent=msg;});
  } catch(error) {
    status.textContent = error.message || "The local AI is unavailable. The rules-based workflow is still available.";
  } finally {
    button.disabled=false;
    busy=false;
  }
}

function readIds(output, candidates) {
  const positions = candidates.map(({p})=>[p.id,output.toLowerCase().search(new RegExp("(^|[^a-z0-9-])"+p.id+"(?![a-z0-9-])","i"))]);
  return positions.filter(([,i])=>i>=0).sort((a,b)=>a[1]-b[1]).map(([id])=>id).slice(0,6);
}

async function useAIForRanking(button) {
  const status = $("rank-status");
  const candidates = rank(state.profile).slice(0,12);
  await withModel(button,status,async update=>{
    const options = candidates.map(({p})=>[p.id,p.school,tracks[p.track],p.country,p.cycle].join(" | ")).join("\n");
    const prompt = "Rank up to six listed university IDs by study fit, never by probability of admission. Return only IDs as comma-separated text. Use only these IDs.\nProfile: "+JSON.stringify(state.profile)+"\n"+options;
    const reply = await runModel(prompt,update);
    state.aiOrder = readIds(reply.text,candidates);
    if (!state.aiOrder.length) throw new Error("AI did not return catalogue IDs. Questionnaire order remains available.");
    if (state.active==="catalogue") renderCatalogue();
    update("Ranking refined by "+reply.engine+". This is a study-fit suggestion.");
  });
}

async function useAIForPlan(button) {
  const status = $("ai-plan-status");
  const target = $("ai-plan-output");
  const ids = state.planProgramme==="all"?state.shortlist:[state.planProgramme];
  const tasks = plannedTimeline(ids).filter(item=>item.type==="Suggested" && !state.completed.includes(item.key)).slice(0,9);
  if (!tasks.length) {
    status.textContent="There are no unchecked suggested tasks in this view.";
    return;
  }
  const render = items => {
    target.replaceChildren(...items.map(item=>{
      const row=document.createElement("li");
      row.textContent=item.title+" · "+dateLabel(item.date)+" · "+index.get(item.id).school;
      return row;
    }));
    target.hidden=false;
  };
  await withModel(button,status,async update=>{
    const options = tasks.map((item,i)=>String.fromCharCode(65+i)+": "+item.date+" "+item.title);
    const prompt = "You are helping with a university application. Pick the most important next tasks from the list. Return only up to three distinct capital letters separated by commas, such as A,B,C. Do not add a task.\n"+options.join("\n");
    try {
      const reply = await runModel(prompt,update,15);
      if ($("ai-plan-status")!==status) return;
      const choices = reply.text.trim().match(/^[A-I](?:\s*[,]\s*[A-I]){0,2}\s*[.]?$/i) ?
        [...new Set(reply.text.toUpperCase().match(/[A-I]/g))].map(letter=>tasks[letter.charCodeAt(0)-65]).filter(Boolean) : [];
      render(choices.length?choices:tasks.slice(0,3));
      update(choices.length?"AI prioritised tasks already on your checklist.":"Showing the soonest unchecked tasks.");
    } catch {
      if ($("ai-plan-status")!==status) return;
      render(tasks.slice(0,3));
      update("Showing the soonest unchecked tasks. The local model is unavailable.");
    }
  });
}

function setDraft(text, mode) {
  state.draftText=text; state.draftMode=mode;
  if (!$("draft-output")) return;
  $("draft-mode").textContent=mode;
  $("draft-text").value=text;
  $("draft-output").hidden=!text;
  syncEmailLink();
}

function syncEmailLink() {
  const link = $("open-draft-email");
  const kind = $("draft-form").elements.kind.value;
  const mailto = isEssay(kind) ? "" : draftMailto($("draft-text").value);
  link.hidden=!mailto;
  if (mailto) link.href=mailto;
  else link.removeAttribute("href");
}

let saveTimer=null;
profileForm.addEventListener("input",event=>{
  if (event.target.id==="country-search") return;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{ saveProfile(profileValues()); persist(); renderCountryPicker(); renderSwitchNote(); renderBlocks(); { const [l,s]=examSource(); renderExamAdvice($("exam-advice"),l,state.profile,s); }
    $("profile-storage-note").textContent="Saved in this browser · "+new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}); },250);
});
profileForm.addEventListener("submit",event=>{
  event.preventDefault();
  saveProfile(profileValues());
  state.profileComplete=true;
  returnToMatch=false;
  persist();
  show("match");
});
$("nav-collapse").addEventListener("click",()=>{ state.phase="apply"; syncPhase(); persist(); $("nav-shortlist").focus(); });
$("nav-shortlist").addEventListener("click",()=>{ state.phase="choose"; show("catalogue"); $("selected-only").checked=true; renderCatalogue(); });

$("example").addEventListener("click",()=>{
  saveProfile({...defaultProfile,track:"quant",countries:["UK","IE","SG"],country:"both",background:"quant",gpa:"4.6",gpaScale:"5",
    test:"maybe",english:"valid",ieltsScore:"6.5",goal:""});
  state.profileComplete=true;
  syncProfile();
  show("match");
});
$("sample-match").addEventListener("click",()=>{
  matchForm.elements.query.value="Product and engineering management in the US only for 2027, with no mandatory GRE.";
  matchForm.elements.query.focus();
});
matchForm.addEventListener("submit",doMatch);
$("expand-matches").addEventListener("click",()=>{
  state.showAllMatches=!state.showAllMatches;
  renderMatch();
});

for (const id of ["search","country","track","selected-only"]) $(id).addEventListener("input",renderCatalogue);
document.addEventListener("click",async event=>{
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.stage) show(button.dataset.stage);
  const id = button.dataset.toggle;
  if (id && index.has(id)) {
    const added = !state.shortlist.includes(id);
    if (added && !canShortlist(state.shortlist.length)) { showPlans("The Free plan covers "+FREE_PROGRAMMES+" programmes with a full plan. Most applicants apply to 4–6 — upgrade to add more."); return; }
    state.shortlist = added?[...state.shortlist,id]:state.shortlist.filter(value=>value!==id);
    if (added) state.planProgramme=id;
    syncPlanUI();
    if (state.active==="match") renderMatch(); else renderCatalogue();
    persist();
    $(state.active).querySelector('[data-toggle="'+id+'"]')?.focus({preventScroll:true});
  }
  if ("plans" in button.dataset) { showPlans(""); return; }
  if ("editLevel" in button.dataset) {
    show("profile"); blockOpen.add(3); renderBlocks(); $("pb-level").scrollIntoView({block:"start"}); return;
  }
  if (button.id==="toggle-over") { state.showOverBudget=!state.showOverBudget; renderMatch(); return; }
  if (button.id==="go-lookup") { show("catalogue"); const d=document.querySelector("#lookup details"); if (d) { d.open=true; d.scrollIntoView({block:"start"}); document.getElementById("lk-uni")?.focus(); } return; }
  if (button.dataset.tuition && coachSample) {
    const p=index.get(button.dataset.tuition); button.disabled=true; button.textContent="Checking…";
    try { await checkTuition(coachSample,p); } catch { button.textContent="Could not check — try again"; button.disabled=false; return; }
    if (state.active==="match") renderMatch(); else renderCatalogue(); return;
  }
  if (button.id==="check-all-tuition" && coachSample) {
    const todo=state.matchResults.filter(({p})=>!tuitionOf(p.id)).slice(0,12);
    button.disabled=true;
    let n=0;
    for (const {p} of todo) { button.textContent="Checking "+(++n)+" of "+todo.length+"…"; try { await checkTuition(coachSample,p); } catch {} }
    renderMatch(); return;
  }
  if ("clearFilters" in button.dataset) {
    $("search").value="";$("country").value="all";$("track").value="all";$("selected-only").checked=false;
    renderCatalogue();$("search").focus();
  }
  if (button.id==="ai-rank") await useAIForRanking(button);
  if (button.id==="ai-strategy") await useAIForPlan(button);
  if (button.id==="export-cal") saveFile("ApplyPath-application-calendar.ics",calendarFile(plannedTimeline(state.shortlist)),"text/calendar;charset=utf-8");
  if (button.id==="open-fee-budget") {
    const budget = $("fee-budget");
    budget.open=true;
    budget.querySelector("summary").focus();
    budget.scrollIntoView({block:"start"});
  }
  if (button.id==="manage-shortlist") {
    $("search").value="";$("country").value="all";$("track").value="all";$("selected-only").checked=true;
    show("catalogue");
  }
  if (button.id==="plan-drafts") {
    if (state.planProgramme!=="all") state.lastDraftProgramme=state.planProgramme;
    show("drafts");
  }
  if (button.dataset.removeMilestone) {
    const programme = button.dataset.removeMilestone;
    delete state.milestones[programme];
    persist();renderPlan();
    $("plan-body").querySelector('[data-milestone="'+programme+'"]').closest("details").querySelector("summary").focus();
  }
  if (button.id==="copy-draft") {
    try { await navigator.clipboard.writeText($("draft-text").value); $("draft-status").textContent="Draft copied."; }
    catch { $("draft-text").select(); $("draft-status").textContent="Draft selected. Copy it from the text box."; }
  }
  if (button.id==="save-draft-folder") {
    const p=index.get($("draft-form").elements.program.value);
    const kind=$("draft-form").elements.kind.value;
    const names={sop:"Statement of purpose",motivation:"Motivation letter",admissions:"Email to admissions",reference:"Recommendation request"};
    try {
      await saveDraftToFolder(p,state.profile,(names[kind]||"Draft")+" - "+p.school+".txt",$("draft-text").value);
      $("draft-status").textContent="Saved to the "+p.school+" folder. ";
      const next=document.createElement("button");next.type="button";next.className="text-link";next.dataset.stage="docs";next.textContent="Open Documents →";
      $("draft-status").append(next);
    } catch(e) { $("draft-status").textContent=e.message||"Could not save to the folder."; }
  }
  if (button.id==="download-draft") saveFile("ApplyPath-application-draft.txt",$("draft-text").value,"text/plain;charset=utf-8");
});

$("plan-body").addEventListener("change",event=>{
  const input=event.target;
  if (input.id==="plan-programme") {
    state.planProgramme=input.value;
    persist();renderPlan();$("plan-programme").focus({preventScroll:true});
  } else if (input.dataset.feeInclude) {
    const id = input.dataset.feeInclude;
    state.feeDeferred=input.checked?state.feeDeferred.filter(value=>value!==id):[...new Set([...state.feeDeferred,id])];
    persist();syncBudget();
  } else if (input.dataset.round) {
    const id=input.dataset.round;
    state.deadlines[id]=input.value?{date:input.value,official:true}:{unset:true};
    persist();renderPlan();
    $("plan-body").querySelector('[data-round="'+id+'"]')?.focus({preventScroll:true});
  } else if (input.dataset.custom) {
    if (!input.checkValidity()) {input.reportValidity();return;}
    const id=input.dataset.custom;
    state.deadlines[id]=input.value?{date:input.value,official:false}:{unset:true};
    persist();renderPlan();
    $("plan-body").querySelector('[data-custom="'+id+'"]')?.focus({preventScroll:true});
  } else if (input.dataset.task) {
    const key=input.dataset.task;
    state.completed=input.checked?[...new Set([...state.completed,key])]:state.completed.filter(value=>value!==key);
    input.closest("li").classList.toggle("checked",input.checked);
    persist();
  }
});

$("plan-body").addEventListener("input",event=>{
  const input = event.target;
  const {feeLimit,feeEstimate} = input.dataset;
  if ((!feeLimit && !feeEstimate) || !input.checkValidity()) return;
  const values = feeLimit?state.feeLimits:state.feeEstimates;
  if (input.value==="") delete values[feeLimit||feeEstimate];
  else values[feeLimit||feeEstimate]=input.value;
  persist();syncBudget();
});

$("plan-body").addEventListener("submit",event=>{
  const id = event.target.dataset.milestone;
  if (!state.shortlist.includes(id)) return;
  event.preventDefault();
  const values = new FormData(event.target);
  const title = values.get("title").trim();
  if (!title) {event.target.elements.title.focus();return;}
  state.milestones[id]={title,date:values.get("date")};
  persist();renderPlan();
  $("plan-body").querySelector('[data-milestone="'+id+'"]').closest("details").querySelector("summary").focus();
});

$("draft-body").addEventListener("input",event=>{
  if (event.target.id==="draft-text") {
    state.draftText=event.target.value;
    syncEmailLink();
  }
  if (event.target.id==="interview-reply") {
    const session=draftInterview($("draft-form").elements.program.value);
    session.pending[interviewQuestions[session.step].key]=event.target.value;
    $("sample-letter").hidden=Object.keys(session.answers).length>0||!$("essay-policy").hidden||Boolean(event.target.value.trim());
    $("interview-error").textContent="";
  }
});

function clearDraftAnswer() {
  draftRevision++;
  setDraft("","");
  $("letter-focus").textContent="";
  $("draft-status").textContent="";
}

async function requestFollowUp(button,programme,session) {
  const status=$("interview-ai-status");
  const question=interviewQuestions[session.step];
  const stillOnQuestion=()=>$("interview-ai-status")===status && state.active==="drafts";
  const data=sopFollowUpPrompt(programme,question,session.answers,$("interview-reply").value.trim());
  await withModel(button,status,async update=>{
    const showStatus=message=>{if(stillOnQuestion()) update(message);};
    showStatus("Starting the local writing model…");
    const generated=await askSopFollowUp(data,showStatus);
    if (!stillOnQuestion()) return;
    const followUp=readSopFollowUp(generated.text,interviewLabel(question,programme));
    if (!followUp) {
      showStatus("The model did not return a usable question. You can continue with the interview prompt.");
      return;
    }
    session.followUps[question.key]=followUp;
    $("interview-followup-question").textContent=followUp;
    $("interview-followup").hidden=false;
    $("interview-followup-question").focus();
    showStatus("Add any detail that helps you answer.");
  });
}

$("draft-body").addEventListener("click",event=>{
  const button=event.target.closest("button");
  if (!button) return;
  const edit=button.dataset.interviewEdit;
  if (edit===undefined && !["sample-letter","interview-cancel","ask-sop-ai"].includes(button.id)) return;
  const programme=index.get($("draft-form").elements.program.value);
  const session=draftInterview(programme.id);
  if (button.id==="ask-sop-ai") {
    requestFollowUp(button,programme,session);
    return;
  }
  if (edit!==undefined) {
    session.editReturn??={step:session.step,review:session.review};
    session.step=Number(edit);
    session.review=false;
    if (session.editReturn.step!==session.step) delete session.pending[interviewQuestions[session.step].key];
  } else if (button.id==="interview-cancel") {
    if (!session.editReturn) return;
    delete session.pending[interviewQuestions[session.step].key];
    Object.assign(session,session.editReturn,{editReturn:null});
  } else {
    if (notesOnlyEssays[programme.id] || Object.keys(session.answers).length || Object.values(session.pending).some(answer=>answer.trim())) return;
    const topic=curriculum[programme.id]?.topics[0]?.title;
    const finance=["quant","finance","econ"].includes(programme.track);
    session.answers=finance?{
      motivation:sampleLetter.motivation,
      experience:sampleLetter.experience+" "+sampleLetter.learning,
      fit:topic?"I want to use "+topic+" to examine the assumptions behind risk estimates.":"I want to deepen my understanding of the assumptions behind financial decisions through this degree.",
      goal:sampleLetter.goal
    }:{
      motivation:"I want to understand how evidence can improve decisions in my field.",
      experience:"In a university project, I compared two proposals against the same criteria and presented the trade-offs to my team.",
      fit:"I chose this degree because I want to practise turning a broad question into one I can investigate systematically.",
      goal:"After graduation, I want to work on projects where I can help teams decide what to test next."
    };
    session.review=true;
    clearDraftAnswer();
  }
  syncDraftForm(true);
});

$("draft-body").addEventListener("change",event=>{
  if (!["program","kind"].includes(event.target.name)) return;
  const form=$("draft-form");
  state.lastDraftProgramme=form.elements.program.value;
  state.lastDraftType=form.elements.kind.value;
  clearDraftAnswer();
  syncDraftForm();
});
$("draft-body").addEventListener("submit",async event=>{
  if (event.target.id!=="draft-form") return;
  event.preventDefault();
  const form=event.target;
  const fields=Object.fromEntries(new FormData(form));
  const {program,kind,notes}=fields;
  const p=index.get(program);
  if (!p) return;
  state.lastDraftType=kind;state.lastDraftProgramme=program;
  const status=$("draft-status");
  const session=draftInterview(program);
  if (isEssay(kind) && event.submitter?.value==="interview") {
    const answer=fields.interviewReply?.trim();
    if (!answer) {
      $("interview-error").textContent="Write an answer before continuing.";
      $("interview-reply").focus();
      return;
    }
    const {key}=interviewQuestions[session.step];
    session.answers={...session.answers,[key]:answer};
    delete session.pending[key];
    if (session.editReturn) Object.assign(session,session.editReturn,{editReturn:null});
    else if (session.step===interviewQuestions.length-1) session.review=true;
    else session.step++;
    clearDraftAnswer();
    syncDraftForm(true);
    return;
  }
  const attempt=++draftRevision;
  const stillCurrent=()=>state.active==="drafts" && $("draft-form")===form &&
    form.elements.program.value===program && form.elements.kind.value===kind && draftRevision===attempt;
  if (isEssay(kind)) {
    if (!session.review) return;
    try {
      if (notesOnlyEssays[program]) {
        setDraft(interviewQuestions.map(question=>question.label+"\n"+session.answers[question.key]).join("\n\n"),"Your interview notes");
        status.textContent="Your answers are ready to copy or download.";
        $("draft-text").focus();
        return;
      }
      const name=kind==="sop"?"Statement of purpose":"Motivation letter";
      const request=prepareInterviewDraft(p,session.answers,kind);
      const outline=()=>setDraft(composeInterviewDraft(request,request.plans[0].id).text,name+" · Outline from your answers");
      if (event.submitter?.value!=="ai") {
        outline();
        status.textContent="Your answers are arranged in an editable outline.";
        $("draft-text").focus();
        return;
      }
      await withModel(event.submitter,status,async update=>{
        update("Loading the free writing model…");
        try {
          const result=await draftSopLocally(sopDraftPrompts(request),message=>{if(stillCurrent()) update(message);});
          if (!stillCurrent()) return;
          const draft=composeAssistedSop(request,result.text);
          if (draft.sections) {
            setDraft(draft.text,name+" · AI-assisted draft");
            update("The model added connecting prose. Your original answers are included. Review the draft against the programme’s prompt.");
          } else {
            outline();
            update("The model’s wording did not pass the evidence checks. Your original answers are arranged in an outline.");
          }
        } catch {
          if (!stillCurrent()) return;
          outline();
          update("The writing model could not finish. Your original answers are arranged in an outline.");
        }
        $("draft-text").focus();
      });
    } catch(error) {status.textContent=error.message;}
    return;
  }
  if (!notes?.trim()) return;
  $("letter-focus").textContent="";
  const baseline=draft(kind,p,notes,state.profile.goal);
  if (event.submitter?.value!=="ai") {
    setDraft(baseline,"Editable outline · no model");
    status.textContent="Outline ready to edit.";
    return;
  }
  await withModel(event.submitter,status,async update=>{
    setDraft(baseline,"Editable email draft");
    const instruction=kind==="admissions"?"Rewrite this as a single concise English question.":"Polish this English sentence without adding any facts.";
    const reply=await runModel(instruction+" Return only the sentence.\nOriginal: "+notes.trim()+"\nRewritten:",update,64);
    if (!stillCurrent()) return;
    const safePart=acceptRewrite(notes,reply.text,kind);
    setDraft(safePart?draft(kind,p,safePart,state.profile.goal):baseline,
      safePart?"Editable draft · AI-polished wording":"Editable outline · original facts retained");
    update(safePart?"Wording polished with "+reply.engine+". Review before using the draft.":
      "The model’s rewrite did not preserve the original details. The outline uses your own text.");
  });
});

$("count-nav").textContent=programmes.length;
mountLookup($("lookup"),{year:state.profile.year||"2027",onAdded:p=>{
  if (!state.shortlist.includes(p.id) && !canShortlist(state.shortlist.length)) { showPlans("Saved to the catalogue. The Free plan covers "+FREE_PROGRAMMES+" programmes on your shortlist — upgrade to add more."); $("count-nav").textContent=programmes.length; renderCatalogue(); return; }
  if (!state.shortlist.includes(p.id)) state.shortlist=[...state.shortlist,p.id];
  server.shareProgramme(p);
  $("count-nav").textContent=programmes.length;
  persist(); renderCatalogue();
}});
function addToShortlistRec(p) {
  if (state.shortlist.includes(p.id)) return false;
  if (!canShortlist(state.shortlist.length)) { showPlans("The Free plan covers "+FREE_PROGRAMMES+" programmes with a full plan. Most applicants apply to 4–6 — upgrade to add more."); return false; }
  state.shortlist=[...state.shortlist,p.id]; state.planProgramme=p.id;
  $("count-nav").textContent=programmes.length; persist(); syncPlanUI(); syncPhase();
  if (state.active==="match") renderMatch(); else if (state.active==="catalogue") renderCatalogue();
  return true;
}
let resumePlans=false; // the user came to the account from "Get Plus": bring the plans back once the email is confirmed
function openAccountWith(message,need) { resumePlans=Boolean(need); setTimeout(()=>openAccountNow(message,need),0); }
function openAccountNow(message,need) {
  toggleAccount(true);
  // a signed-in user who has not confirmed the email sees the code screen, everyone else the sign-up form
  if (need!=="verify") { const sw=$("account").querySelector('[data-mode="signup"]'); if (sw) sw.click(); }
  const m=$("account").querySelector(".auth-msg"); if (m && message) m.textContent=message;
}
function showPlans(reason) {
  openPlans({reason,account,openAccount:openAccountWith,
    needsAccount:()=>!server.online()?"":!server.user()?"account":!server.user().email_verified?"verify":"",
    upgrade:server.online()?async()=>{ const u=await server.upgrade(); useServerPlan(u.plan); return u; }:null,saveAccount:(n,e)=>{ saveAccount(n,e); $("account").renderAccount?.(); syncAccountButton(); },
    onUpgrade:()=>{ syncAccountButton(); $("account").renderAccount?.(); syncPlanUI(); if (state.active) show(state.active,false); }});
}
function syncPlanUI() {
  const el=$("plan-usage"); if (!el) return;
  el.innerHTML = isPaid() ? '<strong>Plus</strong> · unlimited' :
    '<strong>Free plan</strong> · '+Math.min(state.shortlist.length,FREE_PROGRAMMES)+' of '+FREE_PROGRAMMES+' programmes <button type="button" class="text-link" data-plans>Upgrade</button>';
  const ap=document.getElementById("acc-plan");
  if (ap) ap.innerHTML='Plan: <strong>'+(isPaid()?"Plus":"Free")+'</strong> <button type="button" class="text-link" id="acc-plans">'+(isPaid()?"See plans":"Upgrade")+'</button>';
}
function syncAccountButton() {
  const acc=account();
  const initials=(acc.name||acc.email||"").split(/[\s@.]+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join("");
  $("account-label").textContent=acc.email?(acc.name||acc.email):"Sign in";
  $("account-btn").title=acc.email?(acc.name||acc.email)+" · "+(isPaid()?"Plus":"Free"):"Sign in";
  $("plan-badge").textContent=isPaid()?"Plus":"";
  $("plan-badge").hidden=!isPaid();
  syncPlanUI();
  $("account-btn").classList.toggle("signed",Boolean(acc.email));
  if (acc.email && initials) $("account-avatar").textContent=initials;
  else $("account-avatar").innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
}
function toggleAccount(open) {
  $("account-pop").hidden=!open; $("account-btn").setAttribute("aria-expanded",String(open));
  if (open) syncPlanUI();
  if (open) ($("account-pop").querySelector("input,button")||$("account-pop")).focus();
}
$("account-btn").addEventListener("click",()=>toggleAccount($("account-pop").hidden));
document.addEventListener("click",e=>{ if (!$("account-pop").hidden && e.target.isConnected && !e.target.closest("#account-menu")) toggleAccount(false);
  if (e.target.closest("[data-close-account]")) toggleAccount(false); });
document.addEventListener("keydown",e=>{ if (e.key==="Escape" && !$("account-pop").hidden) { toggleAccount(false); $("account-btn").focus(); } });
server.detect().then(info=>{
  if (!info.db) return;
  useServerPlan(info.user?.plan||"free");
  mountServerAccount($("account"),{onChange:()=>{ useServerPlan(server.user()?.plan||"free"); syncAccountButton(); if (state.active) show(state.active,false);
      if (resumePlans && server.user()?.email_verified) { resumePlans=false; toggleAccount(false); showPlans("Your email is confirmed. Now choose your plan."); } },onPlans:()=>{ toggleAccount(false); showPlans(""); },planLabel:()=>isPaid()?"Plus":"Free"});
  server.onSyncStatus(s=>{ const n=document.getElementById("sync-note"); if (n) n.textContent = s==="saving"?"Saving to your account…":s==="saved"?"All changes saved to your account.":"Could not save — check your connection."; });
  if (info.user) { server.startSync(); const a=account(); if (a.email!==info.user.email) saveAccount(info.user.name,info.user.email); }
  syncAccountButton();
  const opts={getProfile:()=>state.profile,getShortlist:()=>state.shortlist,addToShortlist:addToShortlistRec};
  mountProgrammeDb($("db-matches"),{...opts,mode:"match"});
  mountProgrammeDb($("db-catalogue"),{...opts,mode:"all"});
});
mountAccount($("account"),what=>{ if (what==="plans") { toggleAccount(false); showPlans(""); return; } syncAccountButton(); if (state.active==="inbox") show("inbox",false); });
syncAccountButton();
artifactDownloads();
getDictation().then(d=>{ if (d && coachSample && state.active==="drafts") renderDrafts(); });
getSample().then(sample=>{
  coachSample=sample;
  if (sample && state.active==="drafts") renderDrafts();
  if (sample && ["inbox","match","catalogue"].includes(state.active)) show(state.active,false);
});
const linkStage=location.hash.slice(1);
syncProfile();
show(sections.includes(linkStage)?linkStage:sections.includes(saved.stage)?saved.stage:"profile",false);
window.addEventListener("hashchange",()=>show(location.hash.slice(1)));
