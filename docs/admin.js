/* Green Vision admin page.

   Sign-in is by email: a six-digit code, or the button in the same email.
   The session token lives in sessionStorage (this tab only, gone when it
   closes) and the page signs itself out after 30 idle minutes. Everything
   the API returns is escaped before it reaches the page. */
"use strict";

// Not to be shown inside another site's frame (clickjacking). Pages cannot
// send a frame-ancestors header, so the page refuses to draw instead.
if (window.top !== window.self) { document.documentElement.className = "framed"; throw new Error("framed"); }

// Local testing serves the page and a stand-in API from one origin.
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin
                                                                  : "https://green-vision-api.greenvision-rk.workers.dev";
const IDLE_MS = 30 * 60 * 1000;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let token = null, me = null, users = [], status = null, pendingEmail = "", pendingLink = "";

function when(ts) {
  if (!ts) return "—";
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  const d = Math.floor(s / 86400);
  if (d < 30) return d + (d === 1 ? " day ago" : " days ago");
  return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
const stamp = ts => ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

async function readJson(r) {
  const text = await r.text();
  try { return JSON.parse(text); }
  catch (e) {
    throw new Error(/^\s*</.test(text) ? "the API returned a web page instead of data" : "unreadable answer (HTTP " + r.status + ")");
  }
}
/* Every admin call. A body makes it a POST. 401 signs out. */
async function api(path, body, raw) {
  const opt = { headers: { Authorization: "Bearer " + token }, cache: "no-store" };
  if (body !== undefined) {
    opt.method = "POST";
    if (raw) { opt.body = body.data; Object.assign(opt.headers, body.headers); }
    else { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  }
  const r = await fetch(API + path, opt);
  if (r.status === 401) { signOut(true); throw new Error("signed out — please sign in again"); }
  const j = await readJson(r);
  if (!r.ok) throw new Error(j.message || j.error || ("HTTP " + r.status));
  return j;
}
const pub = (path, body) => fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body), cache: "no-store" }).then(async r => ({ status: r.status, j: await readJson(r) }));

/* ---------------- sign-in ---------------- */
function show(step) {
  ["stepEmail", "stepCode", "stepLink"].forEach(id => $(id).classList.toggle("hide", id !== step));
  $("err").textContent = "";
}
$("sendCode").onclick = async () => {
  const email = $("em").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { $("err").textContent = "Type your email address."; return; }
  $("sendCode").disabled = true; $("err").textContent = "";
  try {
    const { status: s, j } = await pub("/admin/auth/request", { email });
    if (s !== 200) { $("err").textContent = j.error || ("HTTP " + s); return; }
    pendingEmail = email;
    $("codeMsg").textContent = j.message + " Type the code here, or press the button in the email.";
    show("stepCode"); $("code").focus();
  } catch (e) { $("err").textContent = "Could not reach the server — " + e.message; }
  finally { $("sendCode").disabled = false; }
};
$("em").addEventListener("keydown", e => { if (e.key === "Enter") $("sendCode").click(); });
$("code").addEventListener("keydown", e => { if (e.key === "Enter") $("verify").click(); });
$("back").onclick = () => show("stepEmail");
$("verify").onclick = () => finish({ email: pendingEmail, code: $("code").value.replace(/\D/g, "") }, $("verify"));
$("useLink").onclick = () => finish({ link: pendingLink }, $("useLink"));

async function finish(body, btn) {
  btn.disabled = true; $("err").textContent = "";
  try {
    const { status: s, j } = await pub("/admin/auth/verify", body);
    if (s !== 200 || !j.token) { $("err").textContent = j.error || ("HTTP " + s); if (body.link) show("stepEmail"); return; }
    token = j.token; pendingLink = ""; $("code").value = "";
    try { sessionStorage.setItem("gv_admin", token); } catch (e) {}
    await start();
  } catch (e) { $("err").textContent = "Could not reach the server — " + e.message; }
  finally { btn.disabled = false; }
}

async function signOut(quiet, all) {
  if (token && !quiet) {
    try { await fetch(API + "/admin/signout", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ all: !!all }) }); } catch (e) {}
  }
  token = null; me = null; status = null; users = [];
  $("who").textContent = "";
  try { sessionStorage.removeItem("gv_admin"); } catch (e) {}
  $("sheet").innerHTML = ""; $("sheetWrap").classList.add("hide");
  $("keyShow").textContent = ""; $("keyShow").classList.add("hide");
  $("app").classList.add("hide"); $("loginBox").classList.remove("hide");
  show("stepEmail");
}
$("out").onclick = () => signOut(false, false);
$("outAll").onclick = () => { if (confirm("End every admin session for your address, on every device?")) signOut(false, true); };

let idle = null;
function bump() { clearTimeout(idle); if (token) idle = setTimeout(() => { signOut(false); $("err").textContent = "Signed out after 30 minutes without activity."; }, IDLE_MS); }
["click", "keydown", "mousemove", "touchstart"].forEach(ev => document.addEventListener(ev, bump, { passive: true }));

