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

// ---- migrations: db/migrations/NNN_name.sql, applied once each, in order ----
const fs = require("fs");
const path = require("path");
const MIG_DIR = path.join(__dirname, "..", "db", "migrations");
let ready = null;
async function migrate() {
  const p = db();
  await p.query("create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await p.query("select version from schema_migrations")).rows.map(r => r.version));
  const files = fs.existsSync(MIG_DIR) ? fs.readdirSync(MIG_DIR).filter(f => /^\d+_.*\.sql$/.test(f)).sort() : [];
  for (const f of files) {
    if (done.has(f)) continue;
    const client = await p.connect();
    try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock(4242)");
      const again = await client.query("select 1 from schema_migrations where version = $1", [f]);
      if (!again.rowCount) {
        await client.query(fs.readFileSync(path.join(MIG_DIR, f), "utf8"));
        await client.query("insert into schema_migrations (version) values ($1)", [f]);
      }
      await client.query("commit");
    } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
    finally { client.release(); }
  }
  return true;
}
function ensureSchema() {
  if (!db()) return Promise.resolve(false);
  if (!ready) ready = migrate().catch(e => { ready = null; throw e; });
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
  const r = await db().query("select id, email, name, plan, email_verified, created_at from users where id = $1", [s.uid]);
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

// Writes the user's planner snapshot into the normalised tables (profile, tests, applications,
// tasks, documents, essays, letters, subscription). Runs on every save; one transaction per user.
const parse = s => { try { return typeof s === "string" ? JSON.parse(s) : (s || {}); } catch { return {}; } };
const num = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
async function ensureProgramme(client, rec) {
  // Programmes the user added from AI search / dataset that are not yet in the reference tables.
  const ex = await client.query("select 1 from programmes where id = $1", [rec.id]);
  if (ex.rowCount) return true;
  if (!rec.school || !rec.degree) return false;
  const cc = String(rec.country || "").toUpperCase().slice(0, 2) || null;
  if (cc) await client.query("insert into countries (code, name) values ($1, $2) on conflict do nothing", [cc, rec.countryName || cc]);
  const u = await client.query(`insert into universities (name, country_code) values ($1, $2)
    on conflict (name, country_code) do update set name = excluded.name returning id`, [rec.school, cc]);
  await client.query(`insert into programmes (id, university_id, title, subject_code, city, official_url, intake, origin)
    values ($1,$2,$3,$4,$5,$6,$7,'user') on conflict do nothing`,
    [rec.id, u.rows[0].id, rec.degree, ["quant","finance","econ","data","computing","management","marketing","policy"].includes(rec.track) ? rec.track : "other",
     rec.city || null, /^https:/.test(rec.source || "") ? rec.source : null, rec.cycle || null]);
  return true;
}
async function materialize(userId, data) {
  const p = db(); if (!p) return;
  const keys = data?.keys || {};
  const full = parse(keys["applypath.full.v1"]), pr = full.profile || {};
  const coach = parse(keys["applypath.coach.v2"]), mail = parse(keys["applypath.mail.v1"]);
  const docs = parse(keys["applypath.docs.v1"]), plan = parse(keys["applypath.plan.v1"]);
  const custom = parse(keys["applypath.custom.v1"]);
  const customById = Object.fromEntries((Array.isArray(custom) ? custom : []).filter(c => c && c.id).map(c => [c.id, c]));
  const client = await p.connect();
  try {
    await client.query("begin");
    const budget = pr.budget === "free" ? 0 : pr.budget && pr.budget !== "any" ? Number(pr.budget) : null;
    await client.query(`insert into applicant_profiles (user_id, target_subject, target_details, entry_year, any_country, degree_title, degree_field, gpa, gpa_scale,
        work_experience_years, gre_gmat_plan, english_status, ranking_source, ranking_max, budget_eur_year, funding, lives_in_russia, career_goal, updated_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, now())
      on conflict (user_id) do update set target_subject=excluded.target_subject, target_details=excluded.target_details, entry_year=excluded.entry_year,
        any_country=excluded.any_country, degree_title=excluded.degree_title, degree_field=excluded.degree_field, gpa=excluded.gpa, gpa_scale=excluded.gpa_scale,
        work_experience_years=excluded.work_experience_years, gre_gmat_plan=excluded.gre_gmat_plan, english_status=excluded.english_status,
        ranking_source=excluded.ranking_source, ranking_max=excluded.ranking_max, budget_eur_year=excluded.budget_eur_year, funding=excluded.funding,
        lives_in_russia=excluded.lives_in_russia, career_goal=excluded.career_goal, updated_at=now()`,
      [userId, ["quant","finance","econ","data","computing","management","marketing","policy"].includes(pr.track) ? pr.track : null, pr.interest || null,
       num(pr.year), pr.countryAny === "1", pr.degreeTitle || null, pr.background || null, num(pr.gpa), num(pr.gpaScale), num(pr.workYears),
       pr.test || null, pr.english || null, pr.rankSource || null, pr.rankMax && pr.rankMax !== "any" ? Number(pr.rankMax) : null, budget,
       pr.funding || null, pr.residence ? pr.residence !== "abroad" : null, pr.goal || null]);

    await client.query("delete from applicant_countries where user_id = $1", [userId]);
    for (const cc of pr.countryAny === "1" ? [] : (pr.countries || []).slice(0, 60))
      await client.query("insert into applicant_countries (user_id, country_code) select $1, code from countries where code = $2 on conflict do nothing", [userId, cc]);

    await client.query("delete from test_scores where user_id = $1", [userId]);
    const gre = String(pr.greScore || "").trim();
    if (gre) await client.query("insert into test_scores values ($1,$2,$3)", [userId, Number(gre) > 340 ? "GMAT" : "GRE", gre]);
    if (pr.ieltsScore) await client.query("insert into test_scores values ($1,'IELTS',$2)", [userId, String(pr.ieltsScore)]);

    // applications = shortlist
    const ids = Array.isArray(full.shortlist) ? full.shortlist.slice(0, 100) : [];
    const keep = [];
    for (const [i, id] of ids.entries()) {
      if (!(await ensureProgramme(client, customById[id] || {id}))) continue;
      const dl = full.deadlines?.[id];
      const off = dl?.date ? null : (await client.query("select deadline from programme_deadlines where programme_id = $1 and deadline >= current_date order by deadline limit 1", [id])).rows[0];
      const a = await client.query(`insert into applications (user_id, programme_id, priority, target_deadline, deadline_is_official, status)
          values ($1,$2,$3,$4,$5, case when $6 then 'preparing' else 'shortlisted' end)
        on conflict (user_id, programme_id) do update set priority=excluded.priority, target_deadline=excluded.target_deadline,
          deadline_is_official=excluded.deadline_is_official, updated_at=now(),
          status = case when applications.status in ('shortlisted','preparing') then excluded.status else applications.status end
        returning id`,
        [userId, id, i + 1, dl?.date || off?.deadline || null, dl?.date ? Boolean(dl.official) : off ? true : null,
         Boolean(coach[id + ":sop"]?.draft || coach[id + ":motivation"]?.draft)]);
      const appId = a.rows[0].id; keep.push(appId);

      await client.query("delete from application_tasks where application_id = $1", [appId]);
      for (const t of (Array.isArray(full.completed) ? full.completed : []).filter(t => String(t).includes(id)))
        await client.query("insert into application_tasks (application_id, task_key, done) values ($1,$2,true) on conflict do nothing", [appId, String(t).slice(0, 200)]);

      await client.query("delete from application_documents where application_id = $1", [appId]);
      const folder = docs?.[id];
      for (const [item, st] of Object.entries(folder?.status || {})) {
        const f = folder?.files?.[item];
        await client.query("insert into application_documents (application_id, item, status, file_name) values ($1,$2,$3,$4) on conflict do nothing",
          [appId, item.slice(0, 60), st === "ready" ? "ready" : st === "progress" ? "in_progress" : "todo", (Array.isArray(f) ? f[0]?.name : f?.name) || null]);
      }

      await client.query("delete from essays where application_id = $1", [appId]);
      for (const kind of ["sop", "motivation", "notes"]) {
        const s = coach[id + ":" + kind];
        if (!s || (!s.draft && !(s.turns || []).length)) continue;
        const limit = Number(s.brief?.words);
        const e = await client.query("insert into essays (application_id, kind, current_text, word_count, angle, official_prompt, word_limit, criteria) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) returning id",
          [appId, kind, s.draft || null, s.draft ? String(s.draft).split(/\s+/).filter(Boolean).length : null, s.reasoning?.angle || null,
           String(s.brief?.prompt || "").trim().slice(0, 2000) || null, limit >= 100 && limit <= 3000 ? Math.round(limit) : null,
           Array.isArray(s.reasoning?.criteria) && s.reasoning.criteria.length ? JSON.stringify(s.reasoning.criteria.slice(0, 8)) : null]);
        for (const [n, t] of (s.turns || []).entries())
          await client.query("insert into essay_interview_answers (essay_id, position, question, answer) values ($1,$2,$3,$4)", [e.rows[0].id, n + 1, String(t.q || ""), t.a || null]);
      }

      await client.query("delete from letter_threads where application_id = $1", [appId]);
      const th = mail?.[id];
      if (th && ((th.items || []).length || th.contact || th.draft)) {
        const t = await client.query("insert into letter_threads (application_id, admissions_email) values ($1,$2) returning id", [appId, th.contact || null]);
        for (const m of th.items || [])
          await client.query("insert into letter_messages (thread_id, direction, status, sent_on, subject, body, ai_summary) values ($1,$2,$3,$4,$5,$6,$7)",
            [t.rows[0].id, m.dir === "in" ? "incoming" : "outgoing", m.dir === "in" ? null : (m.status === "sent" ? "sent" : "opened"),
             /^\d{4}-\d{2}-\d{2}$/.test(m.date || "") ? m.date : null, m.subject || null, String(m.body || ""), m.summary || null]);
        if (th.draft && (th.draft.subject || th.draft.body))
          await client.query("insert into letter_messages (thread_id, direction, status, subject, body) values ($1,'outgoing','draft',$2,$3)",
            [t.rows[0].id, String(th.draft.subject || "").slice(0, 300) || null, String(th.draft.body || "")]);
        for (const td of th.todo || []) await client.query("insert into letter_todos (thread_id, text, done) values ($1,$2,$3)", [t.rows[0].id, String(td.text || ""), Boolean(td.done)]);
      }
    }
    await client.query("delete from applications where user_id = $1 and not (id = any($2))", [userId, keep]);

    // subscription history: add a row when the plan changes
    const planNow = plan.plan === "plus" ? "plus" : "free";
    const last = (await client.query("select plan from subscriptions where user_id = $1 order by id desc limit 1", [userId])).rows[0];
    if (!last || last.plan !== planNow) {
      await client.query("update subscriptions set ends_on = current_date where user_id = $1 and ends_on is null", [userId]);
      await client.query("insert into subscriptions (user_id, plan, started_on) values ($1,$2,$3)", [userId, planNow, /^\d{4}-\d{2}-\d{2}$/.test(plan.since || "") ? plan.since : new Date().toISOString().slice(0, 10)]);
    }
    await client.query("update users set plan = $2 where id = $1", [userId, planNow]);
    await client.query("commit");
  } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
  finally { client.release(); }
}

// ---- email codes ----
function newCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, "0"); }
const codeHash = (code, uid) => crypto.createHmac("sha256", key()).update(uid + ":" + code).digest("hex");
async function issueCode(userId, purpose) {
  const code = newCode();
  await db().query("update email_codes set used_at = now() where user_id = $1 and purpose = $2 and used_at is null", [userId, purpose]);
  await db().query("insert into email_codes (user_id, code_hash, purpose, expires_at) values ($1,$2,$3, now() + interval '15 minutes')", [userId, codeHash(code, userId), purpose]);
  return code;
}
async function checkCode(userId, purpose, code) {
  const r = await db().query("select id, code_hash, attempts from email_codes where user_id = $1 and purpose = $2 and used_at is null and expires_at > now() order by id desc limit 1", [userId, purpose]);
  const row = r.rows[0];
  if (!row) return "expired";
  if (row.attempts >= 5) return "locked";
  const want = Buffer.from(row.code_hash), got = Buffer.from(codeHash(String(code).trim(), userId));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) { await db().query("update email_codes set attempts = attempts + 1 where id = $1", [row.id]); return "wrong"; }
  await db().query("update email_codes set used_at = now() where id = $1", [row.id]);
  return "ok";
}
// Sends with Resend (https://resend.com) when RESEND_API_KEY is set. Returns "email" or "demo".
async function sendCodeEmail(to, code, purpose) {
  const keyR = process.env.RESEND_API_KEY;
  if (!keyR) return "demo";
  const from = process.env.EMAIL_FROM || "ApplyPath <onboarding@resend.dev>";
  const subject = purpose === "reset" ? "Your ApplyPath password reset code: " + code : "Your ApplyPath code: " + code;
  const text = (purpose === "reset" ? "Use this code to set a new password: " : "Use this code to confirm your email: ") + code + "\n\nThe code is valid for 15 minutes. If you did not ask for it, ignore this email.";
  const r = await fetch("https://api.resend.com/emails", {method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + keyR},
    body: JSON.stringify({from, to: [to], subject, text})});
  if (!r.ok) throw new Error("email failed: " + r.status + " " + (await r.text()).slice(0, 200));
  return "email";
}

module.exports = {issueCode, checkCode, sendCodeEmail, materialize, db, dbUrl, ensureSchema, hashPassword, checkPassword, setSession, clearSession, currentUser, body, send, limited};
