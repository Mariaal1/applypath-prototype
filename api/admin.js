// GET  /api/admin  -> database status (row counts per table, applied migrations)
// POST /api/admin {step, offset} -> loads reference data in chunks. Steps (run in this order):
//   reference (countries, subjects, scholarships) → universities → catalogue → demo → dataset → materialize
// Every step only adds or updates rows, so running it again is harmless.
const fs = require("fs");
const path = require("path");
const {db, ensureSchema, hashPassword, body, send, limited, materialize} = require("./_lib");

const root = path.join(__dirname, "..");
const readJson = f => { const p = path.join(root, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null; };
const CHUNK = 1500;
const EUROPE = "AD AL AM AT AZ BA BE BG BY CH CY CZ DE DK EE ES FI FR GE GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA UK VA XK".split(" ");
const NAMER = "US CA MX".split(" "), OCEANIA = "AU NZ FJ PG".split(" ");
const ASIA = "CN HK JP KR SG TW IN ID MY TH VN PH PK BD LK NP KZ UZ KG TJ TM MN IL AE SA QA KW BH OM JO LB IQ IR AF".split(" ");
const region = c => EUROPE.includes(c) ? "europe" : NAMER.includes(c) ? "north_america" : OCEANIA.includes(c) ? "oceania" : ASIA.includes(c) ? "asia" : "other";
const SUBJECTS = {quant: "Quantitative finance", finance: "Finance & investment", econ: "Economics & finance", data: "Data science & statistics",
  computing: "Computer science & AI", management: "Product, innovation & management", marketing: "Marketing", policy: "Public policy", other: "Other subjects"};
const EU = ["NL", "DE", "FR", "ES", "IT", "IE", "SE", "DK", "AT", "BE", "PT", "FI", "PL", "CZ", "HU"];

const TABLES = ["users", "user_state", "email_codes", "countries", "universities", "subjects", "programmes", "programme_requirements", "programme_deadlines",
  "scholarships", "applicant_profiles", "applicant_countries", "test_scores", "applications", "application_tasks", "application_documents", "essays",
  "essay_interview_answers", "letter_threads", "letter_messages", "letter_todos", "subscriptions"];

async function status() {
  const out = {};
  for (const t of TABLES) out[t] = (await db().query("select count(*)::int n from " + t)).rows[0].n;
  out.migrations = (await db().query("select version from schema_migrations order by version")).rows.map(r => r.version);
  return out;
}

async function insertMany(client, sql, rows) {
  if (!rows.length) return 0;
  const args = [], values = rows.map(r => "(" + r.map(v => { args.push(v); return "$" + args.length; }).join(",") + ")");
  return (await client.query(sql.replace("{values}", values.join(",")), args)).rowCount;
}

function grePolicy(text) {
  if (/assessment|admission test|online test|CFA|recommendation letter|BT Methods/i.test(text)) return "alternative";
  const neg = /not required|no longer required|not normally required|normally not required|not compulsory/ig;
  if (/required|\bneed|must|no (gre\/gmat )?waiver/i.test(String(text).replace(neg, ""))) return "required";
  if (/waiver/i.test(text)) return "waivable";
  if (/optional/i.test(text) || neg.test(text)) return "optional";
  return "unknown";
}

async function upsertProgrammes(client, list, origin, ranks) {
  for (const p of list) {
    const cc = String(p.country || "").toUpperCase().slice(0, 2) || null;
    if (cc) await client.query("insert into countries (code, name, region) values ($1,$2,$3) on conflict do nothing", [cc, p.countryName || cc, region(cc)]);
    const r = ranks[p.school] || {};
    // Link to the canonical university from the world list when the name matches ("University of Oxford · Saïd" -> "University of Oxford").
    const base = String(p.school).split(" · ")[0].replace(/^UC Berkeley.*/, "University of California, Berkeley").replace(/^MIT Sloan$/, "Massachusetts Institute of Technology")
      .replace(/^UCLA Anderson$/, "University of California, Los Angeles").replace(/^NYU Tandon$/, "New York University").replace(/ Business School$/, "").trim();
    let u = await client.query("select id from universities where country_code = $1 and (lower(name) = lower($2) or lower(name) = lower($3)) order by (lower(name) = lower($2)) desc limit 1", [cc, base, p.school]);
    if (u.rowCount) await client.query("update universities set qs_rank = coalesce($2, qs_rank), ft_mif_rank = coalesce($3, ft_mif_rank) where id = $1", [u.rows[0].id, r.qs ?? null, r.ft ?? null]);
    else u = await client.query(`insert into universities (name, country_code, qs_rank, ft_mif_rank) values ($1,$2,$3,$4)
      on conflict (name, country_code) do update set qs_rank = coalesce(excluded.qs_rank, universities.qs_rank), ft_mif_rank = coalesce(excluded.ft_mif_rank, universities.ft_mif_rank)
      returning id`, [p.school, cc, r.qs ?? null, r.ft ?? null]);
    await client.query(`insert into programmes (id, university_id, title, subject_code, city, duration, language, tuition_eur_year, tuition_note, official_url, intake, origin, verified_on)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      on conflict (id) do update set title = excluded.title, subject_code = excluded.subject_code, city = excluded.city, tuition_eur_year = excluded.tuition_eur_year,
        tuition_note = excluded.tuition_note, official_url = excluded.official_url, intake = excluded.intake, verified_on = excluded.verified_on`,
      [p.id, u.rows[0].id, p.degree, SUBJECTS[p.track] ? p.track : "other", p.city || null, p.duration || null, p.language || "English",
        p.tuitionEur ?? null, p.tuitionText || null, /^https:/.test(p.source || "") ? p.source : null, p.cycle || null, origin,
        /^\d{4}-\d{2}-\d{2}$/.test(p.checked || "") ? p.checked : null]);
    for (const [kind, text] of [["academic", p.academics], ["gre_gmat", p.gre], ["english", p.english], ["documents", p.documents]]) {
      if (!text) continue;
      const min = kind === "english" ? (String(text).match(/IELTS[^0-9]{0,20}(\d(?:\.\d)?)/i) || [])[1] : null;
      await client.query(`insert into programme_requirements (programme_id, kind, description, min_score, policy) values ($1,$2,$3,$4,$5)
        on conflict (programme_id, kind) do update set description = excluded.description, min_score = excluded.min_score, policy = excluded.policy`,
        [p.id, kind, String(text).slice(0, 1000), min ? Number(min) : null, kind === "gre_gmat" ? grePolicy(text) : null]);
    }
    for (const d of p.dates || []) {
      const [date, label] = Array.isArray(d) ? d : [d.date, d.label];
      if (/^\d{4}-\d{2}-\d{2}$/.test(date || "")) await client.query("insert into programme_deadlines (programme_id, deadline, label) values ($1,$2,$3) on conflict do nothing", [p.id, date, String(label || "Deadline").slice(0, 120)]);
    }
  }
}

module.exports = async (req, res) => {
  try {
    // Service endpoint: closed unless ADMIN_KEY is set in Vercel and sent as the x-admin-key header.
    const key = process.env.ADMIN_KEY || "";
    const given = String(req.headers["x-admin-key"] || "");
    const ok = key.length >= 16 && given.length === key.length && require("crypto").timingSafeEqual(Buffer.from(given), Buffer.from(key));
    if (!ok) return send(res, 403, {error: "Admin access is closed."});
    if (!db()) return send(res, 503, {error: "Database is not connected."});
    await ensureSchema();
    if (req.method === "GET") return send(res, 200, await status());
    if (req.method !== "POST") return send(res, 405, {error: "method"});
    if (limited(req, "admin", 80)) return send(res, 429, {error: "Too many requests."});
    const b = await body(req), step = String(b.step || ""), offset = Math.max(0, Number(b.offset) || 0);

    if (step === "materialize") {
      const r = await db().query("select user_id, data from user_state");
      for (const row of r.rows) await materialize(row.user_id, row.data);
      return send(res, 200, {done: true, users: r.rowCount});
    }

    const client = await db().connect();
    let out;
    try {
      await client.query("begin");
      if (step === "reference") {
        const unis = readJson("universities.json") || [];
        const seen = new Map([["UK", "United Kingdom"]]);
        for (const [, cc, country] of unis) { const c = cc === "GB" ? "UK" : cc; if (c && !seen.has(c)) seen.set(c, country); }
        await insertMany(client, "insert into countries (code, name, region) values {values} on conflict (code) do update set name = excluded.name, region = excluded.region",
          [...seen].map(([c, n]) => [c, n, region(c)]));
        await insertMany(client, "insert into subjects (code, name) values {values} on conflict (code) do update set name = excluded.name", Object.entries(SUBJECTS));
        const sch = readJson("data/scholarships.json") || [];
        for (const s of sch) {
          await client.query(`insert into scholarships (id, name, covers, full_funding, open_to_russia_residents, notes, official_url) values ($1,$2,$3,$4,$5,$6,$7)
            on conflict (id) do update set name=excluded.name, covers=excluded.covers, full_funding=excluded.full_funding,
              open_to_russia_residents=excluded.open_to_russia_residents, notes=excluded.notes, official_url=excluded.official_url`,
            [s.id, s.name, s.covers, Boolean(s.full), Boolean(s.residentRU), ((s.russia || "") + " " + (s.when || "")).trim(), s.url]);
          for (const c of s.where || []) for (const cc of c === "EU" ? EU : [c])
            await client.query("insert into scholarship_countries values ($1,$2) on conflict do nothing", [s.id, cc]);
        }
        out = {done: true, countries: seen.size, subjects: Object.keys(SUBJECTS).length, scholarships: sch.length};
      } else if (step === "universities") {
        const all = readJson("universities.json") || [];
        const part = all.slice(offset, offset + CHUNK).map(([name, cc, , web]) => [name, cc === "GB" ? "UK" : cc, web || null]);
        await insertMany(client, "insert into universities (name, country_code, website) values {values} on conflict (name, country_code) do update set website = coalesce(universities.website, excluded.website)", part);
        const next = offset + part.length; out = {done: next >= all.length, next, total: all.length};
      } else if (step === "catalogue" || step === "dataset") {
        const all = readJson(step === "catalogue" ? "data/catalogue.json" : "data/programmes-dataset.json") || [];
        const part = all.slice(offset, offset + (step === "catalogue" ? 100 : 300));
        await upsertProgrammes(client, part, step === "catalogue" ? "curated" : "dataset", readJson("data/rankings.json") || {});
        const next = offset + part.length; out = {done: next >= all.length, next, total: all.length};
      } else if (step === "demo") {
        const users = readJson("data/demo-users.json") || [];
        let created = 0;
        for (const u of users) {
          let id = (await client.query("select id from users where email = $1", [u.email])).rows[0]?.id;
          if (!id) {
            id = (await client.query("insert into users (email, name, pass_hash, plan, email_verified) values ($1,$2,$3,$4,true) returning id",
              [u.email, u.name, hashPassword(u.password), u.plan || "free"])).rows[0].id;
            created++;
          }
          // demo accounts are reset to their prepared state each time this step runs
          await client.query("insert into user_state (user_id, data) values ($1,$2::jsonb) on conflict (user_id) do update set data = excluded.data, updated_at = now()", [id, JSON.stringify(u.state || {})]);
        }
        out = {done: true, created, total: users.length};
      } else {
        await client.query("rollback");
        return send(res, 400, {error: "Unknown step."});
      }
      await client.query("commit");
    } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
    finally { client.release(); }
    return send(res, 200, out);
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error.", detail: String(e.message || e).slice(0, 300)});
  }
};
