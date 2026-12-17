// Shared server code: Postgres connection, schema, sessions and passwords.
const crypto = require("crypto");
const {Pool} = require("pg");

function dbUrl() {
  const env = process.env;
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.POSTGRES_URL) return env.POSTGRES_URL;
  const key = Object.keys(env).find(k => /(^|_)(DATABASE_URL|POSTGRES_URL)$/.test(k) && env[k]);
  return key ? env[key] : "";
}

let pool = null;
function db() {
  const url = dbUrl();
  if (!url) return null;
  if (!pool) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    pool = new Pool({connectionString: url, max: 3, ssl: local ? false : {rejectUnauthorized: false}});
  }
  return pool;
}

const SCHEMA = `
create table if not exists users (
  id serial primary key,
  email text not null unique,
  name text not null default '',
  pass_hash text not null,
  plan text not null default 'free',
  created_at timestamptz not null default now(),
  last_login timestamptz
);
create table if not exists user_state (
  user_id int primary key references users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists universities (
  id serial primary key,
  name text not null,
  country_code text not null default '',
  country text not null default '',
  web text not null default ''
);
create index if not exists universities_name on universities (lower(name));
create unique index if not exists universities_uniq on universities (name, country_code);
create table if not exists programmes (
  id text primary key,
  university text not null,
  title text not null,
  country_code text not null default '',
  country text not null default '',
  city text not null default '',
  track text not null default '',
  subject text not null default '',
  tuition_eur numeric,
  tuition_text text,
  duration text,
  language text,
  source text,
  origin text not null default 'curated',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists programmes_country on programmes (country_code);
create index if not exists programmes_track on programmes (track);
create index if not exists programmes_title on programmes (lower(title));
create table if not exists meta (key text primary key, value text not null);
create table if not exists profiles (
  user_id int primary key references users(id) on delete cascade,
  want_subject text, want_details text, countries text, entry_year text,
  degree text, background text, gpa text, work_experience text,
  gre_gmat text, gre_score text, english text, ielts text,
  level text, budget text, funding text, lives_in text, career_goal text,
  updated_at timestamptz not null default now()
);
create table if not exists shortlist (
  user_id int not null references users(id) on delete cascade,
  programme_id text not null,
  university text, programme text, country text, deadline text, tasks_done int not null default 0,
  primary key (user_id, programme_id)
);
create table if not exists essays (
  user_id int not null references users(id) on delete cascade,
  programme_id text not null, kind text not null,
  university text, programme text, words int, text text, interview_answers int,
  primary key (user_id, programme_id, kind)
);
create table if not exists letters (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  programme_id text, university text, admissions_email text,
  direction text, sent_on text, subject text, body text, ai_summary text
);
create index if not exists letters_user on letters (user_id);
`;

let ready = null;
function ensureSchema() {
  const p = db();
  if (!p) return Promise.resolve(false);
  if (!ready) ready = p.query(SCHEMA).then(() => true).catch(e => { ready = null; throw e; });
  return ready;
}

// ---- passwords ----
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 32, {N: 16384, r: 8, p: 1});
  return "scrypt$" + salt.toString("base64") + "$" + hash.toString("base64");
}
function checkPassword(pw, stored) {
  const [kind, s, h] = String(stored).split("$");
  if (kind !== "scrypt" || !s || !h) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, "base64"), 32, {N: 16384, r: 8, p: 1});
  const want = Buffer.from(h, "base64");
  return want.length === hash.length && crypto.timingSafeEqual(want, hash);
}

// ---- sessions (signed cookie) ----
function key() {
  return crypto.createHash("sha256").update((process.env.SESSION_SECRET || "") + "|applypath-session|" + dbUrl()).digest();
}
const b64 = buf => Buffer.from(buf).toString("base64url");
function sign(payload) {
  const body = b64(JSON.stringify(payload));
  return body + "." + crypto.createHmac("sha256", key()).update(body).digest("base64url");
}
function verify(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const want = crypto.createHmac("sha256", key()).update(body).digest("base64url");
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("="); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const COOKIE = "ap_session", DAYS = 30;
function setSession(res, req, uid) {
  const secure = String(req.headers["x-forwarded-proto"] || "").includes("https") || !!process.env.VERCEL;
  const token = sign({uid, exp: Date.now() + DAYS * 864e5});
  res.setHeader("Set-Cookie", COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + DAYS * 86400 + (secure ? "; Secure" : ""));
}
function clearSession(res) {
  res.setHeader("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
}
async function currentUser(req) {
  const s = verify(cookies(req)[COOKIE]);
  if (!s) return null;
  const r = await db().query("select id, email, name, plan, created_at from users where id = $1", [s.uid]);
  return r.rows[0] || null;
}

// ---- request helpers ----
async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body || "{}"); } catch { return {}; } }
  const chunks = []; for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return {}; }
}
function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(data));
}
const hits = new Map();
function limited(req, bucket, max, windowMs = 60000) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0];
  const k = bucket + ":" + ip, now = Date.now();
  const list = (hits.get(k) || []).filter(t => now - t < windowMs);
  list.push(now); hits.set(k, list);
  return list.length > max;
}

