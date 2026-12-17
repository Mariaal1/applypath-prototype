// GET  /api/programmes?q=&countries=UK,DE&tracks=data,computing&maxTuition=0&feeUnknown=1&origin=&notOrigin=curated&limit=20&offset=0
// POST /api/programmes  (signed in) — save a programme found by AI search so everyone can find it later.
const {db, ensureSchema, currentUser, body, send, limited} = require("./_lib");

const list = v => String(v || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 40);
const SUBJECTS = ["quant", "finance", "econ", "data", "computing", "management", "marketing", "policy", "other"];

const SELECT = `select p.*, u.name as school, u.country_code, c.name as country_name, u.qs_rank, u.ft_mif_rank,
  (select json_agg(json_build_object('kind', r.kind, 'description', r.description)) from programme_requirements r where r.programme_id = p.id) as reqs,
  (select json_agg(json_build_array(d.deadline::text, d.label) order by d.deadline) from programme_deadlines d where d.programme_id = p.id) as dates
  from programmes p join universities u on u.id = p.university_id left join countries c on c.code = u.country_code`;

function toRecord(r) {
  const req = Object.fromEntries((r.reqs || []).map(x => [x.kind, x.description]));
  return {id: r.id, school: r.school, degree: r.title, country: (r.country_code || "").trim(), countryName: r.country_name || r.country_code || "",
    city: r.city || r.country_name || "", track: r.subject_code || "other",
    tuitionEur: r.tuition_eur_year === null ? null : Number(r.tuition_eur_year), tuitionText: r.tuition_note || null,
    duration: r.duration || null, language: r.language || null, source: r.official_url || "", origin: r.origin,
    academics: req.academic || null, gre: req.gre_gmat || null, english: req.english || null, documents: req.documents || null,
    dates: r.dates || [], cycle: r.intake || "Check intake", scheduleSource: r.official_url || "", checked: r.verified_on || null,
    qsRank: r.qs_rank, ftRank: r.ft_mif_rank};
}

module.exports = async (req, res) => {
  try {
    if (!db()) return send(res, 503, {error: "Database is not connected."});
    await ensureSchema();
    if (req.method === "GET") {
      const u = new URL(req.url, "http://x");
      const q = (u.searchParams.get("q") || "").trim().slice(0, 80);
      const countries = list(u.searchParams.get("countries")).map(s => s.toUpperCase());
      const tracks = list(u.searchParams.get("tracks"));
      const maxT = u.searchParams.get("maxTuition");
      const origin = u.searchParams.get("origin");
      const limit = Math.min(50, Math.max(1, Number(u.searchParams.get("limit")) || 20));
      const offset = Math.max(0, Number(u.searchParams.get("offset")) || 0);
      const where = [], args = [];
      if (q) { args.push("%" + q.toLowerCase() + "%"); where.push("(lower(p.title) like $" + args.length + " or lower(u.name) like $" + args.length + ")"); }
      if (countries.length) { args.push(countries); where.push("u.country_code = any($" + args.length + ")"); }
      if (tracks.length) { args.push(tracks); where.push("p.subject_code = any($" + args.length + ")"); }
      const feeUnknown = u.searchParams.get("feeUnknown") === "1";
      if (maxT !== null && maxT !== "" && !isNaN(Number(maxT))) { args.push(Number(maxT)); where.push("(" + (feeUnknown ? "p.tuition_eur_year is null or " : "p.tuition_eur_year is not null and ") + "p.tuition_eur_year <= $" + args.length + ")"); }
      if (origin) { args.push(origin); where.push("p.origin = $" + args.length); }
      const notOrigin = u.searchParams.get("notOrigin");
      if (notOrigin) { args.push(notOrigin); where.push("p.origin <> $" + args.length); }
      const w = where.length ? " where " + where.join(" and ") : "";
      const total = await db().query("select count(*)::int as n from programmes p join universities u on u.id = p.university_id" + w, args);
      args.push(limit, offset);
      const rows = await db().query(SELECT + w + " order by (p.origin = 'curated') desc, u.qs_rank asc nulls last, p.tuition_eur_year asc nulls last, p.title limit $" + (args.length - 1) + " offset $" + args.length, args);
      return send(res, 200, {total: total.rows[0].n, items: rows.rows.map(toRecord)});
    }
    if (req.method === "POST") {
      const user = await currentUser(req);
      if (!user) return send(res, 401, {error: "Sign in first."});
      if (limited(req, "prog", 30)) return send(res, 429, {error: "Too many requests."});
      const p = (await body(req)).programme || {};
      if (!p.school || !p.degree) return send(res, 400, {error: "Missing fields."});
      const clean = x => typeof x === "string" && x.trim() ? x.trim().slice(0, 500) : null;
      const id = "u-" + String(p.school + "-" + p.degree).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
      const cc = String(p.country || "").toUpperCase().slice(0, 2) || null;
      const client = await db().connect();
      try {
        await client.query("begin");
        if (cc) await client.query("insert into countries (code, name) values ($1,$2) on conflict do nothing", [cc, clean(p.countryName) || cc]);
        const un = await client.query(`insert into universities (name, country_code) values ($1,$2)
          on conflict (name, country_code) do update set name = excluded.name returning id`, [clean(p.school), cc]);
        const ins = await client.query(`insert into programmes (id, university_id, title, subject_code, city, official_url, intake, origin, verified_on, added_by)
          values ($1,$2,$3,$4,$5,$6,$7,'user',$8,$9) on conflict (id) do nothing returning id`,
          [id, un.rows[0].id, clean(p.degree), SUBJECTS.includes(p.track) ? p.track : "other", clean(p.city),
           /^https:\/\//.test(p.source || "") ? p.source.slice(0, 500) : null, clean(p.cycle), /^\d{4}-\d{2}-\d{2}$/.test(p.checked || "") ? p.checked : null, user.id]);
        if (ins.rowCount) {
          for (const [kind, text] of [["academic", p.academics], ["gre_gmat", p.gre], ["english", p.english], ["documents", p.documents]])
            if (clean(text)) await client.query("insert into programme_requirements (programme_id, kind, description) values ($1,$2,$3) on conflict do nothing", [id, kind, clean(text)]);
          for (const d of Array.isArray(p.dates) ? p.dates.slice(0, 6) : [])
            if (/^\d{4}-\d{2}-\d{2}$/.test(d?.[0] || "")) await client.query("insert into programme_deadlines (programme_id, deadline, label) values ($1,$2,$3) on conflict do nothing", [id, d[0], String(d[1] || "Deadline").slice(0, 80)]);
        }
        await client.query("commit");
      } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
      finally { client.release(); }
      return send(res, 201, {id});
    }
    return send(res, 405, {error: "method"});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error."});
  }
};
