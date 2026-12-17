// Document folders: one per shortlisted programme. Checklist + status kept in localStorage,
// attached files kept in IndexedDB — both only in this viewer's browser.

const KEY = "applypath.docs.v1";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
let store = load();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const STATUS = [["todo","To do"],["progress","In progress"],["ready","Ready"]];
const SHARED = new Set(["cv","transcripts","degree","passport","english","gre"]);

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  dbp ??= new Promise((res) => {
    try {
      const r = indexedDB.open("applypath-files", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files", {keyPath: "id"});
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db(); if (!d) throw new Error("File storage is not available in this browser.");
  return new Promise((res, rej) => {
    const t = d.transaction("files", mode), st = t.objectStore("files");
    const out = fn(st);
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
}
const putFile = rec => tx("readwrite", st => st.put(rec));
const delFile = id => tx("readwrite", st => st.delete(id));
const allFiles = () => tx("readonly", st => st.getAll());

// ---------- checklist ----------
function referencesCount(p) {
  const m = String(p.documents || "").match(/\b(two|three|2|3)\s+(?:academic\s+)?(?:references|referees|recommendation)/i);
  return m ? ({two: 2, three: 3, "2": 2, "3": 3})[m[1].toLowerCase()] : 2;
}
function defaultItems(p, profile) {
  const gre = String(p.gre || "");
  const items = [
    {key: "cv", name: "CV / résumé"},
    {key: "sop", name: /motivation/i.test(p.documents || "") ? "Motivation letter" : "Statement of purpose", note: "Write it in Drafts with Claude, then save it here."},
    {key: "transcripts", name: "Transcripts (with certified translation if needed)"},
    {key: "degree", name: "Degree certificate or expected-completion letter"},
    {key: "refs", name: referencesCount(p) + " reference letters", note: "Ask your referees early; most portals send them a link."}
  ];
  if (!/not required|optional/i.test(gre) || profile.test === "valid") items.push({key: "gre", name: "GRE / GMAT score report", note: gre || "Check whether this programme needs a score."});
  if (profile.english !== "waiver") items.push({key: "english", name: "English test report (IELTS / TOEFL)", note: p.english || ""});
  else items.push({key: "english", name: "English waiver evidence", note: "Letter confirming your degree was taught in English, if accepted."});
  items.push({key: "passport", name: "Passport / ID copy"});
  if (p.documents) items.push({key: "extra", name: "Programme-specific items", note: p.documents});
  return items;
}
function folder(p, profile) {
  store[p.id] ??= {status: {}, custom: [], files: {}};
  const f = store[p.id];
  f.custom ??= []; f.status ??= {};
  return {f, items: [...defaultItems(p, profile), ...f.custom.map((name, i) => ({key: "c" + i, name, custom: true}))]};
}
export function folderProgress(p, profile) {
  const {f, items} = folder(p, profile);
  return {ready: items.filter(i => f.status[i.key] === "ready").length, total: items.length};
}

// Save a draft (text) into a programme's folder as a file on the SOP item.
export async function saveDraftToFolder(p, profile, filename, text) {
  const {f} = folder(p, profile);
  const id = p.id + ":sop:" + Date.now();
  await putFile({id, folder: p.id, item: "sop", name: filename, type: "text/plain", size: text.length, added: Date.now(), blob: new Blob([text], {type: "text/plain"})});
  if (f.status.sop !== "ready") f.status.sop = "progress";
  persist();
}

// ---------- render ----------
export async function renderDocuments(root, {programmes, profile, saveFile, onOpenDrafts, open}) {
  if (!programmes.length) {
    root.innerHTML = '<div class="empty"><h2>No folders yet</h2><p>Shortlist programmes and ApplyPath creates a document folder for each one.</p><button class="primary" type="button" data-stage="catalogue">Open catalogue</button></div>';
    return;
  }
  let files = [];
  try { files = await allFiles(); } catch {}
  const openId = open ?? root.dataset.open ?? programmes[0].id;
  root.dataset.open = openId;
  const tiles = programmes.map(p => {
    const {ready, total} = folderProgress(p, profile);
    const pct = Math.round(ready / total * 100);
    return '<button type="button" class="doc-folder' + (p.id === openId ? " open" : "") + '" data-folder="' + esc(p.id) + '" aria-pressed="' + (p.id === openId) + '">' +
      '<span class="doc-folder-icon" aria-hidden="true">📁</span><strong>' + esc(p.school) + '</strong><span>' + esc(p.degree) + '</span>' +
      '<span class="doc-bar"><i style="width:' + pct + '%"></i></span><small>' + ready + ' of ' + total + ' ready</small></button>';
  }).join("");
  const p = programmes.find(x => x.id === openId) ?? programmes[0];
  const {f, items} = folder(p, profile);
  const rows = items.map(it => {
    const st = f.status[it.key] || "todo";
    const mine = files.filter(x => x.folder === p.id && x.item === it.key);
    return '<li class="doc-item doc-' + st + '"><div class="doc-item-head"><div><strong>' + esc(it.name) + '</strong>' +
      (it.note ? '<p class="hint">' + esc(it.note) + '</p>' : '') + '</div>' +
      '<select data-doc-status="' + esc(it.key) + '" aria-label="Status of ' + esc(it.name) + '">' +
      STATUS.map(([v, l]) => '<option value="' + v + '"' + (v === st ? " selected" : "") + '>' + l + '</option>').join("") + '</select></div>' +
      (mine.length ? '<ul class="doc-files">' + mine.map(x => '<li><span>📄 ' + esc(x.name) + ' <small>' + Math.max(1, Math.round(x.size / 1024)) + ' KB</small></span>' +
        '<span><button class="text-link" type="button" data-doc-get="' + esc(x.id) + '">Download</button> ' +
        '<button class="text-link" type="button" data-doc-del="' + esc(x.id) + '">Remove</button></span></li>').join("") + '</ul>' : '') +
      '<div class="doc-actions"><label class="secondary doc-attach">Attach file<input type="file" data-doc-file="' + esc(it.key) + '" multiple hidden></label>' +
      (it.key === "sop" ? '<button class="text-link" type="button" data-doc-drafts>Write in Drafts</button>' : '') +
      (SHARED.has(it.key) && mine.length && programmes.length > 1 ? '<button class="text-link" type="button" data-doc-share="' + esc(it.key) + '">Copy to all folders</button>' : '') +
      (it.custom ? '<button class="text-link" type="button" data-doc-unadd="' + esc(it.key) + '">Delete item</button>' : '') +
      '</div></li>';
  }).join("");
  root.innerHTML = '<div class="doc-folders" role="group" aria-label="Folders">' + tiles + '</div>' +
    '<section class="surface doc-panel"><div class="doc-panel-head"><div><p class="hint">' + esc(p.school) + '</p><h2>' + esc(p.degree) + '</h2></div>' +
    '<a href="' + esc(p.source) + '" target="_blank" rel="noopener noreferrer">Official requirements</a></div>' +
    '<ul class="doc-list">' + rows + '</ul>' +
    '<form class="doc-add" data-doc-add><label>Add your own item<input name="item" maxlength="80" placeholder="e.g. Portfolio, writing sample, scholarship essay"></label><button class="secondary" type="submit">Add</button></form>' +
    '<p class="hint">Files stay in this browser on this device only. They are not uploaded anywhere.</p><p class="hint" id="doc-status" role="status"></p></section>';

  const status = t => { const el = root.querySelector("#doc-status"); if (el) el.textContent = t; };
  const rerender = () => renderDocuments(root, {programmes, profile, saveFile, onOpenDrafts, open: p.id});
  root.onclick = async ev => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.folder) return renderDocuments(root, {programmes, profile, saveFile, onOpenDrafts, open: b.dataset.folder});
    if (b.dataset.docGet) {
      const x = files.find(r => r.id === b.dataset.docGet); if (!x) return;
      return saveFile(x.name, x.blob, x.type || "application/octet-stream");
    }
    if (b.dataset.docDel) { await delFile(b.dataset.docDel); return rerender(); }
    if (b.dataset.docDrafts !== undefined) return onOpenDrafts(p.id);
    if (b.dataset.docUnadd) { const i = Number(b.dataset.docUnadd.slice(1)); f.custom.splice(i, 1); delete f.status[b.dataset.docUnadd]; persist(); return rerender(); }
    if (b.dataset.docShare) {
      const key = b.dataset.docShare, mine = files.filter(x => x.folder === p.id && x.item === key);
      for (const q of programmes) {
        if (q.id === p.id) continue;
        const exists = new Set(files.filter(x => x.folder === q.id && x.item === key).map(x => x.name));
        for (const x of mine) if (!exists.has(x.name)) await putFile({...x, id: q.id + ":" + key + ":" + Date.now() + Math.random(), folder: q.id});
        store[q.id] ??= {status: {}, custom: [], files: {}};
        if (store[q.id].status[key] !== "ready") store[q.id].status[key] = f.status[key] || "progress";
      }
      persist(); status("Copied to " + (programmes.length - 1) + " other folders.");
      return;
    }
  };
  root.onchange = async ev => {
    const el = ev.target;
    if (el.dataset.docStatus) { f.status[el.dataset.docStatus] = el.value; persist(); return rerender(); }
    if (el.dataset.docFile) {
      const key = el.dataset.docFile;
      try {
        for (const file of el.files) {
          if (file.size > 25 * 1024 * 1024) { status(file.name + " is larger than 25 MB and was skipped."); continue; }
          await putFile({id: p.id + ":" + key + ":" + Date.now() + Math.random(), folder: p.id, item: key, name: file.name, type: file.type, size: file.size, added: Date.now(), blob: file});
        }
        if ((f.status[key] || "todo") === "todo") f.status[key] = "progress";
        persist(); return rerender();
      } catch (e) { status(e.message || "Could not save the file."); }
    }
  };
  root.onsubmit = ev => {
    if (!ev.target.matches("[data-doc-add]")) return;
    ev.preventDefault();
    const v = ev.target.elements.item.value.trim(); if (!v) return;
    f.custom.push(v.slice(0, 80)); persist(); rerender();
  };
}
