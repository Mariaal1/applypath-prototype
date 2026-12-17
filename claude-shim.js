// Outside claude.ai there is no artifact runtime. This shim gives the page the same
// claude.use("sample" | "dictation" | "downloads") interface, backed by /api/claude
// (a Vercel function with the site owner's API key) and the browser's speech recognition.
(function () {
  if (globalThis.claude || /claude/i.test(location.hostname)) return;
  let status = null;
  const getStatus = () => status ??= fetch("./api/claude").then(r => r.ok ? r.json() : {enabled: false}).catch(() => ({enabled: false}));
  const fail = code => Object.assign(new Error(code), {code});

  async function ask(prompt, opts = {}) {
    const r = await fetch("./api/claude", {method: "POST", headers: {"content-type": "application/json"},
      body: JSON.stringify({prompt, tier: opts.modelTier === "complex" ? "complex" : "default", webSearch: Boolean(opts.webSearch)})});
    if (r.status === 429) throw fail("rate_limited");
    if (!r.ok) throw fail("failed");
    const out = await r.json();
    if (opts.onText) try { opts.onText({text: out.text}); } catch {}
    return {text: out.text, sources: out.sources || [], truncated: out.truncated === true};
  }
  const sample = (prompt, opts) => ask(prompt, opts);
  sample.json = async (prompt, opts = {}) => {
    const {text, truncated} = await ask(prompt + "\n\nReply with valid JSON only, no prose and no code fences.", opts);
    if (truncated) throw fail("truncated");
    const m = String(text).match(/[\[{][\s\S]*[\]}]/);
    if (!m) throw fail("bad_json");
    return JSON.parse(m[0]);
  };
  sample.limits = async () => ({webSearch: Boolean((await getStatus()).webSearch)});

  function dictation() {
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SR) return null;
    let rec = null, partial = () => {}, final = () => {}, state = () => {};
    return {
      start() {
        rec = new SR();
        rec.lang = /^ru/i.test(navigator.language) ? "ru-RU" : (navigator.language || "en-US");
        rec.continuous = true; rec.interimResults = true;
        rec.onresult = e => {
          let interim = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const t = e.results[i][0].transcript;
            if (e.results[i].isFinal) final({text: t}); else interim += t;
          }
          partial({text: interim});
        };
        rec.onend = () => state({state: "idle"});
        return new Promise((resolve, reject) => {
          rec.onerror = e => { state({state: "idle"}); reject(fail(e.error === "not-allowed" ? "not_granted" : "failed")); };
          rec.onstart = () => { state({state: "listening"}); resolve(); };
          rec.start();
        });
      },
      async stop() { try { rec?.stop(); } catch {} },
      onPartial(f) { partial = f; }, onFinal(f) { final = f; }, onState(f) { state = f; }
    };
  }

  globalThis.claude = {
    async use(name) {
      if (name === "sample") return (await getStatus()).enabled ? sample : null;
      if (name === "dictation") return dictation();
      return null;
    }
  };
})();
