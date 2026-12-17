// GET  /api/auth -> {backend, db, user, email}
// POST /api/auth {action, …}
//   signup {name, email, password}  -> creates the account, emails a 6-digit code
//   verify {code}                    -> confirms the email of the signed-in user
//   resend                           -> new code for the signed-in user
//   login  {email, password}
//   forgot {email}                   -> emails a reset code
//   reset  {email, code, password}   -> sets a new password and signs in
//   upgrade                          -> Plus for one admission cycle (12 months); needs a confirmed email; demo payment
//   calendar                         -> {url} of the user's calendar subscription feed (creates the secret token once)
//   logout
const {db, ensureSchema, hashPassword, checkPassword, setSession, clearSession, currentUser, body, send, limited,
  issueCode, checkCode, sendCodeEmail} = require("./_lib");

const validEmail = e => /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(e);
const publicUser = u => u && ({id: u.id, email: u.email, name: u.name, plan: u.plan, plan_until: u.plan_until || null, email_verified: u.email_verified, created_at: u.created_at});
const emailMode = () => process.env.RESEND_API_KEY ? "email" : "unavailable";

async function deliver(user, purpose) {
  if (emailMode() !== "email") return {delivery: "unavailable"};
  const code = await issueCode(user.id, purpose);
  let via;
  try { via = await sendCodeEmail(user.email, code, purpose); }
  catch (e) { console.error(e); return {delivery: "failed"}; }
  return {delivery: via === "email" ? "email" : "unavailable"};
}

module.exports = async (req, res) => {
  try {
    if (!db()) return send(res, 200, {backend: true, db: false, user: null});
    await ensureSchema();
    if (req.method === "GET") return send(res, 200, {backend: true, db: true, email: emailMode(), user: publicUser(await currentUser(req))});
    if (req.method !== "POST") return send(res, 405, {error: "method"});
    const b = await body(req);
    const action = String(b.action || "");
    if (action === "logout") { clearSession(res); return send(res, 200, {ok: true}); }
    if (limited(req, "auth", 15)) return send(res, 429, {error: "Too many attempts. Wait a minute and try again."});

    if (action === "calendar") {
      const u = await currentUser(req);
      if (!u) return send(res, 401, {error: "Sign in first."});
      let tok = (await db().query("select calendar_token from users where id = $1", [u.id])).rows[0]?.calendar_token;
      if (!tok) {
        tok = require("crypto").randomBytes(24).toString("base64url");
        await db().query("update users set calendar_token = $2 where id = $1", [u.id, tok]);
      }
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
      return send(res, 200, {url: "https://" + host + "/api/calendar?t=" + tok});
    }
    if (action === "upgrade") {
      const u = await currentUser(req);
      if (!u) return send(res, 401, {error: "Create an account or sign in first."});
      // Confirmation is required only when the site can send emails; otherwise it would block everyone.
      if (!u.email_verified && emailMode() === "email") return send(res, 403, {error: "Confirm your email first.", needsVerification: true});
      if (u.plan !== "free") return send(res, 200, {user: publicUser(u)});
      // Prototype: the payment is simulated. A real payment provider would call this only after a confirmed charge.
      await db().query("update subscriptions set ends_on = current_date where user_id = $1 and ends_on is null", [u.id]);
      await db().query("insert into subscriptions (user_id, plan, started_on, ends_on, payment_ref) values ($1, 'plus', current_date, current_date + interval '12 months', 'demo-no-charge')", [u.id]);
      await db().query("update users set plan = 'plus', plan_until = current_date + interval '12 months' where id = $1", [u.id]);
      return send(res, 200, {user: publicUser(await currentUser(req))});
    }
    if (["forgot", "reset", "verify", "resend"].includes(action) && emailMode() !== "email") {
      return send(res, 503, {error: "Email delivery is unavailable. You can still sign in with your password."});
    }

    if (action === "verify" || action === "resend") {
      const u = await currentUser(req);
      if (!u) return send(res, 401, {error: "Sign in first."});
      if (u.email_verified) return send(res, 200, {user: publicUser(u)});
      if (action === "resend") {
        if (limited(req, "resend", 2)) return send(res, 429, {error: "Wait a minute before asking for another code."});
        return send(res, 200, await deliver(u, "verify"));
      }
      const r = await checkCode(u.id, "verify", b.code || "");
      if (r !== "ok") return send(res, 400, {error: r === "wrong" ? "Wrong code. Check the email and try again." : r === "locked" ? "Too many wrong codes. Ask for a new one." : "The code has expired. Ask for a new one."});
      await db().query("update users set email_verified = true where id = $1", [u.id]);
      return send(res, 200, {user: publicUser({...u, email_verified: true})});
    }

    const email = String(b.email || "").trim().toLowerCase(), password = String(b.password || "");
    if (!validEmail(email)) return send(res, 400, {error: "Enter a valid email address."});

    if (action === "signup") {
      if (password.length < 8) return send(res, 400, {error: "Use at least 8 characters for the password."});
      const name = String(b.name || "").trim().slice(0, 80);
      const exists = await db().query("select 1 from users where email = $1", [email]);
      if (exists.rowCount) return send(res, 409, {error: "An account with this email already exists. Sign in instead."});
      const r = await db().query("insert into users (email, name, pass_hash, last_login) values ($1,$2,$3, now()) returning *", [email, name, hashPassword(password)]);
      setSession(res, req, r.rows[0].id);
      return send(res, 201, {user: publicUser(r.rows[0]), needsVerification: true, ...(await deliver(r.rows[0], "verify"))});
    }
    if (action === "login") {
      const r = await db().query("select * from users where email = $1", [email]);
      const u = r.rows[0];
      if (!u || !checkPassword(password, u.pass_hash)) return send(res, 401, {error: "Wrong email or password."});
      await db().query("update users set last_login = now() where id = $1", [u.id]);
      setSession(res, req, u.id);
      return send(res, 200, {user: publicUser(u), needsVerification: !u.email_verified});
    }
    if (action === "forgot") {
      const u = (await db().query("select * from users where email = $1", [email])).rows[0];
      // Same answer whether or not the account exists, so emails cannot be probed.
      if (u) await deliver(u, "reset");
      return send(res, 200, {delivery: "email"});
    }
    if (action === "reset") {
      if (password.length < 8) return send(res, 400, {error: "Use at least 8 characters for the new password."});
      const u = (await db().query("select * from users where email = $1", [email])).rows[0];
      if (!u) return send(res, 400, {error: "Wrong or expired code."});
      const r = await checkCode(u.id, "reset", b.code || "");
      if (r !== "ok") return send(res, 400, {error: r === "locked" ? "Too many wrong codes. Ask for a new one." : "Wrong or expired code."});
      await db().query("update users set pass_hash = $2, email_verified = true, last_login = now() where id = $1", [u.id, hashPassword(password)]);
      setSession(res, req, u.id);
      return send(res, 200, {user: publicUser({...u, email_verified: true})});
    }
    return send(res, 400, {error: "Unknown action."});
  } catch (e) {
    console.error(e);
    return send(res, 500, {error: "Server error. Try again."});
  }
};
