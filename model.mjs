let modelWorker;
let requestId = 0;
let active = false;

export function matchLocally(query, documents, update=()=>{}) {
  return throughWorker({query,documents},update,"match");
}

export function chooseLetterPlan(prompt,options,update=()=>{}) {
  return throughWorker({prompt,options},update,"letter");
}

export function askSopFollowUp(prompt, update=()=>{}) {
  return throughWorker({prompt},update,"sop-question");
}

export function draftSopLocally(prompts, update=()=>{}) {
  return throughWorker({prompts},update,"sop-draft");
}

function throughWorker(input, update, mode="generate") {
  modelWorker ??= new Worker(new URL("./model-worker.mjs?v=sop2", import.meta.url),{type:"module"});
  return new Promise((resolve,reject)=>{
    const id = ++requestId;
    const clear = () => {
      clearTimeout(timer);
      modelWorker?.removeEventListener("message",message);
      modelWorker?.removeEventListener("error",error);
    };
    const message = ({data}) => {
      if (data.id!==id) return;
      if (data.status==="progress") { update(data.text); return; }
      clear();
      if (data.status==="ok") resolve({text:data.text,engine:mode==="match"?"MiniLM · on device":
        mode==="letter"||mode.startsWith("sop-")?"SmolLM2-360M-Instruct · on device":"SmolLM2 · on device"});
      else reject(new Error(data.text));
    };
    const error = () => {clear();reject(new Error("Local model could not start."));};
    const timer = setTimeout(()=>{
      clear();modelWorker?.terminate();modelWorker = null;
      reject(new Error("Local model timed out."));
    },mode==="match"?150000:mode==="letter"?720000:360000);
    modelWorker.addEventListener("message",message);
    modelWorker.addEventListener("error",error);
    modelWorker.postMessage({id,prompt:input,mode});
  });
}

export async function runModel(prompt, update = () => {}, maxTokens=220) {
  if (active) throw new Error("An AI request is already running.");
  active = true;
  try {
    // Prefer a model already installed by the browser. Do not trigger a large browser download.
    const api = globalThis.LanguageModel;
    let availability;
    try { availability = await api?.availability(); } catch {}
    if (availability==="available") {
      update("Running the browser’s installed model…");
      let session;
      try {
        session = await api.create();
        const text = await session.prompt(prompt,{signal:AbortSignal.timeout(45000)});
        if (typeof text==="string" && text.trim()) return {text:text.trim(),engine:"Browser Prompt API · on device"};
      } catch {} finally { session?.destroy(); }
    }
    update("Loading the free local model. The first use can take longer.");
    return await throughWorker({prompt,maxTokens},update);
  } finally { active = false; }
}
