// Free vs paid plans (prototype: no real payment). Prices are the author's hypothesis, not tested willingness to pay.
const KEY = "applypath.plan.v1";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

export const FREE_PROGRAMMES = 2, FREE_DRAFTS = 1;

export const PLANS = [
  {id: "free", name: "Free", price: "0 ₽", per: "forever",
    items: ["Profile, matches, admission chances and rankings", "Exam guide and scholarship list", "Full plan for 2 programmes", "1 statement or motivation letter with AI", "Letters to 2 universities"]},
  {id: "plus", name: "Plus", price: "10 000 ₽", per: "per admission cycle", best: true,
    items: ["Unlimited programmes on the shortlist", "Statement and letter for every programme, unlimited revisions", "Unlimited AI searches for programmes, fees and funding", "Letters to every university with reply summaries", "Deadline reminders by email"]},
  {id: "mentor", name: "Plus + Mentor", price: "30 000 ₽", per: "per admission cycle", soon: true,
    items: ["Everything in Plus", "Human expert review of your CV and statements", "One 45-minute strategy call", "Priority on the strongest AI model"]}
];

// On the website the server decides the plan (useServerPlan); the browser copy is only used where there is no backend (claude.ai demo).
let serverPlan = null;
export function useServerPlan(p) { serverPlan = p ? (p === "free" ? "free" : "plus") : null; }
export const plan = () => serverPlan ?? (read().plan || "free");
export const isPaid = () => plan() !== "free";
export function setPlan(id) { write({...read(), plan: id, since: new Date().toISOString().slice(0, 10)}); }
export function canShortlist(count) { return isPaid() || count < FREE_PROGRAMMES; }
export function canWrite(programmeId) {
  if (isPaid()) return true;
  const done = read().drafts || [];
  return done.includes(programmeId) || done.length < FREE_DRAFTS;
}
export function markWritten(programmeId) {
  const s = read(); const d = new Set(s.drafts || []); d.add(programmeId); write({...s, drafts: [...d]});
}
export function usage(shortlistCount) {
  const s = read();
  return {plan: plan(), programmes: shortlistCount, drafts: (s.drafts || []).length};
}

// Paywall / plans dialog. ctx: {reason, account(), saveAccount(name,email), onUpgrade()}
export function openPlans(ctx = {}) {
  let dlg = document.getElementById("plans-dialog");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "plans-dialog"; dlg.className = "plans-dialog"; document.body.append(dlg); }
  const acc = ctx.account?.() || {};
  const current = plan();
  const draw = (step = "plans", msg = "") => {
    dlg.innerHTML = '<button type="button" class="plans-close" aria-label="Close">×</button>' +
      (step === "plans"
        ? (ctx.reason ? '<p class="plans-reason">' + esc(ctx.reason) + '</p>' : '') +
          '<h2>Choose your plan</h2><p class="hint">Pay once for the whole admission cycle, not per month. Prototype: no real payment is taken.</p>' +
          '<div class="plans">' + PLANS.map(p => '<article class="plan' + (p.best ? " plan-best" : "") + (p.id === current ? " plan-current" : "") + '">' +
            (p.best ? '<span class="plan-tag">Most popular</span>' : p.soon ? '<span class="plan-tag plan-soon">Coming later</span>' : '') +
            '<h3>' + esc(p.name) + '</h3><p class="plan-price"><strong>' + esc(p.price) + '</strong> <span>' + esc(p.per) + '</span></p><ul>' +
            p.items.map(i => '<li>' + esc(i) + '</li>').join("") + '</ul>' +
            (p.id === current ? '<p class="plan-now">Your current plan</p>' :
              p.soon ? '<button type="button" class="secondary" disabled>Join the waitlist soon</button>' :
              p.id === "free" ? '' : '<button type="button" class="primary" data-choose="' + p.id + '">Get ' + esc(p.name) + '</button>') +
            '</article>').join("") + '</div>' +
          '<p class="hint">Compare: full agency support for 2–5 programmes in Russia costs 200 000–350 000 ₽.</p>'
        : step === "signup"
        ? '<h2>Create your account</h2><p class="hint">Your plan and progress are tied to your email, so you can come back on any device.</p>' +
          '<label>Full name<input id="pl-name" type="text" maxlength="80" autocomplete="name" value="' + esc(acc.name || "") + '"></label>' +
          '<label>Email<input id="pl-email" type="email" maxlength="120" autocomplete="email" value="' + esc(acc.email || "") + '"></label>' +
          '<p class="hint" role="status">' + esc(msg) + '</p><div class="actions"><button type="button" class="primary" id="pl-signup">Continue</button><button type="button" class="text-link" data-back>Back</button></div>'
        : step === "pay"
        ? '<h2>Plus · ' + esc(PLANS.find(p => p.id === "plus").price) + ' for this admission cycle</h2><p>Account: <strong>' + esc((ctx.account?.() || {}).email || "") + '</strong></p>' +
          '<p class="hint">This is a prototype, so the payment step is simulated and nothing is charged.</p>' +
          '<p class="hint pay-msg" role="status"></p><div class="actions"><button type="button" class="primary" id="pl-pay">Confirm (demo, no charge)</button><button type="button" class="text-link" data-back>Back</button></div>'
        : '<h2>Welcome to Plus 🎉</h2><p>Unlimited programmes, statements and letters are unlocked for this admission cycle.</p><div class="actions"><button type="button" class="primary" id="pl-done">Continue</button></div>');
    dlg.querySelector("input,button.primary,button")?.focus();
  };
  dlg.onclick = e => {
    if (e.target === dlg) { dlg.close(); return; }
    const b = e.target.closest("button"); if (!b) return;
    if (b.classList.contains("plans-close")) dlg.close();
    if ("back" in b.dataset) draw("plans");
    if (b.dataset.choose) {
      const need = ctx.needsAccount?.();
      if (need) { dlg.close(); ctx.openAccount?.(need === "verify" ? "Confirm your email first — Plus is tied to your account." : "Create a free account first — your plan is tied to it.", need); return; }
      (ctx.account?.() || {}).email ? draw("pay") : draw("signup");
    }
    if (b.id === "pl-signup") {
      const email = dlg.querySelector("#pl-email").value.trim(), name = dlg.querySelector("#pl-name").value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { draw("signup", "Enter a valid email address."); return; }
      ctx.saveAccount?.(name, email); draw("pay");
    }
    if (b.id === "pl-pay") {
      if (ctx.upgrade) {
        b.disabled = true;
        ctx.upgrade().then(() => { setPlan("plus"); draw("done"); ctx.onUpgrade?.(); })
          .catch(err => { b.disabled = false; const st = dlg.querySelector(".pay-msg"); if (st) st.textContent = err.message || "Could not switch on Plus. Try again."; });
        return;
      }
      setPlan("plus"); draw("done"); ctx.onUpgrade?.();
    }
    if (b.id === "pl-done") dlg.close();
  };
  draw();
  if (!dlg.open) dlg.showModal();
}
