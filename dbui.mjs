// UI for the server: account sign-in/sign-up and the programme database.
import * as server from "./server.mjs?v=1";
import {addRecord} from "./lookup.mjs?v=2";
import {saveAccount, account, providers, guessProvider} from "./inbox.mjs?v=1";
import {countries, tracks} from "./catalogue.mjs?v=global";
import {relatedTracks} from "./logic.mjs?v=hw3";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

// ---------- account ----------
export function mountServerAccount(root, {onChange, onPlans, planLabel}) {
  let mode = "login", msg = "", typed = {name: "", email: ""};
  const draw = () => {
    const u = server.user();
    if (u) {
      const a = account();
      root.innerHTML = '<h2 class="acc-title">Your account</h2>' +
        '<div class="account-card"><div><strong>' + esc(u.name || "Your account") + '</strong><br>' + esc(u.email) + '</div></div>' +
        '<p class="acc-plan">Plan: <strong>' + esc(planLabel()) + '</strong> <button type="button" class="text-link" id="acc-plans">See plans</button></p>' +
        '<p class="hint" id="sync-note">Your profile, shortlist, plans, drafts and letters are saved to your account.</p>' +
        '<label class="acc-mail">Letters open in<select id="acc-provider">' + Object.entries(providers).map(([k, v]) => '<option value="' + k + '"' + ((a.provider || guessProvider(u.email)) === k ? " selected" : "") + '>' + (k === "app" ? "Mail app on this device" : v.name) + '</option>').join("") + '</select></label>' +
        '<div class="acc-links"><button type="button" class="secondary" data-stage="profile" data-close-account>My profile and preferences</button>' +
        '<button type="button" class="secondary" data-stage="inbox" data-close-account>Letters to universities</button>' +
        '<button type="button" class="text-link" id="acc-logout">Sign out</button></div>';
      return;
    }
    root.innerHTML = '<h2 class="acc-title">' + (mode === "login" ? "Sign in" : "Create your account") + '</h2>' +
      '<p class="hint">' + (mode === "login" ? "Your applications are saved to your account and open on any device." : "Free. Keeps your profile, shortlist, statements and letters safe on any device.") + '</p>' +
      '<form id="auth-form" class="auth-form">' +
      (mode === "signup" ? '<label>Full name<input name="name" type="text" maxlength="80" autocomplete="name" value="' + esc(typed.name) + '"></label>' : '') +
      '<label>Email<input name="email" type="email" maxlength="120" autocomplete="email" required value="' + esc(typed.email) + '"></label>' +
      '<label>Password' + (mode === "signup" ? ' <small>at least 8 characters</small>' : '') + '<input name="password" type="password" minlength="' + (mode === "signup" ? 8 : 1) + '" autocomplete="' + (mode === "signup" ? "new-password" : "current-password") + '" required></label>' +
      '<p class="hint auth-msg" role="status">' + esc(msg) + '</p>' +
      '<div class="actions"><button type="submit" class="primary">' + (mode === "login" ? "Sign in" : "Create account") + '</button>' +
      '<button type="button" class="text-link" id="auth-switch">' + (mode === "login" ? "New here? Create an account" : "Have an account? Sign in") + '</button></div></form>';
  };
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "auth-switch") { mode = mode === "login" ? "signup" : "login"; msg = ""; draw(); root.querySelector("input")?.focus(); }
    if (b.id === "acc-plans") onPlans();
    if (b.id === "acc-logout") { await server.logout(); location.reload(); }
  };
  root.onchange = e => {
    if (e.target.id === "acc-provider") { const u = server.user(); const a = account(); saveAccount(u?.name || a.name, u?.email || a.email); const cur = JSON.parse(localStorage.getItem("applypath.account.v1") || "{}"); cur.provider = e.target.value; localStorage.setItem("applypath.account.v1", JSON.stringify(cur)); }
  };
  root.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), btn = e.target.querySelector("button[type=submit]");
    typed = {name: String(f.get("name") || typed.name), email: String(f.get("email") || "")};
    btn.disabled = true; msg = mode === "login" ? "Signing in…" : "Creating your account…"; root.querySelector(".auth-msg").textContent = msg;
    try {
      if (mode === "signup") {
        const u = await server.signup(String(f.get("name") || ""), String(f.get("email")), String(f.get("password")));
        saveAccount(u.name, u.email); msg = ""; draw(); onChange?.("signed-in");
      } else {
        const r = await server.login(String(f.get("email")), String(f.get("password")));
        if (r.reload) { location.reload(); return; }
        saveAccount(r.user.name, r.user.email); msg = ""; draw(); onChange?.("signed-in");
      }
    } catch (err) { msg = err.message; draw(); btn.disabled = false; }
  };
  root.renderAccount = draw;
  draw();
}