/* ---------------- tabs ---------------- */
const LOADERS = {
  overview: loadOverview, users: loadUsers, invite: loadInvites, release: loadNotice, patch: loadPatch, kits: loadKits,
  field: loadField, shop: loadShop, mail: loadMail, reviews: loadReviews, traffic: loadTrafficKey,
  access: loadAccess, audit: loadAudit
};
let current = "overview";
function openTab(name) {
  if (!LOADERS[name]) name = "overview";
  current = name;
  for (const b of $("tabs").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const s of document.querySelectorAll("section[role=tabpanel]")) s.classList.toggle("hide", s.id !== "tab-" + name);
  if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
  LOADERS[name]().catch(e => console.warn(name, e));
}
for (const b of $("tabs").querySelectorAll("button")) b.onclick = () => openTab(b.dataset.tab);
$("refresh").onclick = () => { status = null; openTab(current); };

async function start() {
  me = await api("/admin/whoami");
  $("who").textContent = me.user + " · " + me.role;
  for (const b of document.querySelectorAll("[data-owner]")) b.classList.toggle("hide", me.role !== "owner");
  $("loginBox").classList.add("hide"); $("app").classList.remove("hide");
  bump();
  const want = (location.hash || "").slice(1);
  openTab(LOADERS[want] && !(want === "access" && me.role !== "owner") ? want : "overview");
}

/* ---------------- overview ---------------- */
const tile = (k, v, s, cls) => `<div class="tile ${cls || ""}"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div><div class="s">${s || ""}</div></div>`;
async function getStatus(force) { if (!status || force) status = await api("/admin/status"); return status; }
async function loadOverview() {
  const s = await getStatus(true);
  $("ovAt").textContent = "Live from the API · " + stamp(s.at);
  const p = s.patch || {}, n = s.notice || {}, a = s.accounts, f = s.field;
  let mailTile = tile("Mail", s.mail.provider ? s.mail.provider : "none", "checking Brevo…");
  $("ovTiles").innerHTML = [
    tile("Studio patch", p.version || "none", p.version ? "set " + esc(when(p.updated)) + (p.min_app ? " · needs app " + esc(p.min_app) : "") : "copies run the studio they shipped with"),
    tile("Notice", n.killed ? "APP DISABLED" : (n.title || n.message ? "live" : "none"),
         esc(n.title || "") + (n.only ? " · only " + esc(n.only) : "") + (n.updated ? " · " + esc(when(n.updated)) : ""), n.killed ? "bad" : ""),
    tile("Installer floor", n.min || "none", "newest " + esc(n.latest || "—") + (n.min_managed ? " · managed " + esc(n.min_managed) : "") + " · Mac floor " + esc(n.min_mac || "none")),
    tile("Accounts", a.total, a.signed_in_ever + " ever signed in · " + a.revoked + " revoked"),
    tile("Active users", a.active_7d, a.active_24h + " today · " + a.active_30d + " in 30 days · " + a.with_live_session + " with a live session"),
    tile("Hubs online", f.hubs.online_15m + " / " + f.hubs.total, f.hubs.seen_24h + " uploaded in 24 h"),
    tile("Readings", f.readings.total, f.readings.last_24h + " in 24 h · last " + esc(when(f.readings.last_received))),
    tile("Kit codes", f.codes.activated + " / " + f.codes.total, "activated · " + f.codes.revoked + " withdrawn"),
    tile("Shop orders", s.shop.total, s.shop.recent[0] ? "newest " + esc(when(s.shop.recent[0].at)) : "none yet",
         s.shop.recent.some(o => o.mail_error) ? "warn" : ""),
    `<div id="ovMail">${mailTile}</div>`,
    tile("Worker errors", s.errors.last_24h, "in the last 24 h", s.errors.last_24h ? "warn" : "")
  ].join("");
  $("ovErrors").innerHTML = s.errors.recent.length ? s.errors.recent.map(e =>
    `<tr><td>${esc(stamp(e.ts))}</td><td class="mono">${esc(e.method)} ${esc(e.path)}</td><td>${esc(e.status)}</td><td>${esc(e.msg)}</td></tr>`).join("")
    : `<tr><td colspan="4" class="mut">No errors recorded.</td></tr>`;
  api("/admin/mailquota").then(q => {
    $("ovMail").innerHTML = tile("Mail left today", q.left_today == null ? "?" : q.left_today, "of " + q.daily_cap + " · " + (q.sent_today ?? "?") + " sent today",
      q.left_today != null && q.left_today < 50 ? "warn" : "");
  }).catch(e => { $("ovMail").innerHTML = tile("Mail", "?", esc(e.message), "warn"); });
}

