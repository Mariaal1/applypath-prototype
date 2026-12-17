// Connection to the ApplyPath backend (Vercel functions + Postgres).
// When the page runs without the backend (claude.ai artifact, GitHub Pages, a local file) everything falls back to this browser only.
const PREFIX = "applypath.";
let info = null;

export async function detect() {
  if (info) return info;
  if (/claude/i.test(location.hostname) || location.protocol === "file:") return (info = {backend: false, db: false, user: null});
  try {
    const r = await fetch("./api/auth", {credentials: "same-origin", cache: "no-store"});
    info = r.ok ? await r.json() : {backend: false, db: false, user: null};
  } catch { info = {backend: false, db: false, user: null}; }
  return info;
}
export const online = () => Boolean(info?.db);
export const user = () => info?.user || null;

async function post(url, data, method = "POST") {
  const r = await fetch(url, {method, credentials: "same-origin", headers: {"content-type": "application/json"}, body: JSON.stringify(data)});
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || "Request failed"), {status: r.status});
  return out;
}

// ---- state sync: every applypath.* key in localStorage is mirrored to the user's row in the database ----
function snapshot() {
  const keys = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) keys[k] = localStorage.getItem(k);
  }
  return {keys, savedAt: new Date().toISOString()};
}
let timer = null, inFlight = null, pending = false, statusCb = () => {};
export function onSyncStatus(cb) { statusCb = cb; }
function planOf(keys) { try { return JSON.parse(keys["applypath.plan.v1"] || "{}").plan || "free"; } catch { return "free"; } }
function push() {
  if (!user()) return Promise.resolve();
  pending = true;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    while (pending && user()) {
      pending = false;
      statusCb("saving");
      try {
        const data = snapshot();
        await post("./api/state", {data, plan: planOf(data.keys)}, "PUT");
        statusCb("saved");
      } catch { statusCb("error"); }
    }
  })().finally(() => { inFlight = null; });
  return inFlight;
}
export function schedulePush() {
  if (!user()) return;
  clearTimeout(timer);
  timer = setTimeout(push, 1200);
}

let patched = false;
function patchStorage() {
  if (patched) return; patched = true;
  const set = Storage.prototype.setItem, rem = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (k, v) { set.call(this, k, v); if (this === localStorage && String(k).startsWith(PREFIX)) schedulePush(); };
  Storage.prototype.removeItem = function (k) { rem.call(this, k); if (this === localStorage && String(k).startsWith(PREFIX)) schedulePush(); };
}
function clearLocal() {
  const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX)) ks.push(k); }
  ks.forEach(k => localStorage.removeItem(k));
}

// After sign-in: if the account already has saved data, load it (and reload the page);
// if it is a new account, keep what the guest already did and save it to the account.
async function adoptServerState() {
  const r = await fetch("./api/state", {credentials: "same-origin", cache: "no-store"});
  if (!r.ok) return false;
  const out = await r.json();
  const keys = out.data?.keys;
  if (keys && Object.keys(keys).length) {
    clearLocal();
    for (const [k, v] of Object.entries(keys)) if (k.startsWith(PREFIX) && typeof v === "string") localStorage.setItem(k, v);
    return true; // caller reloads
  }
  await push();
  return false;
}

export async function startSync() {
  if (!user()) return;
  patchStorage();
}

export async function signup(name, email, password) {
  const out = await post("./api/auth", {action: "signup", name, email, password});
  info = {...info, user: out.user};
  patchStorage(); await push();
  return out;
}
export async function login(email, password) {
  const out = await post("./api/auth", {action: "login", email, password});
  info = {...info, user: out.user};
  const reload = await adoptServerState();
  patchStorage();
  return {...out, reload};
}
export async function verify(code) {
  const out = await post("./api/auth", {action: "verify", code});
  info = {...info, user: out.user};
  return out.user;
}
export const resend = () => post("./api/auth", {action: "resend"});
export const forgot = email => post("./api/auth", {action: "forgot", email});
export async function reset(email, code, password) {
  const out = await post("./api/auth", {action: "reset", email, code, password});
  info = {...info, user: out.user};
  const reload = await adoptServerState();
  patchStorage();
  return {...out, reload};
}
export const emailMode = () => info?.email || "demo";
export async function calendarLink() { return post("./api/auth", {action: "calendar"}); }
export async function upgrade() {
  const out = await post("./api/auth", {action: "upgrade"});
  info = {...info, user: out.user};
  return out.user;
}
export async function logout() {
  clearTimeout(timer);
  await push().catch(() => {});
  await post("./api/auth", {action: "logout"}).catch(() => {});
  info = {...info, user: null};
  clearLocal();
}

// ---- programme database ----
export async function searchProgrammes(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) qs.set(k, Array.isArray(v) ? v.join(",") : v);
  const r = await fetch("./api/programmes?" + qs, {cache: "no-store"});
  if (!r.ok) throw new Error("search failed");
  return r.json();
}
export async function shareProgramme(programme) {
  if (!user()) return;
  try { await post("./api/programmes", {programme}); } catch {}
}
