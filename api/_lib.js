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

module.exports = {db, dbUrl, ensureSchema, hashPassword, checkPassword, setSession, clearSession, currentUser, body, send, limited};