/* ---------------- users ---------------- */
const PROFILE_FIELDS = [
  ["name", "Name", "Shown on published designs and exported bills of quantities"],
  ["org", "Organisation", "Shown alongside the name on published work"],
  ["orgType", "Kind of organisation", "Collected only — the app does not act on it"],
  ["role", "Role", "Collected only — the app does not act on it"],
  ["city", "City or ward", "Used to decide whether this is a first-time reader"],
  ["state", "State", "Chooses which land-value register the Cost tab quotes"],
  ["lang", "Language", "Sets the interface language on sign-in"],
  ["goal", "Usual scheme", "Sets what the Studio opens on"],
  ["scale", "Typical site size", "Sets the size the site finder looks for"],
  ["priority", "Biggest problem", "Collected only — nothing reads it"]
];
function profileGrid(p) {
  return `<div class="profgrid">${PROFILE_FIELDS.map(([k, label, use]) => `<div><div class="k">${esc(label)}</div>
    <div class="v">${p[k] ? esc(String(p[k])) : '<span class="mut">not answered</span>'}</div><div class="u">${esc(use)}</div></div>`).join("")}</div>`;
}
async function loadUsers() {
  const j = await api("/admin/users");
  users = j.users || [];
  const s = await getStatus();
  $("usTiles").innerHTML = tile("Accounts", users.length, "") + tile("Signed in at least once", users.filter(u => u.sign_ins > 0).length, "") +
    tile("Active this week", s.accounts.active_7d, "") +
    tile("Projects saved", users.reduce((n, u) => n + (u.counts.projects || 0), 0), "");
  const canWrite = me.scope === "write";
  $("rows").innerHTML = users.length ? users.map((u, i) => {
    const p = u.profile || {};
    return `<tr>
      <td><b>${esc(p.name || "—")}</b><div class="mut">${esc(u.email)}</div></td>
      <td>${esc(p.org || "—")}<div class="mut">${esc([p.role, p.orgType].filter(Boolean).join(" · "))}</div></td>
      <td>${esc([p.city, p.state].filter(Boolean).join(", ") || "—")}</td>
      <td>${u.sign_ins ? `<span class="pill">${esc(u.sign_ins)}</span>` : '<span class="mut">never</span>'}</td>
      <td>${esc(u.counts.projects)} projects<div class="mut">${esc(u.counts.chats)} chat · ${esc(u.counts.history)} searches</div></td>
      <td>${esc(when(u.last_seen || u.created))}</td>
      <td>${u.revoked ? `<span class="pill bad" title="${esc(u.revoked_reason || "no reason recorded")}">Revoked</span>
          ${canWrite ? `<div><button class="lnk" data-restore="${i}">Restore access</button></div>` : ""}`
        : (canWrite ? `<button class="lnk bad" data-revoke="${i}">Revoke access</button>` : "")}
        <div><button class="lnk" data-detail="${i}">Full profile</button></div></td></tr>
      <tr class="detail" id="d-${i}" hidden><td colspan="7">${profileGrid(p)}</td></tr>`;
  }).join("") : `<tr><td colspan="7" class="mut">No accounts yet.</td></tr>`;
  for (const b of document.querySelectorAll("[data-detail]")) b.onclick = () => {
    const row = $("d-" + b.dataset.detail); row.hidden = !row.hidden; b.textContent = row.hidden ? "Full profile" : "Hide profile";
  };
  for (const b of document.querySelectorAll("[data-revoke]")) b.onclick = () => setAccess(users[+b.dataset.revoke].email, true);
  for (const b of document.querySelectorAll("[data-restore]")) b.onclick = () => setAccess(users[+b.dataset.restore].email, false);
}
async function setAccess(email, revoke) {
  let reason = "";
  if (revoke) {
    if (!confirm("Revoke Green Vision access for " + email + "?\n\nTheir saved projects are kept and come back if you restore access.")) return;
    reason = prompt("Reason (optional) — shown to them in the app:", "") || "";
  } else if (!confirm("Restore access for " + email + "?")) return;
  try { await api("/admin/revoke", { email, revoked: revoke, reason: reason.trim() }); await loadUsers(); }
  catch (e) { alert(e.message); }
}
$("csv").onclick = () => {
  const head = ["email", "name", "organisation", "orgType", "role", "city", "state", "language", "usual_scheme",
    "typical_site_size", "biggest_problem", "sign_ins", "projects", "chats", "history", "created", "last_seen"];
  // A leading = + - @ makes a spreadsheet run the cell as a formula; quote it out.
  const cell = v => { let s = String(v == null ? "" : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const body = users.map(u => { const p = u.profile || {};
    return [u.email, p.name, p.org, p.orgType, p.role, p.city, p.state, p.lang, p.goal, p.scale, p.priority,
      u.sign_ins, u.counts.projects, u.counts.chats, u.counts.history,
      u.created ? new Date(u.created).toISOString() : "", u.last_seen ? new Date(u.last_seen).toISOString() : ""].map(cell).join(","); });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head.join(","), ...body].join("\n")], { type: "text/csv" }));
  a.download = "green-vision-users.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---------------- invite ---------------- */
