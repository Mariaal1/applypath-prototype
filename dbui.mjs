// UI for the server: account sign-in and sign-up.
import * as server from "./server.mjs?v=p19";
import {saveAccount, account, providers, guessProvider} from "./inbox.mjs?v=p16";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

// ---------- account ----------
export function mountServerAccount(root, {onChange, onPlans, planLabel}) {
  // modes: login | signup | verify | forgot | reset
  let mode = "login", msg = "", note = "", typed = {name: "", email: ""};
  const field = (name, label, type, extra = "") => '<label>' + label + '<input name="' + name + '" type="' + type + '" ' + extra + '></label>';
  const draw = () => {
    const u = server.user();
    if (u && !u.email_verified && mode !== "verify") mode = "verify";
    if (u && u.email_verified) {
      const a = account();
      root.innerHTML = '<h2 class="acc-title">Your account</h2>' +
        '<div class="account-card"><div><strong>' + esc(u.name || "Your account") + '</strong><br>' + esc(u.email) + ' <span class="verified">✓ confirmed</span></div></div>' +
        '<p class="acc-plan">Plan: <strong>' + esc(planLabel()) + '</strong> <button type="button" class="text-link" id="acc-plans">See plans</button></p>' +
        '<p class="hint" id="sync-note">Your profile, shortlist, plans, drafts and letters are saved to your account.</p>' +
        '<label class="acc-mail">Letters open in<select id="acc-provider">' + Object.entries(providers).map(([k, v]) => '<option value="' + k + '"' + ((a.provider || guessProvider(u.email)) === k ? " selected" : "") + '>' + (k === "app" ? "Mail app on this device" : v.name) + '</option>').join("") + '</select></label>' +
        '<div class="acc-links"><button type="button" class="secondary" data-stage="profile" data-close-account>My profile and preferences</button>' +
        '<button type="button" class="secondary" data-stage="inbox" data-close-account>Letters to universities</button>' +
        '<button type="button" class="text-link" id="acc-logout">Sign out</button></div>';
      return;
    }
    const titles = {login: "Sign in", signup: "Create your account", verify: "Confirm your email", forgot: "Reset your password", reset: "Set a new password"};
    const intro = {login: "Your applications are saved to your account and open on any device.",
      signup: "Free. Keeps your profile, shortlist, statements and letters safe on any device.",
      verify: server.emailMode() === "unavailable" ? "Email delivery is unavailable. You can still use your account and save your work." :
        "We sent a 6-digit code to " + (u?.email || typed.email) + ". Enter it to finish creating your account.",
      forgot: "Enter your email and we’ll send you a code to set a new password.",
      reset: "Enter the code from the email and your new password."};
    let fields = "";
    if (mode === "signup") fields = field("name", "Full name", "text", 'maxlength="80" autocomplete="name" value="' + esc(typed.name) + '"');
    if (["login", "signup", "forgot", "reset"].includes(mode)) fields += field("email", "Email", "email", 'maxlength="120" autocomplete="email" required value="' + esc(typed.email) + '"' + (mode === "reset" ? " readonly" : ""));
    if (["verify", "reset"].includes(mode)) fields += field("code", "6-digit code", "text", 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required');
    if (mode === "login") fields += field("password", "Password", "password", 'autocomplete="current-password" required');
    if (mode === "signup" || mode === "reset") fields += field("password", (mode === "reset" ? "New password" : "Password") + ' <small>at least 8 characters</small>', "password", 'minlength="8" autocomplete="new-password" required');
    const submit = {login: "Sign in", signup: "Create account", verify: "Confirm email", forgot: "Send code", reset: "Save new password"}[mode];
    const links = mode === "login" ? '<button type="button" class="text-link" data-mode="signup">New here? Create an account</button><button type="button" class="text-link" data-mode="forgot">Forgot password?</button>'
      : mode === "signup" ? '<button type="button" class="text-link" data-mode="login">Have an account? Sign in</button>'
      : mode === "verify" ? '<button type="button" class="text-link" id="auth-resend">Send a new code</button><button type="button" class="text-link" id="acc-logout">Use another email</button>'
      : '<button type="button" class="text-link" data-mode="login">Back to sign in</button>';
    root.innerHTML = '<h2 class="acc-title">' + titles[mode] + '</h2><p class="hint">' + esc(intro[mode]) + '</p>' +
      (note ? '<p class="demo-code" role="status">' + note + '</p>' : '') +
      '<form id="auth-form" class="auth-form">' + fields + '<p class="hint auth-msg" role="status">' + esc(msg) + '</p>' +
      '<div class="actions"><button type="submit" class="primary">' + submit + '</button></div><div class="auth-links">' + links + '</div></form>';
  };
  const showDelivery = out => {
    note = out.delivery === "failed" ? "We could not send the email. Try “Send a new code” in a minute." : "";
  };
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.mode) { mode = b.dataset.mode; msg = ""; note = ""; draw(); root.querySelector("input")?.focus(); }
    if (b.id === "acc-plans") onPlans();
    if (b.id === "acc-logout") { await server.logout(); location.reload(); }
    if (b.id === "auth-resend") {
      try { const out = await server.resend(); showDelivery(out); msg = out.delivery === "email" ? "A new code is on its way." : ""; } catch (err) { msg = err.message; }
      draw();
    }
  };
  root.onchange = e => {
    if (e.target.id !== "acc-provider") return;
    const cur = JSON.parse(localStorage.getItem("applypath.account.v1") || "{}"); cur.provider = e.target.value;
    localStorage.setItem("applypath.account.v1", JSON.stringify(cur));
  };
  root.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), btn = e.target.querySelector("button[type=submit]");
    typed = {name: String(f.get("name") || typed.name), email: String(f.get("email") || typed.email)};
    btn.disabled = true; root.querySelector(".auth-msg").textContent = "One moment…";
    try {
      if (mode === "signup") {
        const out = await server.signup(String(f.get("name") || ""), typed.email, String(f.get("password")));
        saveAccount(out.user.name, out.user.email); showDelivery(out); mode = "verify"; msg = "";
      } else if (mode === "login") {
        const out = await server.login(typed.email, String(f.get("password")));
        if (out.reload) { location.reload(); return; }
        saveAccount(out.user.name, out.user.email); msg = ""; note = "";
        if (out.needsVerification) mode = "verify";
      } else if (mode === "verify") {
        await server.verify(String(f.get("code"))); msg = ""; note = ""; onChange?.("verified");
      } else if (mode === "forgot") {
        const out = await server.forgot(typed.email); showDelivery(out); mode = "reset";
        msg = out.delivery === "email" ? "If an account exists for this email, a code is on its way." : "";
      } else if (mode === "reset") {
        const out = await server.reset(typed.email, String(f.get("code")), String(f.get("password")));
        if (out.reload) { location.reload(); return; }
        saveAccount(out.user.name, out.user.email); msg = ""; note = "";
      }
      draw(); onChange?.("signed-in");
    } catch (err) { msg = err.message; draw(); }
  };
  root.renderAccount = draw;
  draw();
}
