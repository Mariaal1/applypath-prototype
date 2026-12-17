// GET  /api/auth            -> {backend, db, user}
// POST /api/auth {action: "signup"|"login"|"logout", email, password, name}
const {db, ensureSchema, hashPassword, checkPassword, setSession, clearSession, currentUser, body, send, limited} = require("./_lib");

const validEmail = e => /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(e);

module.exports = async (req, res) => {
  try {
    if (!db()) return send(res, 200, {backend: true, db: false, user: null});
    await ensureSchema();
    if (req.method === "GET") return send(res, 200, {backend: true, db: true, user: await currentUser(req)});
    if (req.method !== "POST") return send(res, 405, {error: "method"});
    const b = await body(req);
    const action = String(b.action || "");
    if (action === "logout") { clearSession(res); return send(res, 200, {ok: true}); }
    if (limited(req, "auth", 10)) return send(res, 429, {error: "Too many attempts. Wait a minute and try again."});
    const email = String(b.email || "").trim().toLowerCase(), password = String(b.password || "");
    if (!validEmail(email)) return send(res, 400, {error: "Enter a valid email address."});
    if (action === "signup") {
      if (password.length < 8) return send(res, 400, {error: "Use at least 8 characters for the password."});
      const name = String(b.name || "").trim().slice(0, 80);
      const exists = await db().query("select 1 from users where email = $1", [email]);
      if (exists.rowCount) return send(res, 409, {error: "An account with this email already exists. Sign in instead."});
      const r = await db().query("insert into users (email, name, pass_hash, last_login) values ($1, $2, $3, now()) returning id, email, name, plan, created_at",
        [email, name, hashPassword(password)]);
      setSession(res, req, r.rows[0].id);
      return send(res, 201, {user: r.rows[0]});
    }
    if (action === "login") {
      const r = await db().query("select id, email, name, plan, created_at, pass_hash from users where email = $1", [email]);
      const u = r.rows[0];
      if (!u || !checkPassword(password, u.pass_hash)) return send(res, 401, {error: "Wrong email or password."});
      await db().query("update users set last_login = now() where id = $1", [u.id]);
      delete u.pass_hash;
      setSession(res, req, u.id);
      return send(res, 200, {user: u});
    }
    return send(res, 400, {error: "Unknown action."});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error. Try again."});
  }
};