/* The invitations already sent, read from the audit log so the list is the
   same on every device and for every admin. */
async function loadInvites() {
  const j = await api("/admin/audit?limit=500");
  const rows = (j.events || []).filter(e => e.action === "invited").slice(0, 50);
  $("ivRows").innerHTML = rows.length ? rows.map(e => `<tr><td>${esc(stamp(e.ts))}</td><td>${esc(e.detail)}</td><td class="mut">by ${esc(e.who)}</td></tr>`).join("")
    : `<tr><td colspan="3" class="mut">No invitations sent from the admin page yet.</td></tr>`;
}
$("ivSend").onclick = async () => {
  const email = $("ivEmail").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { $("ivMsg").textContent = "Type their email address."; return; }
  const edition = $("ivEdition").value;
  if (!confirm("Email an invitation to " + email + " (" + edition + " edition)?")) return;
  $("ivSend").disabled = true; $("ivMsg").textContent = "Sending…";
  try {
    const v = id => $(id).value.trim();
    const j = await api("/admin/invite", { email, name: v("ivName"), org: v("ivOrg"), role: v("ivRole"),
      city: v("ivCity"), state: v("ivState"), note: v("ivNote"), edition });
    $("ivMsg").textContent = "Sent to " + j.sent + (j.isNew ? " (new account)." : " (they already had an account).");
    ["ivEmail", "ivName", "ivOrg", "ivRole", "ivCity", "ivState", "ivNote"].forEach(id => { $(id).value = ""; });
    status = null; loadInvites();
  } catch (e) { $("ivMsg").textContent = "Not sent — " + e.message; }
  finally { $("ivSend").disabled = false; }
};

/* ---------------- release & notice ---------------- */
async function loadNotice() {
  try {
    const view = p => fetch(API + "/app/notice?v=0.0.0&platform=" + p + "&cb=" + Date.now(), { cache: "no-store" }).then(readJson);
    const [w, m] = await Promise.all([view("win32"), view("darwin")]);
    const n = Object.assign({}, w, { min_mac: m.min || "", latest_mac: m.latest || "", title_other: m.title || "",
      file_mac: (m.file && m.file !== m.download) ? m.file : "" });
    $("bTitle").value = n.title || ""; $("bMsg").value = n.message || ""; $("bLatest").value = n.latest || "";
    $("bMin").value = n.min || ""; $("bMinMac").value = n.min_mac || ""; $("bTitleOther").value = n.title_other || "";
    $("bFileMac").value = n.file_mac || ""; $("bLatestMac").value = n.latest_mac || ""; $("bFile").value = n.file || "";
    $("bSize").value = n.size || ""; $("bSha").value = n.sha256 || ""; $("bOnly").value = n.only || "";
    $("bKill").checked = !!n.killed;
    $("bState").textContent = n.killed ? "The app is currently DISABLED for everyone."
      : ((n.message || n.title) ? "A message is live (set " + when(n.updated) + ")." : "No message is live.");
    $("bState").style.color = n.killed ? "#b91c1c" : "";
    if (n.only) $("bState").textContent += "  (test — only " + n.only + " sees it)";
  } catch (e) { $("bState").textContent = "Could not read the current message."; }
}
async function postNotice(body, doneMsg) {
  $("bState").textContent = "Saving…"; $("bState").style.color = "";
  try { await api("/admin/notice", body); status = null; await loadNotice(); if (doneMsg) $("bState").textContent = doneMsg; }
  catch (e) { $("bState").textContent = "Failed — " + e.message; }
}
$("bSend").onclick = () => {
  const kill = $("bKill").checked;
  if (kill && !confirm("Disable Green Vision on every machine that can reach the internet?\n\nNobody can use the app until you clear this.")) return;
  if (!kill && !($("bTitle").value.trim() || $("bMsg").value.trim() || $("bMin").value.trim())) {
    $("bState").textContent = "Nothing to send — add a headline or a message."; return;
  }
  if (!confirm("Send this to every installed app" + ($("bOnly").value.trim() ? " (only " + $("bOnly").value.trim() + ")" : "") + "?")) return;
  const v = id => $(id).value.trim();
  postNotice({ killed: kill, title: v("bTitle"), message: v("bMsg"), latest: v("bLatest"), min: v("bMin"),
    min_mac: v("bMinMac"), latest_mac: v("bLatestMac"), title_other: v("bTitleOther"), file_mac: v("bFileMac"),
    file: v("bFile"), size: v("bSize"), sha256: v("bSha"), only: v("bOnly") });
};
const keepRelease = () => ({ file: $("bFile").value.trim(), size: $("bSize").value.trim(), sha256: $("bSha").value.trim() });
$("bClear").onclick = () => { if (confirm("Clear the message? The installer details stay.")) postNotice(Object.assign({ killed: false, title: "", message: "",
  latest: "", min: "", min_mac: "", latest_mac: "", only: "" }, keepRelease())); };
