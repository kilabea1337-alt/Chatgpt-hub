// ChatGPT Hub PWA for Galaxy S24 Ultra (Android 14 / One UI)
// Storage model:
// - quickLinks, downloads, convos: plaintext localStorage
// - personal vault: encrypted blob in localStorage using WebCrypto AES-GCM
//
// Default PIN: 000000 (changeable; requires current PIN)

const LS = {
  quickLinks: "hub_quickLinks_v1",
  downloads: "hub_downloads_v1",
  convos: "hub_convos_v1",
  vaultBlob: "hub_vault_blob_v1",
  vaultSalt: "hub_vault_salt_v1",
  vaultVerifier: "hub_vault_verifier_v1", // encrypted "vault-ok"
  vaultVerifierIv: "hub_vault_verifier_iv_v1"
};

const CHATGPT_URL = "https://chat.openai.com/";
const CHATGPT_LOGIN_URL = "https://chat.openai.com/auth/login";

// ---------- Helpers ----------
function $(id){ return document.getElementById(id); }
function safeParse(json, fallback){ try { return JSON.parse(json); } catch { return fallback; } }
function toB64(bytes){ return btoa(String.fromCharCode(...bytes)); }
function fromB64(b64){ return new Uint8Array(atob(b64).split("").map(c => c.charCodeAt(0))); }
function nowISO(){ return new Date().toISOString(); }
function normalizeTags(s){
  return (s||"").split(",").map(t=>t.trim()).filter(Boolean);
}
function downloadJson(filename, obj){
  const blob = new Blob([JSON.stringify(obj, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
function toast(el, msg, ok=true){
  el.textContent = msg;
  el.style.color = ok ? "var(--muted)" : "var(--danger)";
}

// ---------- Tabs ----------
document.querySelectorAll(".navbtn").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    document.querySelectorAll(".navbtn").forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach(t=>t.classList.remove("active"));
    $("tab-"+tab).classList.add("active");
  });
});

// ---------- Install prompt ----------
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $("btnInstall").hidden = false;
});

$("btnInstall").addEventListener("click", async ()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $("btnInstall").hidden = true;
});

// ---------- Service worker ----------
if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    navigator.serviceWorker.register("sw.js").catch(()=>{});
  });
}

// ---------- ChatGPT actions ----------
$("openChatGPT").addEventListener("click", ()=> window.open(CHATGPT_URL, "_blank"));
$("openLogin").addEventListener("click", ()=> window.open(CHATGPT_LOGIN_URL, "_blank"));

$("openConversation").addEventListener("click", ()=>{
  const convos = loadConvos();
  if(!convos.length){ alert("No saved conversations yet. Add one in the Convos tab."); return; }
  document.querySelector('[data-tab="convos"]').click();
});

