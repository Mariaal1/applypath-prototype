// GET  /api/programmes?q=&countries=UK,DE&tracks=data,computing&maxTuition=0&origin=&limit=20&offset=0
// POST /api/programmes  (signed in) — save a programme found by AI search so everyone can find it later.
const {db, ensureSchema, currentUser, body, send, limited} = require("./_lib");

const list = v => String(v || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 40);

function toRecord(r) {
  const d = r.data || {};
  return {id: r.id, school: r.university, degree: r.title, country: r.country_code, countryName: r.country, city: r.city || r.country,
    track: r.track || "other", subject: r.subject || "", tuitionEur: r.tuition_eur === null ? null : Number(r.tuition_eur), tuitionText: r.tuition_text || null,
    duration: r.duration || null, language: r.language || null, source: r.source || "", origin: r.origin,
    academics: d.academics || null, gre: d.gre || null, english: d.english || null, documents: d.documents || null,
    dates: d.dates || [], cycle: d.cycle || "Check intake", scheduleSource: r.source || "", checked: d.checked || null};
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
      if (q) { args.push("%" + q.toLowerCase() + "%"); where.push("(lower(title) like $" + args.length + " or lower(university) like $" + args.length + " or lower(subject) like $" + args.length + ")"); }
      if (countries.length) { args.push(countries); where.push("country_code = any($" + args.length + ")"); }
      if (tracks.length) { args.push(tracks); where.push("track = any($" + args.length + ")"); }
      if (maxT !== null && maxT !== "" && !isNaN(Number(maxT))) { args.push(Number(maxT)); where.push("tuition_eur is not null and tuition_eur <= $" + args.length); }
      if (origin) { args.push(origin); where.push("origin = $" + args.length); }
      const w = where.length ? " where " + where.join(" and ") : "";
      const total = await db().query("select count(*)::int as n from programmes" + w, args);
      args.push(limit, offset);
      const rows = await db().query("select * from programmes" + w +
        " order by (origin = 'curated') desc, tuition_eur asc nulls last, title limit $" + (args.length - 1) + " offset $" + args.length, args);
      return send(res, 200, {total: total.rows[0].n, items: rows.rows.map(toRecord)});
    }
    if (req.method === "POST") {
      const user = await currentUser(req);
      if (!user) return send(res, 401, {error: "Sign in first."});
      if (limited(req, "prog", 30)) return send(res, 429, {error: "Too many requests."});
      const p = (await body(req)).programme || {};
      if (!p.school || !p.degree) return send(res, 400, {error: "Missing fields."});
      const id = "u-" + String(p.school + "-" + p.degree).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
      const clean = x => typeof x === "string" ? x.slice(0, 500) : null;
      await db().query(`insert into programmes (id, university, title, country_code, country, city, track, source, origin, data)
        values ($1,$2,$3,$4,$5,$6,$7,$8,'user',$9::jsonb) on conflict (id) do nothing`,
        [id, clean(p.school), clean(p.degree), String(p.country || "").slice(0, 3), clean(p.countryName) || "", clean(p.city) || "", clean(p.track) || "",
          /^https:\/\//.test(p.source || "") ? p.source.slice(0, 500) : "",
          JSON.stringify({academics: clean(p.academics), gre: clean(p.gre), english: clean(p.english), documents: clean(p.documents), dates: Array.isArray(p.dates) ? p.dates.slice(0, 6) : [], cycle: clean(p.cycle), checked: clean(p.checked), addedBy: user.id})]);
      return send(res, 201, {id});
    }
    return send(res, 405, {error: "method"});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error."});
  }
};