$("bWipe").onclick = () => {
  if (!confirm("Delete every message shown in Green Vision, including the update prompt and the kill switch?\n\nAccounts and projects are not affected.")) return;
  postNotice(Object.assign({ killed: false, title: "", message: "", latest: "", min: "", only: "" }, keepRelease()), "All messages deleted.");
};

/* ---------------- patch ---------------- */
async function loadPatch() {
  try {
    const p = (await api("/admin/patch")).patch || {};
    ["pVer", "pUrl", "pSha", "pBytes", "pMinApp", "pNotes"].forEach((id, i) => { $(id).value = p[["version", "url", "sha256", "bytes", "min_app", "notes"][i]] || ""; });
    $("pNow").textContent = p.version ? "Studio " + p.version + " is live (" + Math.round((p.bytes || 0) / 1024) + " KB, set " + when(p.updated) + ")."
                                      : "No patch is live. Installed copies run the studio they shipped with.";
  } catch (e) { $("pNow").textContent = "Could not read the current patch: " + e.message; }
}
$("pClear").onclick = async () => {
  if (!confirm("Withdraw the patch? Copies that already applied it keep it.")) return;
  try { await api("/admin/patch", { clear: true }); status = null; await loadPatch(); $("pNow").textContent = "Withdrawn."; }
  catch (e) { $("pNow").textContent = e.message; }
};
$("pSave").onclick = async () => {
  const sha = $("pSha").value.trim().toLowerCase(), url = $("pUrl").value.trim();
  if (!/^[0-9a-f]{64}$/.test(sha)) { $("pNow").textContent = "The SHA-256 must be 64 hex characters."; return; }
  if (!/^https:\/\/rkthegoat837\.github\.io\//.test(url)) { $("pNow").textContent = "The URL must be on https://rkthegoat837.github.io/."; return; }
  $("pSave").disabled = true; $("pNow").textContent = "Checking the file at that URL…";
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) { $("pNow").textContent = "That URL returned HTTP " + r.status + ". Push the Pages repo first."; return; }
    const buf = await r.arrayBuffer();
    const got = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map(b => b.toString(16).padStart(2, "0")).join("");
    if (got !== sha) { $("pNow").textContent = "The file hashes to " + got.slice(0, 16) + "…, not the hash you pasted. Not published."; return; }
    if (!confirm("Publish studio " + $("pVer").value.trim() + " to every installed copy?")) return;
    await api("/admin/patch", { version: $("pVer").value.trim(), url, sha256: sha, bytes: buf.byteLength,
      min_app: $("pMinApp").value.trim(), notes: $("pNotes").value.trim() });
    status = null; await loadPatch(); $("pNow").textContent = "Published. Installed copies pick it up at their next start.";
  } catch (e) { $("pNow").textContent = "Could not publish: " + e.message; }
  finally { $("pSave").disabled = false; }
};

/* ---------------- kit codes ---------------- */
async function loadKits() {
  const j = await api("/admin/kitcodes");
  const k = j.kits || [];
  $("kTiles").innerHTML = tile("Kits", k.length, "") + tile("Activated", k.filter(x => x.state === "activated").length, "") +
    tile("Unused", k.filter(x => x.state === "unused").length, "") + tile("Withdrawn", k.filter(x => x.state === "withdrawn").length, "");
  const canWrite = me.scope === "write";
  $("kRows").innerHTML = k.length ? k.map(x => `<tr><td class="mono"><b>${esc(x.kit)}</b></td><td>${esc(stamp(x.created))}</td>
    <td><span class="pill ${x.state === "activated" ? "" : x.state === "withdrawn" ? "bad" : "grey"}">${esc(x.state)}</span>${x.at ? ' <span class="mut">' + esc(when(x.at)) + "</span>" : ""}</td>
    <td>${esc(x.account || "")}</td>
    <td>${canWrite && x.state !== "withdrawn" ? `<button class="lnk bad" data-wd="${esc(x.kit)}">Withdraw</button>` : ""}</td></tr>`).join("")
    : `<tr><td colspan="5" class="mut">No kits yet.</td></tr>`;
  for (const b of document.querySelectorAll("[data-wd]")) b.onclick = async () => {
    const kit = b.dataset.wd;
    if (!confirm("Withdraw " + kit + "?\n\nIts code stops working, and if an account activated it, that account loses the field kit.")) return;
    try { await api("/admin/kitcodes/revoke", { kit }); await loadKits(); } catch (e) { alert(e.message); }
  };
}
$("kMake").onclick = async () => {
  if ($("sheet").children.length && !confirm("The sheet on screen will be replaced, and its codes cannot be shown again. Printed it already?")) return;
  if (!confirm("Make 10 new field-kit codes?")) return;
  $("kMake").disabled = true; $("kState").textContent = "Making codes…";
  try {
    const j = await api("/admin/kitcodes", { count: 10 });
    renderSheet(j.codes);
    $("kState").textContent = "Made " + j.codes[0].kit + " to " + j.codes[j.codes.length - 1].kit + ". Print the sheet now.";
    status = null; await loadKits();
  } catch (e) { $("kState").textContent = "Failed — " + e.message; }
  finally { $("kMake").disabled = false; }
};
const GV_MARK = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#fff"/>
  <path d="M24 9C17 11 13 17 13 24c0 7 7 12.5 11 16c4-3.5 11-9 11-16 0-7-4-13-11-15z" fill="#0e9f6e"/>
  <path d="M24 15v18M24 20l-5-3M24 24l5-3M24 28l-5-3" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none"/></svg>`;
