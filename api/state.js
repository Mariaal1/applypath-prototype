// GET /api/state -> {data, updated_at}   PUT /api/state {data, plan?}
// Stores the signed-in user's whole planner state (profile, shortlist, plan, drafts, letters…) as JSON.
const {db, ensureSchema, currentUser, body, send, materialize} = require("./_lib");

const MAX = 1_500_000;

module.exports = async (req, res) => {
  try {
    if (!db()) return send(res, 503, {error: "Database is not connected."});
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return send(res, 401, {error: "Sign in first."});
    if (req.method === "GET") {
      const r = await db().query("select data, updated_at from user_state where user_id = $1", [user.id]);
      return send(res, 200, {user, data: r.rows[0]?.data || null, updated_at: r.rows[0]?.updated_at || null});
    }
    if (req.method === "PUT") {
      const b = await body(req);
      const data = b.data && typeof b.data === "object" ? b.data : null;
      if (!data) return send(res, 400, {error: "No data."});
      const json = JSON.stringify(data);
      if (json.length > MAX) return send(res, 413, {error: "State too large."});
      await db().query(`insert into user_state (user_id, data, updated_at) values ($1, $2::jsonb, now())
        on conflict (user_id) do update set data = excluded.data, updated_at = now()`, [user.id, json]);
      try { await materialize(user.id, data); } catch (e) { console.error("materialize", e); }
      if (["free", "plus"].includes(b.plan) && b.plan !== user.plan) await db().query("update users set plan = $1 where id = $2", [b.plan, user.id]);
      return send(res, 200, {ok: true});
    }
    return send(res, 405, {error: "method"});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error."});
  }
};