// ---------- Quick Links ----------
function loadQuickLinks(){ return safeParse(localStorage.getItem(LS.quickLinks), []); }
function saveQuickLinks(list){ localStorage.setItem(LS.quickLinks, JSON.stringify(list)); renderQuickLinks(); }
function renderQuickLinks(){
  const list = loadQuickLinks();
  const root = $("quickLinks");
  root.innerHTML = "";
  if(!list.length){
    const empty = document.createElement("div");
    empty.className="hint";
    empty.textContent="No quick links yet.";
    root.appendChild(empty);
    return;
  }
  list.forEach((it, idx)=>{
    const div = document.createElement("div");
    div.className="item";
    div.innerHTML = `
      <div class="meta">
        <div class="title">${escapeHtml(it.title||"Untitled")}</div>
        <div class="sub"><a href="${escapeAttr(it.url)}" target="_blank" rel="noopener">Open</a> • ${escapeHtml(it.url||"")}</div>
      </div>
      <div class="actions">
        <button class="ghost" data-act="del" data-idx="${idx}">Delete</button>
      </div>
    `;
    div.querySelector('[data-act="del"]').addEventListener("click", ()=>{
      const n = loadQuickLinks(); n.splice(idx,1); saveQuickLinks(n);
    });
    root.appendChild(div);
  });
}
function escapeHtml(s){ return (s||"").replace(/[&<>"]/g, c=>({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c])); }
function escapeAttr(s){ return (s||"").replace(/"/g, "%22"); }

$("addQuickLink").addEventListener("click", ()=>{
  const title = $("qlTitle").value.trim();
  const url = $("qlUrl").value.trim();
  if(!url){ alert("Paste a URL."); return; }
  const list = loadQuickLinks();
  list.unshift({title: title||"Quick Link", url, created: nowISO()});
  saveQuickLinks(list);
  $("qlTitle").value=""; $("qlUrl").value="";
});

$("clearQuickLinks").addEventListener("click", ()=>{
  if(confirm("Clear all quick links?")){
    localStorage.removeItem(LS.quickLinks);
    renderQuickLinks();
  }
});

// ---------- Downloads Vault ----------
function loadDownloads(){ return safeParse(localStorage.getItem(LS.downloads), []); }
function saveDownloads(list){ localStorage.setItem(LS.downloads, JSON.stringify(list)); renderDownloads(); }
function renderDownloads(){
  const q = ($("dlSearch").value||"").toLowerCase();
  const list = loadDownloads().filter(it=>{
    const blob = [it.title,it.type,(it.tags||[]).join(","),it.notes,it.url].join(" ").toLowerCase();
    return !q || blob.includes(q);
  });
  const root = $("downloadsList");
  root.innerHTML = "";
  if(!list.length){
    const empty = document.createElement("div");
    empty.className="hint";
    empty.textContent="No saved downloads match your search.";
    root.appendChild(empty);
    return;
  }
  list.forEach((it, idx)=>{
    const div = document.createElement("div");
    div.className="item";
    div.innerHTML = `
      <div class="meta">
        <div class="title">${escapeHtml(it.title||"Untitled")} <span class="hint">(${escapeHtml(it.type||"OTHER")})</span></div>
        <div class="sub"><a href="${escapeAttr(it.url)}" target="_blank" rel="noopener">Open link</a> • ${escapeHtml(it.url||"")}</div>
        ${it.notes ? `<div class="sub">${escapeHtml(it.notes)}</div>` : ""}
        ${it.tags && it.tags.length ? `<div class="tags">Tags: ${escapeHtml(it.tags.join(", "))}</div>` : ""}
      </div>
      <div class="actions">
        <button class="secondary" data-act="copy" data-idx="${idx}">Copy link</button>
        <button class="ghost" data-act="del" data-idx="${idx}">Delete</button>
      </div>
    `;
    div.querySelector('[data-act="copy"]').addEventListener("click", async ()=>{
      try{ await navigator.clipboard.writeText(it.url||""); } catch{}
      alert("Copied.");
    });
    div.querySelector('[data-act="del"]').addEventListener("click", ()=>{
      const all = loadDownloads();
      const realIndex = all.findIndex(x=>x.id===it.id);
      if(realIndex>=0){ all.splice(realIndex,1); saveDownloads(all); }
    });
    root.appendChild(div);
  });
}

$("addDownload").addEventListener("click", ()=>{
  const title = $("dlTitle").value.trim();
  const url = $("dlUrl").value.trim();
  if(!url){ alert("Paste the file link."); return; }
  const item = {
    id: crypto.randomUUID(),
    title: title || "Download",
    url,
    type: $("dlType").value,
    tags: normalizeTags($("dlTags").value),
    notes: $("dlNotes").value.trim(),
    created: nowISO()
  };
  const list = loadDownloads();
  list.unshift(item);
  saveDownloads(list);
  $("dlTitle").value=""; $("dlUrl").value=""; $("dlTags").value=""; $("dlNotes").value="";
});

$("dlSearch").addEventListener("input", renderDownloads);

$("clearDownloads").addEventListener("click", ()=>{
  if(confirm("Clear ALL saved downloads?")){
    localStorage.removeItem(LS.downloads);
    renderDownloads();
  }
});

$("exportDownloads").addEventListener("click", ()=>{
  downloadJson("chatgpt-hub-downloads.json", {version:1, exported: nowISO(), downloads: loadDownloads()});
});

$("importDownloads").addEventListener("click", ()=> $("importDownloadsFile").click());
$("importDownloadsFile").addEventListener("change", async (e)=>{
  const f = e.target.files?.[0]; if(!f) return;
  try{
    const data = JSON.parse(await f.text());
    const imported = data.downloads || [];
    if(!Array.isArray(imported)) throw new Error("Bad file");
    const merged = [...imported, ...loadDownloads()];
    // de-dupe by id
    const seen = new Set();
    const out = [];
    for(const it of merged){
      const id = it.id || crypto.randomUUID();
      if(seen.has(id)) continue;
      seen.add(id);
      out.push({...it, id});
    }
    saveDownloads(out);
    alert("Imported.");
  }catch{
    alert("Import failed.");
  }finally{
    e.target.value="";
  }
});

// ---------- Conversations ----------
function loadConvos(){ return safeParse(localStorage.getItem(LS.convos), []); }
function saveConvos(list){ localStorage.setItem(LS.convos, JSON.stringify(list)); renderConvos(); }
function renderConvos(){
  const q = ($("cvSearch").value||"").toLowerCase();
  const list = loadConvos().filter(it=>{
    const blob = [it.title,it.category,(it.tags||[]).join(","),it.notes,it.url].join(" ").toLowerCase();
    return !q || blob.includes(q);
  });
  const root = $("convosList");
  root.innerHTML = "";
  if(!list.length){
    const empty = document.createElement("div");
    empty.className="hint";
    empty.textContent="No saved conversations match your search.";
    root.appendChild(empty);
    return;
  }
  list.forEach((it)=>{
    const div = document.createElement("div");
    div.className="item";
    div.innerHTML = `
      <div class="meta">
        <div class="title">${escapeHtml(it.title||"Untitled")} <span class="hint">(${escapeHtml(it.category||"General")})</span></div>
        <div class="sub"><a href="${escapeAttr(it.url)}" target="_blank" rel="noopener">Open</a> • ${escapeHtml(it.url||"")}</div>
        ${it.notes ? `<div class="sub">${escapeHtml(it.notes)}</div>` : ""}
        ${it.tags && it.tags.length ? `<div class="tags">Tags: ${escapeHtml(it.tags.join(", "))}</div>` : ""}
      </div>
      <div class="actions">
        <button class="secondary" data-act="copy">Copy</button>
        <button class="ghost" data-act="del">Delete</button>
      </div>
    `;
    div.querySelector('[data-act="copy"]').addEventListener("click", async ()=>{
      try{ await navigator.clipboard.writeText(it.url||""); } catch{}
      alert("Copied.");
    });
    div.querySelector('[data-act="del"]').addEventListener("click", ()=>{
      const all = loadConvos();
      const idx = all.findIndex(x=>x.id===it.id);
      if(idx>=0){ all.splice(idx,1); saveConvos(all); }
    });
    root.appendChild(div);
  });
}

$("addConvo").addEventListener("click", ()=>{
  const title = $("cvTitle").value.trim();
  const url = $("cvUrl").value.trim();
  if(!url){ alert("Paste the conversation URL."); return; }
  const item = {
    id: crypto.randomUUID(),
    title: title || "Conversation",
    url,
    tags: normalizeTags($("cvTags").value),
    category: $("cvCategory").value,
    notes: $("cvNotes").value.trim(),
    created: nowISO()
  };
  const list = loadConvos();
  list.unshift(item);
  saveConvos(list);
  $("cvTitle").value=""; $("cvUrl").value=""; $("cvTags").value=""; $("cvNotes").value="";
});

$("cvSearch").addEventListener("input", renderConvos);

$("clearConvos").addEventListener("click", ()=>{
  if(confirm("Clear ALL saved conversations?")){
    localStorage.removeItem(LS.convos);
    renderConvos();
  }
});

$("exportConvos").addEventListener("click", ()=>{
  downloadJson("chatgpt-hub-convos.json", {version:1, exported: nowISO(), convos: loadConvos()});
});

$("importConvos").addEventListener("click", ()=> $("importConvosFile").click());
$("importConvosFile").addEventListener("change", async (e)=>{
  const f = e.target.files?.[0]; if(!f) return;
  try{
    const data = JSON.parse(await f.text());
    const imported = data.convos || [];
    if(!Array.isArray(imported)) throw new Error("Bad file");
    const merged = [...imported, ...loadConvos()];
    const seen = new Set();
    const out = [];
    for(const it of merged){
      const id = it.id || crypto.randomUUID();
      if(seen.has(id)) continue;
      seen.add(id);
      out.push({...it, id});
    }
    saveConvos(out);
    alert("Imported.");
  }catch{
    alert("Import failed.");
  }finally{
    e.target.value="";
  }
});

// ---------- Vault Crypto ----------
async function deriveKey(pin, saltBytes){
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(pin),
    {name:"PBKDF2"},
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {name:"PBKDF2", salt: saltBytes, iterations: 150000, hash:"SHA-256"},
    keyMaterial,
    {name:"AES-GCM", length:256},
    false,
    ["encrypt","decrypt"]
  );
}

async function encryptJson(key, obj){
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const data = enc.encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, data);
  return {iv: toB64(iv), ct: toB64(new Uint8Array(ct))};
}

async function decryptJson(key, blob){
  const iv = fromB64(blob.iv);
  const ct = fromB64(blob.ct);
  const pt = await crypto.subtle.decrypt({name:"AES-GCM", iv}, key, ct);
  const dec = new TextDecoder();
  return JSON.parse(dec.decode(new Uint8Array(pt)));
}

async function ensureVaultInitialized(){
  // If no salt/verifier exists, initialize with default PIN 000000
  if(localStorage.getItem(LS.vaultSalt) && localStorage.getItem(LS.vaultVerifier)) return;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey("000000", salt);
  const verifierBlob = await encryptJson(key, {ok:true, t: nowISO()});
  localStorage.setItem(LS.vaultSalt, toB64(salt));
  localStorage.setItem(LS.vaultVerifier, verifierBlob.ct);
  localStorage.setItem(LS.vaultVerifierIv, verifierBlob.iv);
  // Initialize empty vault blob
  const empty = {version:1, saved: nowISO(), fields: {}};
  const vaultBlob = await encryptJson(key, empty);
  localStorage.setItem(LS.vaultBlob, JSON.stringify(vaultBlob));
}

async function verifyPin(pin){
  const salt = fromB64(localStorage.getItem(LS.vaultSalt));
  const key = await deriveKey(pin, salt);
  const verifier = {iv: localStorage.getItem(LS.vaultVerifierIv), ct: localStorage.getItem(LS.vaultVerifier)};
  try{
    await decryptJson(key, verifier);
    return {ok:true, key};
  }catch{
    return {ok:false, key:null};
  }
}

let vaultKey = null;
let vaultData = null;

function showLocked(msg=null, ok=true){
  $("vaultLocked").classList.remove("hidden");
  $("vaultUnlocked").classList.add("hidden");
  if(msg) toast($("vaultStatus"), msg, ok);
}

function showUnlocked(){
  $("vaultLocked").classList.add("hidden");
  $("vaultUnlocked").classList.remove("hidden");
  $("vaultStatus").textContent = "";
}

function loadVaultFieldsToUI(fields){
  const map = {
    v_name:"name",
    v_age:"age",
    v_dob:"dob",
    v_gender:"gender",
    v_occupation:"occupation",
    v_address:"address",
    v_hor:"home_of_record",
    v_organdonor:"organ_donor_status",
    v_formal_dx:"formal_diagnoses",
    v_informal_dx:"informal_diagnoses",
    v_relationships:"relationships_analysis",
    v_overstim:"overstimulation_profile",
    v_social_accom:"social_accommodations",
    v_parasocial:"parasocial_notes",
    v_emergency:"emergency_contacts",
    v_core:"core_identity",
    v_meds:"medications",
    v_coping:"coping_mechanisms",
    v_selfmed:"self_medication_techniques"
  };
  for(const [id, key] of Object.entries(map)){
    const el = $(id);
    if(!el) continue;
    el.value = fields?.[key] ?? "";
  }
}

function readVaultFieldsFromUI(){
  return {
    name: $("v_name").value.trim(),
    age: $("v_age").value.trim(),
    dob: $("v_dob").value.trim(),
    gender: $("v_gender").value.trim(),
    occupation: $("v_occupation").value.trim(),
    address: $("v_address").value.trim(),
    home_of_record: $("v_hor").value.trim(),
    organ_donor_status: $("v_organdonor").value.trim(),
    formal_diagnoses: $("v_formal_dx").value.trim(),
    informal_diagnoses: $("v_informal_dx").value.trim(),
    relationships_analysis: $("v_relationships").value.trim(),
    overstimulation_profile: $("v_overstim").value.trim(),
    social_accommodations: $("v_social_accom").value.trim(),
    parasocial_notes: $("v_parasocial").value.trim(),
    emergency_contacts: $("v_emergency").value.trim(),
    core_identity: $("v_core").value.trim(),
    medications: $("v_meds").value.trim(),
    coping_mechanisms: $("v_coping").value.trim(),
    self_medication_techniques: $("v_selfmed").value.trim()
  };
}

async function loadVault(){
  const blob = safeParse(localStorage.getItem(LS.vaultBlob), null);
  if(!blob) return {version:1, saved: nowISO(), fields:{}};
  return decryptJson(vaultKey, blob);
}

async function saveVault(){
  vaultData = vaultData || {version:1, saved: nowISO(), fields:{}};
  vaultData.saved = nowISO();
  vaultData.fields = readVaultFieldsFromUI();
  const encBlob = await encryptJson(vaultKey, vaultData);
  localStorage.setItem(LS.vaultBlob, JSON.stringify(encBlob));
}

$("unlockVault").addEventListener("click", async ()=>{
  const pin = $("pinInput").value.trim();
  if(!/^\d{6}$/.test(pin)){
    showLocked("PIN must be exactly 6 digits.", false);
    return;
  }
  await ensureVaultInitialized();
  const res = await verifyPin(pin);
  if(!res.ok){
    showLocked("Incorrect PIN.", false);
    return;
  }
  vaultKey = res.key;
  vaultData = await loadVault();
  loadVaultFieldsToUI(vaultData.fields);
  showUnlocked();
});

$("lockVault").addEventListener("click", ()=>{
  vaultKey = null;
  vaultData = null;
  $("pinInput").value = "";
  showLocked("Locked.");
});

$("saveVault").addEventListener("click", async ()=>{
  try{
    await saveVault();
    toast($("vaultSaveStatus"), "Saved (encrypted on device).");
  }catch{
    toast($("vaultSaveStatus"), "Save failed.", false);
  }
});

$("changePin").addEventListener("click", async ()=>{
  const cur = $("currentPin").value.trim();
  const nxt = $("newPin").value.trim();
  if(!/^\d{6}$/.test(cur) || !/^\d{6}$/.test(nxt)){
    toast($("pinChangeStatus"), "Both current and new PIN must be exactly 6 digits.", false);
    return;
  }
  await ensureVaultInitialized();
  const res = await verifyPin(cur);
  if(!res.ok){
    toast($("pinChangeStatus"), "Current PIN is incorrect.", false);
    return;
  }
  // Decrypt current vault using current key, then re-encrypt with new key + new salt
  let data;
  try{
    const oldKey = res.key;
    const blob = safeParse(localStorage.getItem(LS.vaultBlob), null);
    data = blob ? await decryptJson(oldKey, blob) : {version:1, saved: nowISO(), fields:{}};
  }catch{
    toast($("pinChangeStatus"), "Could not read current vault.", false);
    return;
  }
  const newSalt = crypto.getRandomValues(new Uint8Array(16));
  const newKey = await deriveKey(nxt, newSalt);

  // New verifier
  const verifierBlob = await encryptJson(newKey, {ok:true, t: nowISO()});
  localStorage.setItem(LS.vaultSalt, toB64(newSalt));
  localStorage.setItem(LS.vaultVerifier, verifierBlob.ct);
  localStorage.setItem(LS.vaultVerifierIv, verifierBlob.iv);

  // Re-encrypt vault content
  const newVaultBlob = await encryptJson(newKey, data);
  localStorage.setItem(LS.vaultBlob, JSON.stringify(newVaultBlob));

  // Update in-session key if vault is unlocked
  vaultKey = newKey;
  toast($("pinChangeStatus"), "PIN changed.");
  $("currentPin").value = "";
  $("newPin").value = "";
});

$("exportVault").addEventListener("click", async ()=>{
  if(!vaultKey){ alert("Unlock the vault first."); return; }
  try{
    await saveVault(); // ensure latest
    const payload = {
      version: 1,
      exported: nowISO(),
      salt: localStorage.getItem(LS.vaultSalt),
      verifier_ct: localStorage.getItem(LS.vaultVerifier),
      verifier_iv: localStorage.getItem(LS.vaultVerifierIv),
      vault_blob: localStorage.getItem(LS.vaultBlob)
    };
    downloadJson("chatgpt-hub-vault-encrypted.json", payload);
  }catch{
    alert("Export failed.");
  }
});

$("importVault").addEventListener("click", ()=> $("importVaultFile").click());
$("importVaultFile").addEventListener("change", async (e)=>{
  const f = e.target.files?.[0]; if(!f) return;
  if(!vaultKey){ alert("Unlock the vault first."); e.target.value=""; return; }
  try{
    const data = JSON.parse(await f.text());
    if(!data.salt || !data.verifier_ct || !data.verifier_iv || !data.vault_blob) throw new Error("Bad file");
    // Temporarily set imported values and verify with current PIN by trying to decrypt verifier using current key derivation process:
    // Note: key depends on salt, so we must ask user to enter the PIN again to derive against imported salt.
    const pin = prompt("Enter your PIN to import this vault file:");
    if(pin === null) throw new Error("Cancelled");
    if(!/^\d{6}$/.test(pin)) throw new Error("Bad PIN");
    const salt = fromB64(data.salt);
    const key = await deriveKey(pin, salt);
    await decryptJson(key, {iv:data.verifier_iv, ct:data.verifier_ct}); // verify pin works for imported file

    // Commit import
    localStorage.setItem(LS.vaultSalt, data.salt);
    localStorage.setItem(LS.vaultVerifier, data.verifier_ct);
    localStorage.setItem(LS.vaultVerifierIv, data.verifier_iv);
    localStorage.setItem(LS.vaultBlob, data.vault_blob);

    // Refresh unlocked view with imported data
    vaultKey = key;
    vaultData = await loadVault();
    loadVaultFieldsToUI(vaultData.fields);
    toast($("vaultSaveStatus"), "Imported vault (encrypted).");
  }catch(err){
    alert("Import failed.");
  }finally{
    e.target.value="";
  }
});

// Initial renders
renderQuickLinks();
renderDownloads();
renderConvos();
ensureVaultInitialized().catch(()=>{});
showLocked();