function renderSheet(codes) {
  $("sheet").innerHTML = codes.map(c => `<div class="kc"><div class="st">
      <div class="bar">${GV_MARK}<div class="bn"><b>Green Vision</b><span>Field kit access code</span></div>
        <div class="kid">${esc(c.kit)}</div></div>
      <div class="bd"><div class="lb">Activation code</div><div class="cd">${esc(c.code)}</div>${Code128.svg(c.code, 50)}</div>
      <div class="ft"><span>Green Vision app &rsaquo; <b>Field kit</b> &rsaquo; <b>Activate</b>, then enter this code.</span>
        <span class="one">One account only</span></div></div></div>`).join("");
  $("sheetWrap").classList.remove("hide");
}
$("kPrint").onclick = () => window.print();
$("kClear").onclick = () => {
  if (!confirm("Clear the sheet? These codes cannot be shown again.")) return;
  $("sheet").innerHTML = ""; $("sheetWrap").classList.add("hide"); $("kState").textContent = "";
};
window.addEventListener("beforeunload", e => { if ($("sheet").children.length) { e.preventDefault(); e.returnValue = ""; } });

/* ---------------- field kit ---------------- */
async function loadField() {
  const f = (await getStatus(true)).field;
  $("fTiles").innerHTML = tile("Hubs", f.hubs.total, "") + tile("Online now", f.hubs.online_15m, "uploaded in the last 15 min") +
    tile("Uploaded today", f.hubs.seen_24h, "") + tile("Readings", f.readings.total, f.readings.last_7d + " in 7 days");
  const now = Date.now();
  $("fRows").innerHTML = f.hubs.list.length ? f.hubs.list.map(h => {
    const age = h.last_seen ? now - h.last_seen : Infinity;
    const dot = age < 15 * 60e3 ? "on" : age < 864e5 ? "mid" : "off";
    return `<tr><td><span class="dot ${dot}"></span><b class="mono">${esc(h.hub)}</b><div class="mut mono">${esc(h.id)}</div></td>
      <td>${esc(h.owner)}</td><td>${esc(h.fw || "—")}</td><td>${esc(stamp(h.created))}</td><td>${esc(when(h.last_seen))}</td></tr>`;
  }).join("") : `<tr><td colspan="5" class="mut">No Hub has been registered yet.</td></tr>`;
}

/* ---------------- shop ---------------- */
async function loadShop() {
  const s = await getStatus(true);
  $("sRows").innerHTML = s.shop.recent.length ? s.shop.recent.map(o => `<tr>
    <td class="mono"><b>${esc(o.id)}</b> ${o.test ? '<span class="pill grey">TEST</span>' : ""}</td><td>${esc(stamp(o.at))}</td>
    <td>${esc(o.name)}<div class="mut">${esc(o.email)} · ${esc(o.city)}</div></td>
    <td>${(o.items || []).map(i => esc(i.qty + " × " + i.name)).join("<br>")}</td>
    <td>${o.mail_error ? '<span class="pill bad">failed</span> <span class="mut">' + esc(o.mail_error) + "</span>" : '<span class="pill">sent</span>'}</td></tr>`).join("")
    : `<tr><td colspan="5" class="mut">No orders yet.</td></tr>`;
}