// Copies the user's saved planner state into readable tables (profiles, shortlist, essays, letters)
// so the data can be browsed in the database console.
const parse = s => { try { return typeof s === "string" ? JSON.parse(s) : (s || {}); } catch { return {}; } };
async function materialize(userId, data) {
  const p = db(); if (!p) return;
  const keys = data?.keys || {};
  const full = parse(keys["applypath.full.v1"]), pr = full.profile || {};
  const coach = parse(keys["applypath.coach.v2"]), mail = parse(keys["applypath.mail.v1"]);
  const custom = parse(keys["applypath.custom.v1"]);
  const ids = Array.isArray(full.shortlist) ? full.shortlist.slice(0, 100) : [];
  const known = {};
  if (ids.length) {
    const r = await p.query("select id, university, title, country, data->'dates' as dates from programmes where id = any($1)", [ids]);
    const today = new Date().toISOString().slice(0, 10);
    for (const x of r.rows) {
      const next = (Array.isArray(x.dates) ? x.dates : []).map(d => Array.isArray(d) ? d : [d.date, d.label]).find(d => d[0] >= today);
      known[x.id] = {school: x.university, degree: x.title, country: x.country, next: next ? next[0] + " (" + next[1] + ")" : null};
    }
  }
  for (const c of Array.isArray(custom) ? custom : []) if (c && c.id && !known[c.id]) known[c.id] = {school: c.school, degree: c.degree, country: c.countryName || c.country};
  const done = Array.isArray(full.completed) ? full.completed : [];
  const client = await p.connect();
  try {
    await client.query("begin");
    await client.query(`insert into profiles (user_id, want_subject, want_details, countries, entry_year, degree, background, gpa, work_experience, gre_gmat, gre_score, english, ielts, level, budget, funding, lives_in, career_goal, updated_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, now())
      on conflict (user_id) do update set want_subject=excluded.want_subject, want_details=excluded.want_details, countries=excluded.countries, entry_year=excluded.entry_year,
      degree=excluded.degree, background=excluded.background, gpa=excluded.gpa, work_experience=excluded.work_experience, gre_gmat=excluded.gre_gmat, gre_score=excluded.gre_score,
      english=excluded.english, ielts=excluded.ielts, level=excluded.level, budget=excluded.budget, funding=excluded.funding, lives_in=excluded.lives_in, career_goal=excluded.career_goal, updated_at=now()`,
      [userId, pr.track || null, pr.interest || null, pr.countryAny ? "anywhere" : (pr.countries || []).join(", ") || "all", pr.year || null,
        pr.degreeTitle || null, pr.background || null, pr.gpa ? pr.gpa + "/" + (pr.gpaScale || 5) : (pr.grades || null), pr.workYears || null,
        pr.test || null, pr.greScore || null, pr.english || null, pr.ieltsScore || null,
        pr.rankMax && pr.rankMax !== "any" ? "top " + pr.rankMax + " (" + (pr.rankSource || "qs") + ")" : "any", pr.budget || null, pr.funding || null, pr.residence || null, pr.goal || null]);
    await client.query("delete from shortlist where user_id = $1", [userId]);
    for (const id of ids) {
      const k = known[id] || {}, dl = full.deadlines?.[id]?.date ? full.deadlines[id].date + " (chosen)" : (k.next || "check official page");
      const n = done.filter(t => String(t).startsWith(id + ":") || String(t).includes(id)).length;
      await client.query("insert into shortlist (user_id, programme_id, university, programme, country, deadline, tasks_done) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
        [userId, id, k.school || null, k.degree || null, k.country || null, dl, n]);
    }
    await client.query("delete from essays where user_id = $1", [userId]);
    for (const [key, s] of Object.entries(coach || {})) {
      if (!s || !s.draft) continue;
      const [pid, kind] = key.split(":"); const k = known[pid] || {};
      await client.query("insert into essays (user_id, programme_id, kind, university, programme, words, text, interview_answers) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing",
        [userId, pid, kind === "sop" ? "statement of purpose" : kind === "notes" ? "essay notes" : "motivation letter", k.school || null, k.degree || null,
          String(s.draft).split(/\s+/).filter(Boolean).length, String(s.draft).slice(0, 20000), (s.turns || []).filter(t => t.a).length]);
    }
    await client.query("delete from letters where user_id = $1", [userId]);
    for (const [pid, t] of Object.entries(mail || {})) {
      const k = known[pid] || {};
      for (const i of (t && t.items) || []) {
        await client.query("insert into letters (user_id, programme_id, university, admissions_email, direction, sent_on, subject, body, ai_summary) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [userId, pid, k.school || null, t.contact || null, i.dir === "in" ? "from university" : (i.status === "sent" ? "to university (sent)" : "to university (draft)"),
            i.date || null, i.subject || null, String(i.body || "").slice(0, 8000), i.summary || null]);
      }
    }
    await client.query("commit");
  } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
  finally { client.release(); }
}

module.exports = {materialize, db, dbUrl, ensureSchema, hashPassword, checkPassword, setSession, clearSession, currentUser, body, send, limited};