// ---------- programme database ----------
function row(p, inList) {
  const fee = p.tuitionText || (p.tuitionEur === 0 ? "No tuition" : p.tuitionEur ? "≈ €" + Math.round(p.tuitionEur).toLocaleString("en-GB") + " a year" : "Tuition not listed");
  return '<li class="db-row"><div><strong>' + esc(p.degree) + '</strong><span>' + esc(p.school) + ' · ' + esc(p.city && p.city !== p.countryName ? p.city + ", " : "") + esc(p.countryName || countries[p.country] || p.country) + '</span>' +
    '<small>' + esc(tracks[p.track] || "Other subject") + ' · ' + esc(fee) + (p.duration ? ' · ' + esc(p.duration) : '') + (p.origin === "curated" ? ' · ✓ hand-checked' : p.origin === "user" ? ' · found by AI search' : '') + '</small></div>' +
    '<div class="db-actions">' + (p.source ? '<a href="' + esc(p.source) + '" target="_blank" rel="noopener noreferrer">Page</a>' : '') +
    '<button type="button" class="secondary" data-db-add="' + esc(p.id) + '"' + (inList ? ' disabled' : '') + '>' + (inList ? "On shortlist" : "Add to shortlist") + '</button></div></li>';
}

export function mountProgrammeDb(root, {getProfile, getShortlist, addToShortlist, mode}) {
  if (!root) return;
  let items = [], total = 0, offset = 0, q = "", busy = false;
  const params = () => {
    const pr = getProfile();
    const p = {limit: 20, offset};
    if (mode === "match") {
      const t = pr.track && pr.track !== "explore" ? [pr.track, ...(relatedTracks[pr.track] || [])] : [];
      p.tracks = t;
      if (!pr.countryAny && (pr.countries || []).length) p.countries = pr.countries;
      if (pr.budget === "free") p.maxTuition = 0; else if (pr.budget && pr.budget !== "any") p.maxTuition = pr.budget;
    }
    if (q) p.q = q;
    return p;
  };
  const draw = () => {
    const sl = getShortlist();
    root.innerHTML = '<section class="surface db-box"><h2>' + (mode === "match" ? "More programmes from the ApplyPath database" : "Search the whole database") + '</h2>' +
      '<p class="hint">' + (mode === "match" ? "Programmes in your subject and countries" + (getProfile().budget && getProfile().budget !== "any" ? " within your budget" : "") + ". Hand-checked ones come first; the rest come from an open dataset and from other users’ AI searches — always confirm details on the official page." : "Every programme stored on the server: hand-checked, open dataset and AI-found.") + '</p>' +
      '<form class="db-search" role="search"><input type="search" name="q" value="' + esc(q) + '" placeholder="Search by programme, university or subject" aria-label="Search programmes"><button type="submit" class="secondary">Search</button></form>' +
      '<p class="hint db-count" aria-live="polite">' + (busy ? "Loading…" : total + " programme" + (total === 1 ? "" : "s")) + '</p>' +
      '<ul class="db-list">' + items.map(p => row(p, sl.includes(p.id))).join("") + '</ul>' +
      (items.length < total ? '<button type="button" class="secondary" id="db-more"' + (busy ? " disabled" : "") + '>Show more</button>' : '') + '</section>';
  };
  const load = async (append) => {
    busy = true; draw();
    try { const r = await server.searchProgrammes(params()); total = r.total; items = append ? items.concat(r.items) : r.items; }
    catch { total = 0; items = []; }
    busy = false; draw();
  };
  root.onsubmit = e => { e.preventDefault(); q = String(new FormData(e.target).get("q") || "").trim(); offset = 0; load(false); };
  root.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "db-more") { offset = items.length; load(true); }
    if (b.dataset.dbAdd) {
      const p = items.find(x => x.id === b.dataset.dbAdd); if (!p) return;
      const rec = addRecord({...p, gre: p.gre, academics: p.academics, english: p.english, documents: p.documents, dates: p.dates || [], cycle: p.cycle || "Check intake", scheduleSource: p.source});
      if (addToShortlist(rec)) draw();
    }
  };
  root.refresh = () => { offset = 0; load(false); };
  load(false);
}