/* ---------------- mail ---------------- */
async function loadMail(who) {
  $("mVerdict").textContent = "Asking Brevo…";
  const [q, d] = await Promise.all([
    api("/admin/mailquota").catch(e => ({ error: e.message })),
    api("/admin/maildiag" + (who ? "?email=" + encodeURIComponent(who) : "")).catch(e => ({ error: e.message }))]);
  $("mTiles").innerHTML =
    tile("Left today", q.error ? "?" : (q.left_today ?? "?"), q.error ? esc(q.error) : "of " + q.daily_cap + " · " + (q.sent_today ?? "?") + " sent", q.left_today != null && q.left_today < 50 ? "warn" : "") +
    tile("Sender", d.error ? "?" : (d.sender_verified ? "verified" : "NOT verified"), esc(d.sender || ""), d.sender_verified === false ? "bad" : "") +
    tile("Relay", d.error ? "?" : (d.relay_enabled === false ? "DISABLED" : "enabled"), "Brevo transactional", d.relay_enabled === false ? "bad" : "") +
    tile("Blocked addresses", d.error ? "?" : d.blocked_count, "bounces and complaints");
  $("mVerdict").textContent = d.error ? "Could not ask Brevo: " + d.error : d.verdict;
  $("mRows").innerHTML = (d.recent_events || []).slice(0, 40).map(e => `<tr><td>${esc(stamp(Date.parse(e.at)))}</td><td>${esc(e.event)}</td><td>${esc(e.to)}</td><td>${esc(e.reason || "")}</td></tr>`).join("")
    || `<tr><td colspan="4" class="mut">No recent events.</td></tr>`;
}
$("mDiag").onclick = () => loadMail($("mWho").value.trim().toLowerCase());

/* ---------------- reviews ---------------- */
async function loadReviews() {
  const j = await fetch(API + "/app/reviews", { cache: "no-store" }).then(readJson);
  const rows = j.reviews || [];
  $("rvList").innerHTML = rows.length ? rows.map(x => `<div class="row" style="border-top:1px solid var(--line);padding-top:6px;margin-top:6px">
      <b>${esc(x.name || "Anonymous")}</b><span class="mut">${esc((x.text || x.caption || "").slice(0, 70))}</span>
      <button class="ghost danger" style="margin-left:auto" data-del="${esc(x.id)}">Remove</button></div>`).join("")
    : '<p class="d">No reviews published yet.</p>';
  for (const b of $("rvList").querySelectorAll("[data-del]")) b.onclick = async () => {
    if (!confirm("Remove this review?")) return;
    try { await api("/admin/reviews", { delete: b.dataset.del }); loadReviews(); } catch (e) { alert(e.message); }
  };
}
$("rvAdd").onclick = async () => {
  const f = $("rvFile").files && $("rvFile").files[0];
  $("rvState").textContent = "Publishing…";
  try {
    let media = "";
    if (f) {
      if (f.size > 32 * 1024 * 1024) { $("rvState").textContent = "That file is over 32 MB. Compress it first."; return; }
      $("rvState").textContent = "Uploading " + Math.round(f.size / 1048576) + " MB…";
      media = (await api("/admin/reviews/media", { data: f, headers: { "Content-Type": "application/octet-stream", "X-GV-Filename": f.name } }, true)).media;
    }
    await api("/admin/reviews", { name: $("rvName").value.trim(), role: $("rvRole").value.trim(), stars: $("rvStars").value,
      text: $("rvText").value.trim(), caption: $("rvCap").value.trim(), media });
    ["rvName", "rvRole", "rvStars", "rvText", "rvCap", "rvFile"].forEach(id => { $(id).value = ""; });
    $("rvState").textContent = "Published." + (media ? " Pages takes a minute to serve new media." : "");
    loadReviews();
  } catch (e) { $("rvState").textContent = "Failed — " + e.message; }
};

/* ---------------- traffic key ---------------- */
async function loadTrafficKey() {
  const j = await api("/admin/traffic-key");
  $("tkState").textContent = j.set ? "A key is set (" + (j.hint || "") + ") — saved by " + (j.by || "?") : "No key set — traffic stays modelled.";
  $("tkKey").value = "";
}
$("tkSave").onclick = async () => {
  $("tkState").textContent = "Saving…";
  try { await api("/admin/traffic-key", { key: $("tkKey").value.trim() }); await loadTrafficKey(); }
  catch (e) { $("tkState").textContent = "Failed — " + e.message; }
};

