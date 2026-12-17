// GET  /api/admin  -> database status (row counts, seed progress)
// POST /api/admin {step: "universities"|"catalogue"|"demo"|"dataset", offset} -> loads seed data in chunks.
// Seeding only adds missing rows, so running it twice is harmless.
const fs = require("fs");
const path = require("path");
const {db, ensureSchema, hashPassword, body, send, limited, materialize} = require("./_lib");

const root = path.join(__dirname, "..");
const readJson = f => { const p = path.join(root, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null; };
const CHUNK = 2000;

async function counts() {
  const q = async t => (await db().query("select count(*)::int n from " + t)).rows[0].n;
  return {users: await q("users"), universities: await q("universities"),
    programmes: await q("programmes"), curated: (await db().query("select count(*)::int n from programmes where origin='curated'")).rows[0].n,
    dataset: (await db().query("select count(*)::int n from programmes where origin='dataset'")).rows[0].n};
}

async function insertMany(sql, cols, rows) {
  if (!rows.length) return 0;
  const args = [], values = rows.map(r => "(" + r.map(v => { args.push(v); return "$" + args.length; }).join(",") + ")");
  const r = await db().query(sql.replace("{values}", values.join(",")), args);
  return r.rowCount;
}

module.exports = async (req, res) => {
  try {
    if (!db()) return send(res, 503, {error: "Database is not connected."});
    await ensureSchema();
    if (req.method === "GET") return send(res, 200, await counts());
    if (req.method !== "POST") return send(res, 405, {error: "method"});
    if (limited(req, "admin", 60)) return send(res, 429, {error: "Too many requests."});
    const b = await body(req), step = String(b.step || ""), offset = Math.max(0, Number(b.offset) || 0);

    if (step === "universities") {
      const all = readJson("universities.json") || [];
      if (offset === 0 && (await counts()).universities >= all.length) return send(res, 200, {done: true, total: all.length});
      const part = all.slice(offset, offset + CHUNK).map(([name, cc, country, web]) => [name, cc === "GB" ? "UK" : cc, country, web || ""]);
      await insertMany("insert into universities (name, country_code, country, web) values {values} on conflict do nothing", 4, part);
      const next = offset + part.length;
      return send(res, 200, {done: next >= all.length, next, total: all.length});
    }
    if (step === "catalogue" || step === "dataset") {
      const file = step === "catalogue" ? "data/catalogue.json" : "data/programmes-dataset.json";
      const all = readJson(file) || [];
      const part = all.slice(offset, offset + CHUNK).map(p => [p.id, p.school, p.degree, p.country || "", p.countryName || "", p.city || "", p.track || "",
        p.subject || "", p.tuitionEur ?? null, p.tuitionText || null, p.duration || null, p.language || null, p.source || "", step === "catalogue" ? "curated" : "dataset",
        JSON.stringify({academics: p.academics || null, gre: p.gre || null, english: p.english || null, documents: p.documents || null,
          dates: p.dates || [], cycle: p.cycle || "Check intake", checked: p.checked || null})]);
      await insertMany(`insert into programmes (id, university, title, country_code, country, city, track, subject, tuition_eur, tuition_text, duration, language, source, origin, data)
        values {values} on conflict (id) do update set data = excluded.data, tuition_eur = excluded.tuition_eur, tuition_text = excluded.tuition_text`, 15, part);
      const next = offset + part.length;
      return send(res, 200, {done: next >= all.length, next, total: all.length});
    }
    if (step === "demo") {
      const users = readJson("data/demo-users.json") || [];
      let created = 0;
      for (const u of users) {
        const ex = await db().query("select id from users where email = $1", [u.email]);
        let id = ex.rows[0]?.id;
        if (!id) {
          id = (await db().query("insert into users (email, name, pass_hash, plan) values ($1,$2,$3,$4) returning id",
            [u.email, u.name, hashPassword(u.password), u.plan || "free"])).rows[0].id;
          created++;
        }
        await db().query(`insert into user_state (user_id, data) values ($1, $2::jsonb) on conflict (user_id) do nothing`, [id, JSON.stringify(u.state || {})]);
        const st = await db().query("select data from user_state where user_id = $1", [id]);
        await materialize(id, st.rows[0].data);
      }
      return send(res, 200, {done: true, created, total: users.length});
    }
    if (step === "materialize") {
      const r = await db().query("select user_id, data from user_state");
      for (const row of r.rows) await materialize(row.user_id, row.data);
      return send(res, 200, {done: true, users: r.rowCount});
    }
    return send(res, 400, {error: "Unknown step."});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error.", detail: String(e.message || e).slice(0, 200)});
  }
};
