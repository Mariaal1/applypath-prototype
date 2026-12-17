const CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
const MODEL = "HuggingFaceTB/SmolLM2-135M-Instruct";
const LETTER_MODEL = "HuggingFaceTB/SmolLM2-360M-Instruct";
let generator;
let letterGenerator;
let extractor;
const vectors = new Map();

self.addEventListener("message", async ({data:{id,prompt,mode}})=>{
  const send = (status,text) => self.postMessage({id,status,text});
  try {
    if (mode==="letter" || mode==="sop-question" || mode==="sop-draft") {
      const {pipeline,env,LogitsProcessorList}=await import(CDN);
      if (!letterGenerator) {
        env.allowLocalModels=false;
        env.backends.onnx.wasm.numThreads=1;
        letterGenerator=await pipeline("text-generation",LETTER_MODEL,{
          device:"wasm",dtype:"q4",revision:"6849e9f",
          progress_callback:event=>{
            if (event.status==="progress" && event.file?.includes(".onnx")) {
              send("progress","Downloading the writing model… "+Math.round(event.progress)+"%");
            }
          }
        });
      }
      if (mode!=="letter") {
        const followUp=mode==="sop-question";
        const prompts=followUp?[prompt.prompt]:prompt.prompts;
        const responses=[];
        for (const [step,instruction] of prompts.entries()) {
          send("progress",followUp?"Writing a follow-up on this device…":
            "Drafting section "+(step+1)+" of "+prompts.length+" on this device…");
          const output=await letterGenerator([{role:"user",content:instruction}],{
            max_new_tokens:followUp?55:85,do_sample:false,return_full_text:false,
            repetition_penalty:1.06,no_repeat_ngram_size:5
          });
          const full=output?.[0]?.generated_text;
          responses.push((Array.isArray(full)?full.at(-1)?.content:full)?.trim()??"");
        }
        send("ok",followUp?responses[0]:responses);
        return;
      }
      send("progress","Selecting the letter’s focus and structure…");
      const options = new Map();
      for (const choice of prompt.options) {
        for (const form of [choice," "+choice]) {
          const tokens=letterGenerator.tokenizer.encode(form,{add_special_tokens:false});
          if (tokens.length===1) options.set(Number(tokens[0]),choice);
        }
      }
      if (new Set(options.values()).size!==prompt.options.length) throw new Error("Letter tokens unavailable.");
      const restrict = new LogitsProcessorList();
      restrict.push((_inputIds,logits)=>{
        const values=[...options.keys()].map(token=>[token,logits.data[token]]);
        logits.data.fill(-Infinity);
        for (const [token,value] of values) logits.data[token]=value;
        return logits;
      });
      const output=await letterGenerator([{role:"user",content:prompt.prompt}],{
        max_new_tokens:1,do_sample:false,return_full_text:false,logits_processor:restrict
      });
      const full=output?.[0]?.generated_text;
      const chosen=(Array.isArray(full)?full.at(-1)?.content:full)?.trim();
      if (!prompt.options.includes(chosen)) throw new Error("Invalid letter plan.");
      send("ok",chosen);
      return;
    }
    if (mode==="match") {
      if (!extractor) {
        const {pipeline,env}=await import(CDN);
        env.allowLocalModels=false;
        env.backends.onnx.wasm.numThreads=1;
        extractor=await pipeline("feature-extraction","Xenova/all-MiniLM-L6-v2",{
          device:"wasm",dtype:"q8",
          progress_callback:event=>{
            if (event.status==="progress" && event.file?.includes(".onnx")) {
              send("progress","Downloading the compact matching model… "+Math.round(event.progress)+"%");
            }
          }
        });
      }
      send("progress","Comparing your request with programme descriptions…");
      const {query,documents}=prompt;
      const missing=documents.filter(d=>!vectors.has(d.id));
      if (missing.length) {
        const encoded=await extractor(missing.map(d=>d.summary),{pooling:"mean",normalize:true});
        encoded.tolist().forEach((vector,i)=>vectors.set(missing[i].id,vector));
      }
      const [needle]=(await extractor(query,{pooling:"mean",normalize:true})).tolist();
      const scores=documents.map(({id})=>[id,vectors.get(id).reduce((sum,x,i)=>sum+x*needle[i],0)]);
      send("ok",scores);
      return;
    }
    if (!generator) {
      const { pipeline, env } = await import(CDN);
      env.allowLocalModels = false;
      env.backends.onnx.wasm.numThreads = 1;
      generator = await pipeline("text-generation",MODEL,{
        device:"wasm",dtype:"q4",
        progress_callback:event=>{
          if (event.status==="progress" && event.file?.includes(".onnx")) {
            send("progress","Downloading the local model… "+Math.round(event.progress)+"%");
          }
        }
      });
    }
    send("progress","Generating on this device…");
    const output = await generator([{role:"user",content:prompt.prompt}],{
      max_new_tokens:prompt.maxTokens,do_sample:false,return_full_text:false,repetition_penalty:1.16,no_repeat_ngram_size:4
    });
    const full = output?.[0]?.generated_text;
    const text = (Array.isArray(full)? full.at(-1)?.content : full)?.trim();
    if (!text) throw new Error("Local model returned an empty answer.");
    send("ok",text);
  } catch {
    send("error","The free local model could not complete this request. The rules-based results are still available.");
  }
});