/* ---------------- admins & keys ---------------- */
async function loadAccess() {
  if (me.role !== "owner") return;
  const [a, k, sec] = await Promise.all([api("/admin/admins"), api("/admin/keys"), api("/admin/security")]);
  $("aRows").innerHTML = a.admins.map(x => `<tr><td><b>${esc(x.email)}</b>${x.email === me.user ? ' <span class="mut">(you)</span>' : ""}</td>
    <td><span class="pill ${x.role === "owner" ? "" : "grey"}">${esc(x.role)}</span></td>
    <td class="mut">${x.fixed ? "set on the Worker" : esc((x.added_by || "") + " · " + when(x.at))}</td>
    <td>${x.fixed ? "" : `<button class="lnk" data-role="${esc(x.email)}" data-to="${x.role === "owner" ? "admin" : "owner"}">Make ${x.role === "owner" ? "admin" : "owner"}</button>
      · <button class="lnk bad" data-rm="${esc(x.email)}">Remove</button>`}</td></tr>`).join("");
  for (const b of document.querySelectorAll("[data-rm]")) b.onclick = () => changeAdmin({ email: b.dataset.rm, remove: true },
    "Remove " + b.dataset.rm + " as an administrator? Their sessions end now.");
  for (const b of document.querySelectorAll("[data-role]")) b.onclick = () => changeAdmin({ email: b.dataset.role, role: b.dataset.to },
    "Make " + b.dataset.role + " " + (b.dataset.to === "owner" ? "an owner" : "an admin") + "?");

  $("keyRows").innerHTML = k.keys.length ? k.keys.map(x => `<tr><td><b>${esc(x.name)}</b><div class="mut mono">${esc(x.id)}</div></td>
    <td><span class="pill ${x.scope === "write" ? "bad" : "grey"}">${esc(x.scope)}</span></td><td>${esc(x.created_by)}</td>
    <td>${esc(stamp(x.expires))}</td><td>${esc(when(x.last_used))}</td>
    <td><button class="lnk bad" data-key="${esc(x.id)}">Revoke</button></td></tr>`).join("")
    : `<tr><td colspan="6" class="mut">No keys.</td></tr>`;
  for (const b of document.querySelectorAll("[data-key]")) b.onclick = async () => {
    if (!confirm("Revoke this key? Anything using it stops at once.")) return;
    try { await api("/admin/keys", { revoke: b.dataset.key }); loadAccess(); } catch (e) { alert(e.message); }
  };
  $("pwState").textContent = sec.password_login_retired ? "Retired. Only email sign-in works."
    : sec.password_login_configured ? "Still on: the old username and password can sign in (as an admin, never an owner). Retire it once email sign-in works for you."
    : "Off: no username and password are set on the Worker.";
  $("pwRetire").classList.toggle("hide", !!sec.password_login_retired);
}
async function changeAdmin(body, q) {
  if (!confirm(q)) return;
  try { await api("/admin/admins", body); $("aState").textContent = "Saved."; loadAccess(); }
  catch (e) { $("aState").textContent = e.message; }
}
$("aAdd").onclick = () => {
  const email = $("aEmail").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { $("aState").textContent = "Type their email address."; return; }
  changeAdmin({ email, role: $("aRole").value }, "Add " + email + " as " + ($("aRole").value === "owner" ? "an owner" : "an admin") + "?")
    .then(() => { $("aEmail").value = ""; });
};
$("keyMake").onclick = async () => {
  const scope = $("keyScope").value;
  if (!confirm("Make a " + scope + " key called \"" + $("keyName").value.trim() + "\"?" + (scope === "write" ? "\n\nA write key can change notices, patches and kit codes." : ""))) return;
  try {
    const j = await api("/admin/keys", { name: $("keyName").value.trim(), scope, days: $("keyDays").value });
    $("keyShow").innerHTML = `<b>Copy this key now. It is not shown again.</b><div class="mono" style="margin:8px 0" id="keyText"></div>
      <button class="ghost" id="keyCopy">Copy</button> <button class="ghost" id="keyHide">I have saved it</button>`;
    $("keyText").textContent = j.key;
    $("keyShow").classList.remove("hide");
    $("keyCopy").onclick = () => navigator.clipboard.writeText(j.key).then(() => { $("keyCopy").textContent = "Copied"; });
    $("keyHide").onclick = () => { $("keyShow").textContent = ""; $("keyShow").classList.add("hide"); };
    loadAccess();
  } catch (e) { $("keyState").textContent = e.message; }
};
$("pwRetire").onclick = async () => {
  if (!confirm("Retire the old username and password for good?\n\nOnly email sign-in will work, and any password session ends now.")) return;
  try { await api("/admin/security", { retire_password: true }); loadAccess(); } catch (e) { alert(e.message); }
};

/* ---------------- audit ---------------- */
async function loadAudit() {
  const j = await api("/admin/audit?limit=200");
  $("auRows").innerHTML = j.events.length ? j.events.map(e => `<tr><td>${esc(stamp(e.ts))}</td><td>${esc(e.who)}</td>
    <td>${esc(e.via || "")}</td><td>${esc(e.action)}</td><td class="mut">${esc(e.detail || "")}</td></tr>`).join("")
    : `<tr><td colspan="5" class="mut">Nothing yet.</td></tr>`;
}

/* ---------------- boot ---------------- */
// The button in the email lands here as #signin=<token>. It is taken out
// of the address bar at once (so it is not left in history) and only used
// when the person presses the button.
function takeLink() {
  const m = /^#signin=([A-Za-z0-9_-]{20,100})$/.exec(location.hash || "");
  if (!m) return false;
  pendingLink = m[1];
  history.replaceState(null, "", location.pathname);
  $("app").classList.add("hide"); $("loginBox").classList.remove("hide");
  show("stepLink");
  return true;
}
window.addEventListener("hashchange", takeLink);
(function boot() {
  if (takeLink()) return;
  try { token = sessionStorage.getItem("gv_admin") || null; } catch (e) {}
  if (token) start().catch(() => signOut(true));
})();
