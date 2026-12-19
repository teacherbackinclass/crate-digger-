import { db, askPersistent, storageInfo, uid } from "./db.js";
import * as discogs from "./discogs.js";
import * as scanner from "./scanner.js";
import { createShelf } from "./shelf.js";
import { initBuddy, setBuddySound, lineFor } from "./buddy.js";
import { findTown, weatherNow } from "./weather.js";
import { recommend, describe, weatherGreeting } from "./moment.js";
import { initLightsDown, lightsDown } from "./lightsdown.js";
import { initListen, listen } from "./listen.js";
import { feel } from "./feel.js";
import { initHost, host } from "./host.js";
import { initWardrobe, wardrobe } from "./wardrobe.js";
import { initLighting, lighting } from "./lighting.js";
import { dustOf, dustLayer, dustWords, attachWipe, wipeHint, cleanLine, dustClock, idleDays } from "./dust.js";
import { initNowPlaying, nowPlaying } from "./nowplaying.js";
import { factFor } from "./facts.js";
import * as notice from "./notice.js";
import { initBackup, backup } from "./backup.js";

const VERSION = "2.18.0";

/* =================== State =================== */
let records = [];
const settings = { token: "", username: "", sync: false, sound: true, groupBy: "genre", sortBy: "artist", mode: "rack", lights: "dark", buddySound: false, town: "", townLat: null, townLon: null, townUnit: "" };
const ui = { view: "scan", category: "__all", search: "", attention: false, flipAll: false, carId: null, sessionIds: [], sheetId: null };
const photoUrls = new Map();

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const byId = (id) => records.find((r) => r.id === id);

function newRecord(source) {
  return {
    id: uid(), source, status: "queued", note: "",
    barcode: source.kind === "barcode" ? source.value : "",
    discogsId: null, artist: "", title: "", year: "", country: "", label: "", catno: "", format: "", vinyl: true,
    genres: [], styles: [], cover: "", back: "", images: [], tracklist: [], url: "", detailed: false,
    candidates: [], shelf: "", notes: "", qty: 1, photoFront: null, photoBack: null, synced: false,
    addedAt: new Date().toISOString()
  };
}

function needsLook(r) { return r.status === "pick" || r.status === "notfound" || r.status === "error" || r.status === "queued"; }
function displayArtist(r) { return r.artist || (r.status === "looking" || r.status === "queued" ? "Looking up…" : "Unknown artist"); }
function displayTitle(r) {
  if (r.title) return r.title;
  if (r.source.kind === "barcode") return r.source.value;
  return r.source.value || "Untitled";
}

/* =================== Storage =================== */
async function dropRecord(r) {
  records = records.filter((x) => x.id !== r.id);
  ui.sessionIds = ui.sessionIds.filter((x) => x !== r.id);
  await db.del("records", r.id);
  for (const p of [r.photoFront, r.photoBack]) if (p) db.del("photos", p);
  if (r.barcode) scanner.forget(r.barcode);
  scheduleRender();
}
let renderQueued = false;
function saveRec(r) {
  db.put("records", r).catch(() => toast("Couldn't save. Is the phone out of space?"));
  scheduleRender();
  wardrobe.check();
  backup.flag();
}
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderAll(); });
}
async function saveSetting(k, v) { settings[k] = v; await db.setMeta(k, v); }

async function photoUrl(id) {
  if (!id) return "";
  if (photoUrls.has(id)) return photoUrls.get(id);
  const row = await db.get("photos", id);
  if (!row) return "";
  const url = URL.createObjectURL(row.blob);
  photoUrls.set(id, url);
  return url;
}
/* Fills in user photos after a render, since they come from IndexedDB asynchronously. */
function hydratePhotos(root) {
  root.querySelectorAll("[data-photo]").forEach(async (el) => {
    const url = await photoUrl(el.dataset.photo);
    if (url && el.isConnected) {
      el.classList.remove("ph", "back-ph");
      el.innerHTML = '<img alt="" src="' + url + '">';
    }
  });
}

/* =================== Album art =================== */
const PALETTE = ["#F26B21", "#F5B700", "#F0447F", "#1FB5A8", "#8E6CEF"];
function hue(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }

/* Every sleeve picture carries its dust, if it has any (see dust.js). */
function art(r, side = "front") {
  const h = artInner(r, side), dust = dustLayer(r);
  return dust ? h.slice(0, -7) + dust + "</span>" : h;
}
function artInner(r, side) {
  const label = esc(r.title || displayTitle(r));
  const photo = side === "front" ? r.photoFront : r.photoBack;
  const remote = side === "front" ? r.cover : r.back;
  let badge = "";
  if (side === "front") {
    if (r.status === "looking") badge = '<span class="badge busy">Looking up</span>';
    else if (r.status === "pick") badge = '<span class="badge">Check pressing</span>';
    else if (r.status === "notfound") badge = '<span class="badge bad">Not found</span>';
    else if (r.status === "error" || r.status === "queued") badge = '<span class="badge bad">Needs lookup</span>';
  }
  if (photo) {
    const known = photoUrls.get(photo);
    if (known) return '<span class="art">' + badge + '<img alt="" src="' + known + '"></span>';
    return '<span class="art ph" data-photo="' + esc(photo) + '" data-label="' + label + '">' + badge + "<span>" + label + "</span></span>";
  }
  if (remote) {
    return '<span class="art" data-label="' + label + '">' + badge + '<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(remote) + '"></span>';
  }
  if (side === "back") {
    const tracks = (r.tracklist || []).slice(0, 14).map((t) => "<li>" + esc(t.pos) + " " + esc(t.title) + "</li>").join("");
    return '<span class="art back-ph"><b>' + esc(displayArtist(r)) + "</b>" +
      (tracks ? "<ol>" + tracks + "</ol>" : "<em>No back cover yet. Open the record and add a photo.</em>") + "</span>";
  }
  return '<span class="art ph" style="--c1:' + hue(r.artist + r.title) + '">' + badge + "<span>" + label + "</span></span>";
}
/* The record inside the sleeve, drawn in its real vinyl colour when Discogs knows it. */
function disc(r, cls = "") {
  const kind = sizeOf(r).kind;
  return '<span class="disc d-' + kind + (cls ? " " + cls : "") + '" style="--vc:' + (r.vinylColor || "#120818") + ";--c1:" + hue(r.artist + r.title) + '" aria-hidden="true"></span>';
}
/* Real sleeve sizes, relative to a 12" LP jacket (12.375 in square), read from the Discogs format text.
   k scales the sleeve. (No CDs for now: anything that isn't clearly a 10" or 7" is a 12".) */
const SLEEVES = {
  lp: { k: 1, label: '12"' },
  ten: { k: 10.227 / 12.375, label: '10"' },
  seven: { k: 7.08 / 12.375, label: '7"' }
};
function formatText(r) { return " " + String(r.format || "").toLowerCase().replace(/[″”“]|''/g, '"') + " "; }
function sizeOf(r) {
  /* A size you picked on the record always wins over Discogs. */
  const kind = r.size && SLEEVES[r.size] ? r.size : detectSize(r).kind;
  return { kind, k: SLEEVES[kind].k, t: spineOf(r), label: SLEEVES[kind].label };
}
/* From the Discogs format text; anything unclear counts as a standard 12" LP. */
function detectSize(r) {
  const f = formatText(r);
  let kind = "lp";
  if (/[^\d]7"|\b7 ?-?inch/.test(f)) kind = "seven";
  else if (/[^\d]10"|\b10 ?-?inch/.test(f)) kind = "ten";
  return { kind, label: SLEEVES[kind].label };
}
/* Spine thickness: one standard width, a little thicker for a gatefold or a double. */
function spineOf(r) {
  const f = formatText(r);
  const qty = Math.max(1, ...[...f.matchAll(/(\d+)\s*[×x]\s/g)].map((m) => Number(m[1]) || 1));
  return (/gatefold/.test(f) || qty > 1) ? 1.3 : 1;
}
function sizeVars(r) { const z = sizeOf(r); return "--k:" + z.k.toFixed(3) + ";--tk:" + z.t.toFixed(2); }

/* A cover that fails to load turns into the placeholder instead of a broken image. */
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const a = img.closest(".art");
  if (!a) return;
  a.classList.add("ph");
  img.replaceWith(Object.assign(document.createElement("span"), { textContent: a.dataset.label || "" }));
}, true);

/* =================== Feedback =================== */
let moodTimer = 0;
function mood(m, line, hold = 900) {
  const sp = $("spindle");
  sp.classList.remove("happy", "sad", "think");
  if (m) sp.classList.add(m);
  if (line) $("bubble").textContent = line;
  clearTimeout(moodTimer);
  if (m === "happy" || m === "sad") moodTimer = setTimeout(() => { sp.classList.remove("happy", "sad", "think"); }, hold);
}
let announceTimer = 0;
function announce(msg) {
  clearTimeout(announceTimer);
  $("announcer").textContent = "";
  announceTimer = setTimeout(() => { $("announcer").textContent = msg; }, 50);
}
let toastTimer = 0;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.dataset.show = "true";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.dataset.show = "false"; }, 2400);
}
function banner(msg, kind) {
  const b = $("banner");
  b.textContent = msg || ""; b.hidden = !msg; b.className = "banner" + (kind ? " " + kind : "");
}

let audioCtx = null;
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch (e) { audioCtx = null; }
}
function chirp(kind) {
  if (!settings.sound) return;
  try { if (navigator.vibrate) navigator.vibrate(kind === "dupe" ? [40, 60, 40] : 50); } catch (e) { /* ignore */ }
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const notes = kind === "dupe" ? [[440, 0], [330, 0.09]] : [[880, 0], [1320, 0.07]];
    for (const [f, at] of notes) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.1, t + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.08);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + at); o.stop(t + at + 0.09);
    }
  } catch (e) { /* ignore */ }
}
function flash(cls) {
  const vf = $("viewfinder");
  vf.classList.remove("flash", "dupe"); void vf.offsetWidth; vf.classList.add(cls);
  setTimeout(() => vf.classList.remove(cls), 400);
}

/* =================== Discogs lookups =================== */
function slim(c) {
  return { discogsId: c.discogsId, artist: c.artist, title: c.title, year: c.year, country: c.country, label: c.label, catno: c.catno, format: c.format, vinyl: c.vinyl, genres: c.genres, styles: c.styles, cover: c.cover, url: c.url };
}
function applyCandidate(r, c) {
  Object.assign(r, slim(c));
  r.back = ""; r.images = []; r.tracklist = []; r.detailed = false; r.vinylColor = ""; r.vinylText = "";
}

async function lookup(r, priority = 1, query) {
  if (!discogs.hasToken()) {
    r.status = "queued"; r.note = "Add your Discogs token in Settings to look this up.";
    saveRec(r);
    return;
  }
  r.status = "looking"; r.note = ""; saveRec(r);
  try {
    const q = query || (r.source.kind === "barcode" ? { barcode: r.source.value } : r.source.kind === "catno" ? { catno: r.source.value } : { q: r.source.value || (r.artist + " " + r.title) });
    const found = await discogs.search(q, priority);
    if (!found.length) {
      r.status = r.discogsId ? "matched" : "notfound";
      r.note = "Discogs had nothing for " + Object.values(q)[0] + ".";
      saveRec(r);
      return;
    }
    /* A scanned barcode can match a record that has no barcode stored yet (imported from Discogs,
       added by name). If the release is already in the collection, drop the new scan. */
    if (r.source.kind === "barcode" && !query) {
      const ids = new Set(found.slice(0, 12).map((c) => c.discogsId));
      const existing = records.find((x) => x.id !== r.id && x.discogsId && ids.has(x.discogsId));
      if (existing) {
        if (!existing.barcode) { existing.barcode = r.barcode; saveRec(existing); }
        await dropRecord(r);
        alreadyHave(existing);
        return;
      }
    }
    applyCandidate(r, found[0]);
    r.candidates = found.slice(0, 12).map(slim);
    const pool = found[0].vinyl ? found.filter((c) => c.vinyl) : found;
    const distinct = new Set(pool.map((c) => (c.artist + "|" + c.title).toLowerCase()));
    r.status = distinct.size > 1 ? "pick" : "matched";
    saveRec(r);
    if (r.status === "matched" && ui.sessionIds.includes(r.id)) {
      mood("happy", "Found it: " + r.title + ". " + lineFor(r), 1400);
    }
    fetchDetails(r, 2);
    if (settings.sync) pushOne(r).catch(() => {});
  } catch (e) {
    r.status = "error"; r.note = e.message; saveRec(r);
    if (e.kind === "auth" || e.kind === "network") banner(e.message);
  }
}

const detailsInFlight = new Set();
async function fetchDetails(r, priority = 2) {
  if (!r.discogsId || r.detailed || detailsInFlight.has(r.id)) return;
  detailsInFlight.add(r.id);
  try {
    const d = await discogs.release(r.discogsId, priority);
    const cur = byId(r.id);
    if (!cur || cur.discogsId !== d.discogsId) return;
    Object.assign(cur, {
      artist: d.artist || cur.artist, title: d.title || cur.title, year: d.year || cur.year, country: d.country || cur.country,
      label: d.label || cur.label, catno: d.catno || cur.catno, format: d.format || cur.format,
      genres: d.genres.length ? d.genres : cur.genres, styles: d.styles.length ? d.styles : cur.styles,
      cover: d.cover || cur.cover, back: d.back, vinylColor: d.vinylColor || cur.vinylColor || "", vinylText: d.vinylText || cur.vinylText || "", images: d.images, tracklist: d.tracklist, url: d.url, detailed: true
    });
    saveRec(cur);
    if (ui.sheetId === cur.id) renderSheet();
  } catch (e) { /* try again later */ }
  finally { detailsInFlight.delete(r.id); }
}

async function pushOne(r) {
  if (!settings.username || !r.discogsId || r.synced) return false;
  const have = await discogs.inCollection(settings.username, r.discogsId);
  for (let i = have; i < r.qty; i++) await discogs.addToCollection(settings.username, r.discogsId);
  r.synced = true; saveRec(r);
  return true;
}

discogs.onQueueChange((n) => {
  const p = $("lookup-pill");
  p.hidden = n === 0;
  p.textContent = "Discogs " + n;
  p.title = n + " Discogs lookups waiting";
});

/* =================== Scanning =================== */
/* One copy per record from the scanner. Extra copies go up with Copies on the details page. */
function alreadyHave(existing) {
  chirp("dupe"); flash("dupe");
  mood("think", "Already scanned" + (existing.title ? ": " + existing.title : "") + ". A second copy? Open it and bump Copies.", 1600);
  toast("Already in your collection");
  announce("Already scanned. Already in your collection");
}
function onCode(code) {
  const existing = records.find((r) => r.barcode && scanner.canonical(r.barcode) === code);
  if (existing) { alreadyHave(existing); return; }
  const r = newRecord({ kind: "barcode", value: code });
  records.push(r);
  ui.sessionIds.unshift(r.id);
  chirp("ok"); flash("flash");
  const n = ui.sessionIds.length;
  mood("happy", milestoneLine(records.length) || (n % 25 === 0 ? n + " this session. The crate's not going anywhere if you want a break." : LINES[n % LINES.length] + " That's " + n + "."), 700);
  announce("Captured " + code.split("").join(" "));
  saveRec(r);
  lookup(r, 1);
}
const LINES = ["Into the crate.", "Filed. Mentally, anyway.", "Got it. Next.", "Another one for the shelf.", "Noted.", "That one's in.", "Good. Keep going.", "Logged."];

async function startScan() {
  unlockAudio();
  banner("");
  const btn = $("scan-btn");
  btn.disabled = true; btn.textContent = "Opening camera…";
  try {
    const caps = await scanner.start($("video"), onCode);
    $("vf-idle").hidden = true; $("vf-overlay").hidden = false;
    $("torch-btn").hidden = !caps.torch;
    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
      const z = $("zoom");
      /* A little zoom lets you hold the phone farther back, where newer iPhone cameras can focus. */
      const start = Math.min(caps.zoom.max, Math.max(caps.zoom.min, 1.6));
      z.min = caps.zoom.min; z.max = caps.zoom.max; z.step = caps.zoom.step; z.value = start;
      scanner.setZoom(start);
      $("zoom-wrap").hidden = false;
    }
    $("engine").textContent = scanner.engine(); $("engine").hidden = false;
    btn.textContent = "Stop scanning"; btn.classList.replace("go", "hot");
    mood("", "Rolling. Hold each barcode inside the dashed box, about a hand's length away. Blurry? Pull back a little.");
    requestWake();
  } catch (e) {
    btn.textContent = "Start scanning";
    banner(e.message);
    mood("sad", "I couldn't open the camera.");
  } finally { btn.disabled = false; }
}
function stopScan() {
  scanner.stop();
  $("vf-idle").hidden = false; $("vf-overlay").hidden = true;
  $("torch-btn").hidden = true; $("torch-btn").setAttribute("aria-pressed", "false");
  $("zoom-wrap").hidden = true; $("engine").hidden = true;
  const btn = $("scan-btn");
  btn.textContent = "Start scanning"; btn.classList.replace("hot", "go");
  releaseWake();
}
let wake = null;
async function requestWake() { try { if ("wakeLock" in navigator) wake = await navigator.wakeLock.request("screen"); } catch (e) { wake = null; } }
function releaseWake() { try { if (wake) wake.release(); } catch (e) { /* ignore */ } wake = null; }

$("scan-btn").addEventListener("click", () => (scanner.isOn() ? stopScan() : startScan()));
$("torch-btn").addEventListener("click", async (e) => {
  const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
  if (await scanner.setTorch(on)) e.currentTarget.setAttribute("aria-pressed", String(on));
  else toast("This camera's light can't be switched on.");
});
$("zoom").addEventListener("input", (e) => scanner.setZoom(Number(e.target.value)));
document.addEventListener("visibilitychange", () => { if (document.hidden && scanner.isOn()) stopScan(); });

$("photo-scan").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  unlockAudio();
  mood("think", "Reading that photo…");
  try {
    const code = await scanner.decodeImage(file);
    if (code) { scanner.forget(code); onCode(code); }
    else {
      mood("sad", "I couldn't find a barcode in that photo. Get closer so it fills the frame, or search by name below.", 2500);
      toast("No barcode found in the photo");
    }
  } catch (err) { mood("sad", err.message, 2500); }
});

/* Search when there's no barcode */
let findSeq = 0;
$("find-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("find-input").value.trim(), msg = $("find-msg"), list = $("find-results");
  if (!q) return;
  if (!discogs.hasToken()) { msg.textContent = "Add your Discogs token in Settings first, or add it by hand below."; return; }
  const seq = ++findSeq;
  msg.textContent = "Searching Discogs…"; list.innerHTML = "";
  try {
    const digitsOnly = q.replace(/[\s-]/g, "");
    const looksLikeCode = /^\d{8,13}$/.test(digitsOnly);
    let found = looksLikeCode ? await discogs.search({ barcode: scanner.canonical(digitsOnly) }, 0) : [];
    if (!found.length) found = await discogs.search({ q }, 0);
    if (!found.length && /\d/.test(q)) found = await discogs.search({ catno: q }, 0);
    if (seq !== findSeq) return;
    msg.textContent = found.length ? "Tap the one you have." : "Nothing found. Try fewer words, or add it by hand.";
    list.innerHTML = found.slice(0, 15).map((c, i) =>
      '<li class="result">' + art({ ...c, status: "matched", source: { kind: "query" } }) +
      '<div class="meta"><div class="a">' + esc(c.artist) + "</div><div>" + esc(c.title) + '</div><div class="sub">' + esc([c.year, c.label, c.format].filter(Boolean).join(" · ")) + "</div></div>" +
      '<button class="btn small go" type="button" data-i="' + i + '">Add</button></li>').join("");
    list._found = found;
  } catch (err) { msg.textContent = err.message; }
});
$("find-results").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-i]"); if (!b) return;
  const c = $("find-results")._found[Number(b.dataset.i)];
  if (records.some((r) => r.discogsId === c.discogsId)) { toast("Already in your crate"); return; }
  const r = newRecord({ kind: "query", value: $("find-input").value.trim() });
  applyCandidate(r, c); r.status = "matched";
  records.push(r); ui.sessionIds.unshift(r.id);
  saveRec(r); fetchDetails(r, 1);
  if (settings.sync) pushOne(r).catch(() => {});
  b.textContent = "Added"; b.disabled = true;
  chirp("ok"); mood("happy", milestoneLine(records.length) || "Dug it out by name. Nice.", 800);
});
$("manual-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  const r = newRecord({ kind: "manual", value: "" });
  r.artist = f.artist.value.trim(); r.title = f.title.value.trim();
  r.year = Number(f.year.value) || ""; r.genres = f.genre.value.trim() ? [f.genre.value.trim()] : [];
  r.status = "manual";
  records.push(r); ui.sessionIds.unshift(r.id); saveRec(r);
  f.reset(); toast("Added " + r.title);
  mood("happy", milestoneLine(records.length) || "Typed in by hand. Respect.", 800);
});

function renderRecent() {
  const ids = ui.sessionIds.slice(0, 20);
  const list = $("recent");
  $("tally").textContent = records.length;
  $("recent-empty").hidden = ids.length > 0;
  const prev = new Set([...list.children].map((li) => li.dataset.id));
  list.innerHTML = ids.map((id) => {
    const r = byId(id); if (!r) return "";
    return '<li data-id="' + r.id + '"' + (prev.has(r.id) ? "" : ' class="new"') + '><button type="button" data-open="' + r.id + '">' + art(r) +
      '<span class="t">' + esc(r.artist ? r.artist + " – " + r.title : displayTitle(r)) + "</span></button></li>";
  }).join("");
  hydratePhotos(list);
}

/* =================== Collection: grouping =================== */
const ARTICLE = /^(the|a|an)\s+/i;
function groupOf(r, mode = settings.groupBy) {
  if (mode === "genre") return r.genres[0] || "Unsorted";
  if (mode === "style") return r.styles[0] || r.genres[0] || "Unsorted";
  if (mode === "decade") return r.year ? Math.floor(Number(r.year) / 10) * 10 + "s" : "Unknown year";
  if (mode === "artist") {
    const ch = (r.artist || "").replace(ARTICLE, "").trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(ch) ? ch : ch ? "#" : "Unknown";
  }
  if (mode === "shelf") return r.shelf || "No shelf";
  return "All";
}
const LAST = new Set(["Unsorted", "Unknown year", "Unknown", "No shelf", "#"]);
function groupCompare(a, b) {
  if (LAST.has(a) !== LAST.has(b)) return LAST.has(a) ? 1 : -1;
  return a.localeCompare(b, undefined, { numeric: true });
}
function sortKey(r) {
  const s = settings.sortBy;
  if (s === "title") return (r.title || "").toLowerCase();
  if (s === "year") return String(r.year || 9999);
  if (s === "added") return r.addedAt;
  return (r.artist || "~").replace(ARTICLE, "").toLowerCase() + " " + String(r.year || "") + (r.title || "").toLowerCase();
}

function matchesSearch(r, q) {
  if (!q) return true;
  const hay = [r.artist, r.title, r.label, r.catno, r.barcode, r.shelf, r.year, r.notes, ...(r.genres || []), ...(r.styles || [])].join(" ").toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/* Records for the current view, already ordered by category then sort. */
function viewList() {
  const q = ui.search.trim().toLowerCase();
  let list = records.filter((r) => matchesSearch(r, q) && (!ui.attention || needsLook(r)));
  if (ui.category !== "__all") list = list.filter((r) => groupOf(r) === ui.category);
  const desc = settings.sortBy === "added";
  return list
    .map((r) => ({ r, g: groupOf(r), k: sortKey(r) }))
    .sort((a, b) => groupCompare(a.g, b.g) || (desc ? b.k.localeCompare(a.k) : a.k.localeCompare(b.k)))
    .map((x) => x.r);
}

function renderCats() {
  const q = ui.search.trim().toLowerCase();
  const counts = new Map();
  records.forEach((r) => {
    if (!matchesSearch(r, q) || (ui.attention && !needsLook(r))) return;
    const g = groupOf(r); counts.set(g, (counts.get(g) || 0) + 1);
  });
  if (ui.category !== "__all" && !counts.has(ui.category)) ui.category = "__all";
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const groups = [...counts.keys()].sort(groupCompare);
  $("cats").innerHTML = ['<button class="chip-btn" type="button" data-cat="__all" aria-pressed="' + (ui.category === "__all") + '">All<b>' + total + "</b></button>"]
    .concat(groups.map((g) => '<button class="chip-btn" type="button" data-cat="' + esc(g) + '" aria-pressed="' + (ui.category === g) + '">' + esc(g) + "<b>" + counts.get(g) + "</b></button>")).join("");
  const n = records.filter(needsLook).length;
  const att = $("attention");
  att.hidden = n === 0 || ui.attention;
  att.textContent = n + (n === 1 ? " record needs" : " records need") + " a look";
  att.setAttribute("aria-pressed", "false");
  /* While only the records that need a look are showing, a bar says so and offers a clear way back. */
  const bar = $("attention-bar");
  bar.hidden = !ui.attention;
  $("attention-left").textContent = n === 1 ? "1 record left to sort out" : n + " records left to sort out";
  $("attention-back").textContent = "‹ Back to all " + records.length + (records.length === 1 ? " record" : " records");
}

/* Leave the "needs a look" filter and show the whole crate again. */
function showEverything() {
  ui.attention = false; ui.category = "__all"; ui.carId = null;
  renderCollection();
}
let allSortedPending = false;
/* Once nothing needs a look, drop back to the whole crate on its own. */
function leaveAttentionIfDone() {
  if (!ui.attention || records.some(needsLook)) return;
  ui.attention = false; ui.category = "__all"; ui.carId = null;
  if ($("sheet").open) allSortedPending = true; else toast("All sorted. Here's the whole crate.");
}

function renderCollection() {
  leaveAttentionIfDone();
  $("col-total").textContent = records.length ? records.length + (records.length === 1 ? " record" : " records") : "";
  renderCats();
  const list = viewList();
  const empty = $("col-empty");
  empty.hidden = list.length > 0;
  empty.textContent = records.length ? "Nothing matches. Clear the search or pick All." : "Your crate is empty. Head to Scan and start digging.";
  const isShelf = settings.mode === "rack" || settings.mode === "stack";
  $("mode-shelf").hidden = !isShelf || !list.length;
  $("mode-covers").hidden = settings.mode !== "covers" || !list.length;
  $("mode-list").hidden = settings.mode !== "list" || !list.length;
  document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === settings.mode)));
  if (!list.length) return;
  if (isShelf) renderShelf(list);
  if (settings.mode === "covers") renderCovers(list);
  if (settings.mode === "list") renderList(list);
  nowPlaying.place();
}

/* =================== Views 1 and 2: Rack and Stack (3D shelf) =================== */
let shelfList = [];
const shelfStage = $("shelf");
const shelf = createShelf(shelfStage, {
  renderItem(i) {
    const r = shelfList[i];
    if (!r) return "";
    /* Printed like a real spine: artist in bold, title lighter */
    const text = "<span><b>" + esc(displayArtist(r)) + "</b>" + (r.title ? " " + esc(displayTitle(r)) : "") + "</span>";
    const c = hue(r.artist + r.title);
    /* The spine is a strip of the cover art when we have it, like a real sleeve's printed edge. */
    const pic = r.cover && !r.photoFront ? ";--pic:url('" + esc(r.cover).replace(/'/g, "%27") + "')" : "";
    const dust = dustLayer(r);
    /* Records all face the same way: right of the middle you see fronts, left of it you see backs. */
    return '<div class="rk-box"><div class="rk-front">' + art(r).replace(' loading="lazy"', "") + "</div>" +
      '<div class="rk-back">' + art(r, "back") + "</div>" +
      '<div class="rk-spine rk-r' + (pic ? " pic" : "") + '" style="--sp:' + c + pic + '">' + text + dust + "</div>" +
      '<div class="rk-spine rk-l' + (pic ? " pic" : "") + '" style="--sp:' + c + pic + '">' + text + dust + "</div>" +
      '<div class="rk-edge rk-t" style="--sp:' + c + '"></div><div class="rk-edge rk-b" style="--sp:' + c + '"></div></div>';
  },
  sizeOf(i) { const r = shelfList[i]; return r ? sizeOf(r) : { k: 1, t: 1 }; },
  hydrate(el) {
    hydratePhotos(el);
    /* While a record is on, its slot stands empty: the sleeve is on the now-playing stand. */
    const r = shelfList[Number(el.dataset.i)];
    el.classList.toggle("np-out", !!r && r.id === listen.playingId);
  },
  onCurrent(i) {
    const r = shelfList[i];
    /* A light tick each time a new record reaches the middle while you flip through */
    if (r && ui.carId && r.id !== ui.carId && ui.view === "collection") feel.tick();
    ui.carId = r ? r.id : null;
    $("scrubber").value = String(i);
    $("car-prev").disabled = i <= 0;
    $("car-next").disabled = i >= shelfList.length - 1;
    renderCarInfo(r, i);
  },
  onActivate(i) { if (shelfList[i]) focusRecord(i); }
});

/* The stage clips its 3D records, but the browser will still scroll it sideways to show a tapped button
   near the edge, which slides the pulled-out record off-centre. Keep it pinned. */
shelfStage.addEventListener("scroll", () => { if (shelfStage.scrollLeft || shelfStage.scrollTop) { shelfStage.scrollLeft = 0; shelfStage.scrollTop = 0; } });

/* ---------- Pulling a record out of the shelf ---------- */
const frost = $("shelf-frost"), focusBox = $("shelf-focus");
function focusRecord(i) {
  const r = shelfList[i]; if (!r) return;
  const same = ui.focusId === r.id;
  ui.focusId = r.id; ui.focusIndex = i;
  if (!same) { ui.inspect = 0; feel.sleeve(); }
  shelf.pause(true);
  shelfStage.classList.add("focused");
  frost.hidden = false; focusBox.hidden = false;
  focusBox.innerHTML =
    '<button class="focus-close" type="button" data-unfocus aria-label="Back to the shelf">✕</button>' +
    '<button class="focus-nav prev" type="button" data-fnav="-1" aria-label="Previous record"' + (i <= 0 ? " disabled" : "") + ">‹</button>" +
    '<button class="focus-nav next" type="button" data-fnav="1" aria-label="Next record"' + (i >= shelfList.length - 1 ? " disabled" : "") + ">›</button>" +
    inspectStage(r) +
    '<button class="btn go focus-play" type="button" data-play>Put it on</button>';
  focusBox.classList.remove("pull"); void focusBox.offsetWidth; focusBox.classList.add("pull");
  hydratePhotos(focusBox);
  attachWipe(focusBox, r, cleaned);
  renderFocusDetails();
  $("car-info").hidden = true;
  if (r.discogsId && !r.detailed) fetchDetails(r, 0);
  focusBox.querySelector(".insp-stage").focus({ preventScroll: true });
  announce(displayArtist(r) + ", " + displayTitle(r) + ". Front cover.");
}
/* Turning a sleeve over to its back is a Flip Side moment for Spindle in Lights Down. */
function flipped() { if (ui.inspect === 2) lightsDown.react("flipSide"); }
function unfocus() {
  if (!ui.focusId) return;
  ui.focusId = null;
  shelf.pause(false);
  shelfStage.classList.remove("focused");
  frost.hidden = true; focusBox.hidden = true; focusBox.innerHTML = "";
  $("shelf-details").hidden = true; $("car-info").hidden = false;
  shelfStage.focus({ preventScroll: true });
}
function renderFocusDetails() {
  const r = byId(ui.focusId);
  const box = $("shelf-details");
  if (!r) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = recordDetails(r) +
    '<div class="row"><button class="btn small go" type="button" data-listen>Put it on</button>' +
    '<button class="btn small" type="button" data-open="' + r.id + '">Your copy, notes &amp; photos</button>' +
    (r.url ? '<a class="btn small" href="' + esc(r.url) + '" target="_blank" rel="noopener">Open on Discogs</a>' : "") + "</div>";
}
frost.addEventListener("click", unfocus);
focusBox.addEventListener("click", (e) => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.hasAttribute("data-unfocus")) { unfocus(); return; }
  if (t.hasAttribute("data-play")) { const r = byId(ui.focusId); if (r) { markPlayed(r); listen.open(r); } return; }
  if (t.dataset.fnav) { const n = ui.focusIndex + Number(t.dataset.fnav); shelf.goTo(n); focusRecord(n); return; }
  if (t.hasAttribute("data-cycle")) { setInspect(((ui.inspect || 0) + 1) % 3, focusBox); flipped(); return; }
  if (t.closest(".insp-steps")) { setInspect(Number(t.dataset.state), focusBox); flipped(); }
});
focusBox.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); unfocus(); }
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); if (ui.focusIndex < shelfList.length - 1) { shelf.goTo(ui.focusIndex + 1); focusRecord(ui.focusIndex + 1); } }
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); if (ui.focusIndex > 0) { shelf.goTo(ui.focusIndex - 1); focusRecord(ui.focusIndex - 1); } }
});
$("shelf-details").addEventListener("click", (e) => {
  if (e.target.closest("[data-listen]")) { const r = byId(ui.focusId); if (r) { markPlayed(r); listen.open(r); } return; }
  const t = e.target.closest(".trk"); if (!t) return;
  $("shelf-details").querySelectorAll(".trk.on").forEach((x) => { if (x !== t) x.classList.remove("on"); });
  t.classList.toggle("on");
});

function renderShelf(list) {
  const sameList = list.length === shelfList.length && list.every((r, i) => r === shelfList[i]);
  const layout = settings.mode;
  if (sameList && shelfStage.dataset.layout === layout) {
    if (shelfStage.classList.contains("dragging")) return;
    for (let i = 0; i < list.length; i++) shelf.refresh(i);
    shelf.redraw(); /* a changed size moves the record, not just its picture */
    if (ui.focusId) { renderFocusDetails(); return; }
    renderCarInfo(list[shelf.index], shelf.index);
    renderShelfPanel(list);
    return;
  }
  unfocus();
  shelfList = list;
  const want = Math.max(0, list.findIndex((r) => r.id === ui.carId));
  shelfStage.classList.toggle("light", settings.lights === "light");
  shelfStage.classList.toggle("dark", settings.lights !== "light");
  $("lights-btn").setAttribute("aria-pressed", String(settings.lights === "light"));
  $("lights-btn").textContent = settings.lights === "light" ? "Lights off" : "Lights on";
  $("scrubber").max = String(Math.max(0, list.length - 1));
  shelfStage.parentElement.classList.toggle("vertical", layout === "stack");
  $("car-prev").setAttribute("aria-label", layout === "stack" ? "Record above" : "Previous record");
  $("car-next").setAttribute("aria-label", layout === "stack" ? "Record below" : "Next record");
  shelf.set(list.length, want, layout);
  renderShelfPanel(list);
}

/* Frosted panel over the shelf (wide screens): how many records, and the categories to filter by. */
function renderShelfPanel(list) {
  const counts = new Map();
  const q = ui.search.trim().toLowerCase();
  records.forEach((r) => { if (matchesSearch(r, q) && (!ui.attention || needsLook(r))) { const g = groupOf(r); counts.set(g, (counts.get(g) || 0) + 1); } });
  const groups = [...counts.keys()].sort(groupCompare);
  $("shelf-panel").innerHTML =
    '<div class="sp-count"><b>' + list.length + "</b><span>" + (list.length === 1 ? "record" : "records") + "</span></div>" +
    '<div class="sp-list"><button type="button" data-cat="__all" aria-pressed="' + (ui.category === "__all") + '">All</button>' +
    groups.map((g) => '<button type="button" data-cat="' + esc(g) + '" aria-pressed="' + (ui.category === g) + '">' + esc(g) + " <i>" + counts.get(g) + "</i></button>").join("") + "</div>";
}
$("shelf-panel").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cat]"); if (!b) return;
  ui.category = b.dataset.cat; ui.carId = null; renderCollection();
});
$("lights-btn").addEventListener("click", () => {
  saveSetting("lights", settings.lights === "light" ? "dark" : "light");
  shelfList = []; renderCollection();
});

function renderCarInfo(r, i) {
  const box = $("car-info");
  if (!r) { box.innerHTML = ""; return; }
  if (settings.mode === "rack") {
    box.innerHTML = '<span class="eyebrow">' + esc(groupOf(r)) + '</span><p class="hint">Tap any spine to pull the record out.</p><span class="sub">' + (i + 1) + " of " + shelfList.length + "</span>";
    return;
  }
  const tags = [r.year, ...(r.genres || []), ...(r.styles || []).slice(0, 2), r.shelf].filter(Boolean);
  box.innerHTML =
    '<span class="eyebrow">' + esc(groupOf(r)) + "</span>" +
    '<div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + "</div>" +
    (tags.length ? '<div class="tags">' + tags.map((t) => '<span class="tag">' + esc(t) + "</span>").join("") + "</div>" : "") +
    '<div class="row"><button class="btn small go" type="button" data-open="' + r.id + '">Inspect</button></div>' +
    '<span class="sub">' + (i + 1) + " of " + shelfList.length + "</span>";
}

$("car-prev").addEventListener("click", () => shelf.step(-1));
$("car-next").addEventListener("click", () => shelf.step(1));
$("scrubber").addEventListener("input", (e) => shelf.goTo(Number(e.target.value), false));

/* =================== View 2: Covers (front and back) =================== */
function groupsOf(list) {
  const out = [];
  for (const r of list) {
    const g = groupOf(r);
    if (!out.length || out[out.length - 1].name !== g) out.push({ name: g, items: [] });
    out[out.length - 1].items.push(r);
  }
  return out;
}

function renderCovers(list) {
  const box = $("covers");
  box.innerHTML = groupsOf(list).map((g) =>
    '<h3 class="group-h">' + esc(g.name) + ' <span class="count">' + g.items.length + "</span></h3>" +
    '<div class="grid">' + g.items.map((r) =>
      '<div class="tile"><button class="flip" type="button" style="' + sizeVars(r) + '" data-flip="' + r.id + '" aria-pressed="' + ui.flipAll + '" aria-label="Flip cover of ' + esc(displayArtist(r) + ", " + displayTitle(r)) + '">' +
      '<span class="flip-in"><span class="face front">' + art(r) + '<span class="side-tag">Front</span></span>' +
      '<span class="face back">' + art(r, "back") + '<span class="side-tag">Back</span></span></span></button>' +
      '<button class="cap" type="button" data-open="' + r.id + '"><div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + (r.year ? " · " + esc(r.year) : "") + "</div></button></div>"
    ).join("") + "</div>").join("");
  hydratePhotos(box);
}
$("covers").addEventListener("click", (e) => {
  const f = e.target.closest("[data-flip]"); if (!f) return;
  const back = f.getAttribute("aria-pressed") !== "true";
  f.setAttribute("aria-pressed", String(back));
  if (back) lightsDown.react("flipSide");
});
$("flip-all").addEventListener("click", (e) => {
  ui.flipAll = !ui.flipAll;
  e.currentTarget.setAttribute("aria-pressed", String(ui.flipAll));
  e.currentTarget.textContent = ui.flipAll ? "Show fronts" : "Show backs";
  document.querySelectorAll("#covers [data-flip]").forEach((b) => b.setAttribute("aria-pressed", String(ui.flipAll)));
});

/* =================== View 3: List (drop-downs) =================== */
function renderList(list) {
  const groups = groupsOf(list);
  const openAll = list.length <= 40 || ui.search || ui.category !== "__all";
  const openNow = new Set([...document.querySelectorAll("#list details[open]")].map((d) => d.dataset.g));
  $("list").innerHTML = groups.map((g) =>
    '<details class="group" data-g="' + esc(g.name) + '"' + (openAll || openNow.has(g.name) ? " open" : "") + "><summary>" + esc(g.name) + ' <span class="count">' + g.items.length + "</span></summary>" +
    '<ul class="rows">' + g.items.map((r) =>
      '<li><button type="button" style="' + sizeVars(r) + '" data-open="' + r.id + '">' + art(r) + '<span class="meta"><div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + "</div></span>" +
      '<span class="y">' + esc(r.year || "") + "</span></button></li>").join("") + "</ul></details>").join("");
  hydratePhotos($("list"));
  $("jump").innerHTML = '<option value="">Choose a record…</option>' + groups.map((g) =>
    '<optgroup label="' + esc(g.name) + '">' + g.items.map((r) => '<option value="' + r.id + '">' + esc(displayArtist(r) + " – " + displayTitle(r)) + "</option>").join("") + "</optgroup>").join("");
}
$("jump").addEventListener("change", (e) => { if (e.target.value) { openSheet(e.target.value); e.target.value = ""; } });

/* =================== Collection controls =================== */
document.querySelector(".seg").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]"); if (!b) return;
  saveSetting("mode", b.dataset.mode);
  renderCollection();
});
$("cats").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cat]"); if (!b) return;
  ui.category = b.dataset.cat; ui.carId = null;
  if (b.dataset.cat === "__all") ui.attention = false; /* "All" really means all */
  renderCollection();
});
$("attention").addEventListener("click", () => { ui.attention = true; ui.category = "__all"; ui.carId = null; renderCollection(); });
$("attention-back").addEventListener("click", showEverything);
let searchTimer = 0;
$("col-search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { ui.search = e.target.value; ui.carId = null; renderCollection(); }, 150);
});
$("group-by").addEventListener("change", (e) => { saveSetting("groupBy", e.target.value); ui.category = "__all"; renderCollection(); });
$("sort-by").addEventListener("change", (e) => { saveSetting("sortBy", e.target.value); renderCollection(); });

/* Any element with data-open opens that record. */
document.addEventListener("click", (e) => {
  const o = e.target.closest("[data-open]");
  if (o && !o.closest("#shelf")) openSheet(o.dataset.open);
  const g = e.target.closest("[data-goto]");
  if (g) showView(g.dataset.goto);
});

/* Arrow keys flip the crate from anywhere in the collection, unless you're typing. */
document.addEventListener("keydown", (e) => {
  if (ui.view !== "collection" || (settings.mode !== "rack" && settings.mode !== "stack") || $("sheet").open) return;
  if (e.target.closest("input, select, textarea, [contenteditable], #shelf")) return;
  if (ui.focusId) { if (e.key === "Escape") unfocus(); return; }
  const fwd = settings.mode === "rack" ? "ArrowRight" : "ArrowDown", back = settings.mode === "rack" ? "ArrowLeft" : "ArrowUp";
  if (e.key === fwd) { e.preventDefault(); shelf.step(1); }
  if (e.key === back) { e.preventDefault(); shelf.step(-1); }
});

/* =================== Record details =================== */
const sheet = $("sheet");
function openSheet(id) {
  const r = byId(id); if (!r) return;
  if (ui.sheetId !== id) ui.inspect = 0;
  ui.sheetId = id;
  renderSheet();
  if (!sheet.open) sheet.showModal();
  if (r.discogsId && !r.detailed) fetchDetails(r, 0);
}
sheet.addEventListener("close", () => {
  ui.sheetId = null;
  if (allSortedPending) { allSortedPending = false; toast("All sorted. Here's the whole crate."); }
});
sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });

function renderSheet() {
  const r = byId(ui.sheetId);
  const body = $("sheet-body");
  if (!r) { sheet.close(); return; }
  const editable = r.source.kind === "manual" || r.status === "notfound";
  const fact = (k, v) => (v ? "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>" : "");
  let status = "";
  if (r.status === "pick") status = '<p class="banner info">Several records share this barcode. Showing the most likely one. Check the pressing list below.</p>';
  if (r.status === "notfound") status = '<p class="banner">' + esc(r.note || "Discogs didn't find this.") + " Try the catalog number from the spine, or artist and title.</p>";
  if (r.status === "error" || r.status === "queued") status = '<p class="banner">' + esc(r.note || "This hasn't been looked up yet.") + "</p>";
  const showRetry = r.status !== "matched" && r.status !== "manual" && r.status !== "looking";
  const tags = [...(r.genres || []), ...(r.styles || [])];
  body.innerHTML =
    '<div class="sheet-top"><span class="eyebrow">' + esc(groupOf(r)) + '</span><button class="btn small" type="button" data-close>Done</button></div>' +
    inspectStage(r) +
    '<div class="hero-text"><h2 id="sheet-title">' + esc(displayTitle(r)) + '</h2><div class="hero-artist">' + esc(displayArtist(r)) + "</div>" +
    (!editable && (r.year || tags.length) ? '<div class="tags pills">' + [r.year, ...tags].filter(Boolean).map((t, i) => '<span class="tag' + (i === 0 && r.year ? " hot" : "") + '">' + esc(t) + "</span>").join("") + "</div>" : "") + "</div>" +
    status +
    (showRetry ?
      '<form class="find" id="retry-form"><label class="sr-only" for="retry-q">Search Discogs</label>' +
      '<input class="input" id="retry-q" type="search" placeholder="Catalog number, or artist and title" value="' + esc(r.source.kind !== "barcode" ? r.source.value : "") + '">' +
      '<button class="btn go small" type="submit">Search</button></form>' : "") +
    (editable ?
      '<div class="stack"><label class="field">Artist<input class="input" data-edit="artist" value="' + esc(r.artist) + '"></label>' +
      '<label class="field">Title<input class="input" data-edit="title" value="' + esc(r.title) + '"></label>' +
      '<div class="two"><label class="field">Year<input class="input" inputmode="numeric" data-edit="year" value="' + esc(r.year) + '"></label>' +
      '<label class="field">Genre<input class="input" list="genre-list" data-edit="genre" value="' + esc(r.genres[0] || "") + '"></label></div></div>'
      : '<dl class="facts">' + fact("Released", r.year) + fact("Label", [r.label, r.catno].filter(Boolean).join(" · ")) + fact("Format", r.format) +
        (r.vinylColor || r.vinylText ? '<dt>Vinyl</dt><dd><span class="swatch" style="--vc:' + (r.vinylColor || "#120818") + '"></span>' + esc(r.vinylText || "Coloured") + "</dd>" : "") +
        fact("Genre", (r.genres || []).join(", ")) + fact("Style", (r.styles || []).join(", ")) + fact("Country", r.country) + fact("Barcode", r.barcode) + "</dl>") +
    trackList(r) +
    "<h3>Your copy</h3>" +
    '<p class="played-line"><b>Played it</b> ' + esc(playedLine(r)) + "</p>" +
    '<div class="two"><label class="field">My shelf<input class="input" list="shelf-list" data-edit="shelf" placeholder="e.g. Living room, Sell" value="' + esc(r.shelf) + '"></label>' +
    '<label class="field">Copies<input class="input" type="number" min="1" max="99" data-edit="qty" value="' + r.qty + '"></label></div>' +
    '<label class="field">Size<select class="input" data-edit="size">' +
      '<option value="">Auto (' + esc(detectSize(r).label) + ' from Discogs)</option>' +
      Object.entries(SLEEVES).map(([key, z]) => '<option value="' + key + '"' + (r.size === key ? " selected" : "") + ">" + esc(z.label + " vinyl") + "</option>").join("") +
    "</select></label>" +
    '<label class="field">Notes<textarea class="input" data-edit="notes" placeholder="Condition, where you found it, price…">' + esc(r.notes) + "</textarea></label>" +
    "<h3>Your photos</h3><div class=\"covers2\">" + slot(r, "front") + slot(r, "back") + "</div>" +
    (r.candidates && r.candidates.length > 1 ?
      '<details class="drawer"' + (r.status === "pick" ? " open" : "") + "><summary>Not the right pressing? (" + r.candidates.length + ')</summary><div class="picks">' +
      r.candidates.map((c, i) => '<button type="button" data-pick="' + i + '" aria-current="' + (c.discogsId === r.discogsId) + '">' + art({ ...c, status: "matched", source: { kind: "query" } }) +
        "<span><b>" + esc(c.artist) + "</b> – " + esc(c.title) + '<div class="sub">' + esc([c.year, c.country, c.label, c.catno, c.format].filter(Boolean).join(" · ")) + "</div></span></button>").join("") + "</div></details>" : "") +
    '<div class="row">' + (r.url ? '<a class="btn small" href="' + esc(r.url) + '" target="_blank" rel="noopener">Open on Discogs</a>' : "") +
    (r.discogsId && !r.detailed ? '<span class="hint">Loading back cover and tracklist…</span>' : "") + "</div>" +
    '<div class="danger-zone row"><button class="btn small hot" type="button" data-remove>Remove from collection</button>' +
    '<span id="remove-confirm" hidden><b>Remove it?</b> <button class="btn small hot" type="button" data-remove-yes>Yes</button> <button class="btn small ghost" type="button" data-remove-no>No</button></span></div>';
  hydratePhotos(body);
  attachWipe(body, r, cleaned);
}
/* Inspection stage: tap cycles front → record peeking out → back, or jump with the buttons. */
const INSPECT = ["Front", "Record", "Back"];
function inspectStage(r) {
  const st = ui.inspect || 0;
  return '<div class="inspect" style="' + sizeVars(r) + '" data-state="' + st + '">' +
    '<button class="insp-stage" type="button" data-cycle aria-label="Showing ' + INSPECT[st].toLowerCase() + '. Tap for the next view.">' +
    disc(r, "insp-disc") +
    '<span class="insp-sleeve"><span class="insp-face front">' + art(r) + '</span><span class="insp-face back">' + art(r, "back") + "</span></span></button>" +
    '<div class="insp-steps" role="group" aria-label="View">' +
    INSPECT.map((n, i) => '<button type="button" class="chip-btn" data-state="' + i + '" aria-pressed="' + (i === st) + '">' + n + "</button>").join("") + "</div>" +
    (dustOf(r) ? '<p class="dust-hint" aria-live="polite">' + esc(wipeHint(r)) + "</p>" : "") + "</div>";
}
/* Wiped clean: remember when, so the dust starts again from today. */
function cleaned(r) {
  r.dustedAt = new Date(Date.now() + dustClock.skewDays * DAY).toISOString();
  const line = cleanLine();
  document.querySelectorAll(".dust-hint").forEach((h) => { h.textContent = line; h.classList.add("clean"); });
  document.querySelectorAll(".dust-fact").forEach((x) => x.remove());
  announce(line);
  saveRec(r);
}
function setInspect(st, root) {
  ui.inspect = st;
  const box = (root || $("sheet-body")).querySelector(".inspect");
  if (!box) return;
  box.dataset.state = String(st);
  box.querySelector(".insp-stage").setAttribute("aria-label", "Showing " + INSPECT[st].toLowerCase() + ". Tap for the next view.");
  box.querySelectorAll(".insp-steps button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.state) === st)));
}

/* Title, artist, tags, pressing facts and track list: shown under a pulled-out record. */
function recordDetails(r) {
  const fact = (k, v) => (v ? "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>" : "");
  const tags = [r.year, ...(r.genres || []), ...(r.styles || [])].filter(Boolean);
  return '<div class="hero-text"><h2>' + esc(displayTitle(r)) + '</h2><div class="hero-artist">' + esc(displayArtist(r)) + "</div>" +
    (tags.length ? '<div class="tags pills">' + tags.map((t, i) => '<span class="tag' + (i === 0 && r.year ? " hot" : "") + '">' + esc(t) + "</span>").join("") + "</div>" : "") + "</div>" +
    '<dl class="facts">' + fact("Released", r.year) + fact("Label", [r.label, r.catno].filter(Boolean).join(" · ")) + fact("Format", r.format) +
    (r.vinylColor || r.vinylText ? '<dt>Vinyl</dt><dd><span class="swatch" style="--vc:' + (r.vinylColor || "#120818") + '"></span>' + esc(r.vinylText || "Coloured") + "</dd>" : '<dt>Vinyl</dt><dd>Colour not listed</dd>') +
    fact("Country", r.country) + fact("Shelf", r.shelf) + fact("Copies", r.qty > 1 ? r.qty : "") + "<dt>Played it</dt><dd>" + esc(playedLine(r)) + "</dd>" +
    (dustOf(r) ? '<dt class="dust-fact">Dust</dt><dd class="dust-fact">' + esc(dustWords(r)) + ". Wipe the sleeve, or put it on.</dd>" : "") + "</dl>" +
    (r.notes ? '<p class="hint">' + esc(r.notes) + "</p>" : "") +
    trackList(r);
}

/* Track list grouped by side (A1, A2… B1), with durations and a running total. */
function trackList(r) {
  const tl = r.tracklist || [];
  if (!tl.length) return r.discogsId && !r.detailed ? '<p class="hint">Loading the track list…</p>' : "";
  const sides = [];
  for (const t of tl) {
    const m = /^([A-Z])\d*/i.exec(t.pos || "");
    const side = m ? "Side " + m[1].toUpperCase() : (/^\d/.test(t.pos || "") ? "Tracks" : "");
    if (!sides.length || sides[sides.length - 1].name !== side) sides.push({ name: side, tracks: [] });
    sides[sides.length - 1].tracks.push(t);
  }
  const secs = tl.reduce((a, t) => { const p = String(t.dur || "").split(":").map(Number); return a + (p.length === 2 && !p.some(isNaN) ? p[0] * 60 + p[1] : 0); }, 0);
  const total = secs ? Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0") : "";
  return '<div class="tl-head"><h3>' + tl.length + " tracks</h3>" + (total ? '<span class="d">' + total + "</span>" : "") + "</div>" +
    sides.map((sd) => (sd.name ? '<div class="side">' + esc(sd.name) + "</div>" : "") + '<ol class="tracks">' +
      sd.tracks.map((t) => '<li><button type="button" class="trk"><span class="p">' + esc(t.pos) + '</span><span class="tt">' + esc(t.title) + '</span><span class="d">' + esc(t.dur) + "</span></button></li>").join("") + "</ol>").join("");
}

function slot(r, side) {
  const has = side === "front" ? r.photoFront : r.photoBack;
  return '<div class="cover-slot"><span class="lbl">' + (side === "front" ? "Front" : "Back") + "</span>" + art(r, side) +
    '<div class="row"><button class="btn small cool" type="button" data-photo-side="' + side + '">' + (has ? "Retake" : "Add photo") + "</button>" +
    (has ? '<button class="btn small ghost" type="button" data-unphoto="' + side + '">Remove</button>' : "") + "</div></div>";
}

const sheetBody = $("sheet-body");
sheetBody.addEventListener("click", async (e) => {
  const r = byId(ui.sheetId); if (!r) return;
  const t = e.target.closest("button"); if (!t) return;
  if (t.hasAttribute("data-close")) { sheet.close(); return; }
  if (t.hasAttribute("data-cycle")) { setInspect(((ui.inspect || 0) + 1) % 3); return; }
  if (t.dataset.state !== undefined && t.closest(".insp-steps")) { setInspect(Number(t.dataset.state)); return; }
  if (t.classList.contains("trk")) { sheetBody.querySelectorAll(".trk.on").forEach((x) => { if (x !== t) x.classList.remove("on"); }); t.classList.toggle("on"); return; }
  if (t.dataset.photoSide) { photoSide = t.dataset.photoSide; $("photo-take").click(); return; }
  if (t.dataset.unphoto) {
    const key = t.dataset.unphoto === "front" ? "photoFront" : "photoBack";
    const old = r[key]; r[key] = null; saveRec(r);
    if (old) { db.del("photos", old); const u = photoUrls.get(old); if (u) URL.revokeObjectURL(u); photoUrls.delete(old); }
    renderSheet(); return;
  }
  if (t.dataset.pick) {
    const c = r.candidates[Number(t.dataset.pick)];
    applyCandidate(r, c); r.status = "matched"; r.synced = false; saveRec(r);
    fetchDetails(r, 0); renderSheet(); toast("Pressing updated"); return;
  }
  if (t.hasAttribute("data-remove")) { $("remove-confirm").hidden = false; t.hidden = true; return; }
  if (t.hasAttribute("data-remove-no")) { renderSheet(); return; }
  if (t.hasAttribute("data-remove-yes")) {
    await dropRecord(r);
    sheet.close(); toast("Removed");
  }
});
sheetBody.addEventListener("change", (e) => {
  const r = byId(ui.sheetId); const k = e.target.dataset.edit; if (!r || !k) return;
  const v = e.target.value.trim();
  if (k === "qty") r.qty = Math.max(1, Math.min(99, Number(v) || 1));
  else if (k === "year") r.year = Number(v) || "";
  else if (k === "genre") r.genres = v ? [v] : [];
  else r[k] = v;
  if (k === "artist" || k === "title") { r.status = r.status === "notfound" ? "manual" : r.status; }
  saveRec(r);
  if (k === "shelf") refreshDatalists();
});
sheetBody.addEventListener("submit", (e) => {
  e.preventDefault();
  const r = byId(ui.sheetId); if (!r) return;
  const q = $("retry-q").value.trim(); if (!q) return;
  const isCode = /^\d{8,13}$/.test(q.replace(/[\s-]/g, ""));
  const looksCat = /\d/.test(q) && q.split(/\s+/).length <= 3 && !isCode;
  lookup(r, 0, isCode ? { barcode: scanner.canonical(q) } : looksCat ? { catno: q, q } : { q }).then(() => { if (ui.sheetId === r.id) renderSheet(); });
  renderSheet();
});

let photoSide = "front";
$("photo-take").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  const r = byId(ui.sheetId); if (!file || !r) return;
  try {
    const blob = await shrink(file, 1400);
    const id = uid();
    await db.put("photos", { id, blob });
    const key = photoSide === "front" ? "photoFront" : "photoBack";
    if (r[key]) db.del("photos", r[key]);
    r[key] = id; saveRec(r); renderSheet();
    toast(photoSide === "front" ? "Front photo saved" : "Back photo saved");
  } catch (err) { toast("Couldn't use that photo."); }
});
async function shrink(file, max) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.82));
}

function refreshDatalists() {
  const genres = new Set(), shelves = new Set();
  records.forEach((r) => { (r.genres || []).forEach((g) => genres.add(g)); if (r.shelf) shelves.add(r.shelf); });
  $("genre-list").innerHTML = [...genres].sort().map((g) => '<option value="' + esc(g) + '">').join("");
  $("shelf-list").innerHTML = [...shelves].sort().map((g) => '<option value="' + esc(g) + '">').join("");
}

/* =================== Settings =================== */
function setConn(kind, text) { const p = $("conn-pill"); p.className = "conn" + (kind ? " " + kind : ""); p.textContent = text; }

$("connect-btn").addEventListener("click", async () => {
  const t = $("token").value.trim();
  if (!t) { setConn("bad", "No token"); $("token").focus(); return; }
  discogs.setToken(t);
  setConn("", "Checking…");
  try {
    const who = await discogs.identity();
    await saveSetting("token", t); await saveSetting("username", who.username);
    setConn("ok", "Connected as " + who.username);
    banner("");
    toast("Connected to Discogs");
    records.filter((r) => r.status === "queued" || r.status === "error").forEach((r) => lookup(r, 1));
  } catch (e) {
    setConn("bad", e.kind === "auth" ? "Token rejected" : "Can't reach Discogs");
    $("dg-msg").textContent = e.message;
  }
});
$("opt-sync").addEventListener("change", (e) => saveSetting("sync", e.target.checked));
$("opt-sound").addEventListener("change", (e) => saveSetting("sound", e.target.checked));
$("opt-buddy-sound").addEventListener("change", (e) => { saveSetting("buddySound", e.target.checked); setBuddySound(e.target.checked); });

$("import-btn").addEventListener("click", async () => {
  const msg = $("dg-msg");
  if (!settings.username) { msg.textContent = "Connect your Discogs token first."; return; }
  msg.textContent = "Importing your Discogs collection…";
  let page = 1, pages = 1, added = 0;
  try {
    do {
      const body = await discogs.collectionPage(settings.username, page);
      pages = (body.pagination && body.pagination.pages) || 1;
      const batch = [];
      for (const row of body.releases || []) {
        const c = discogs.fromCollection(row);
        if (records.some((r) => r.discogsId === c.discogsId)) continue;
        const r = newRecord({ kind: "discogs", value: String(c.discogsId) });
        Object.assign(r, c, { status: "matched", synced: true, addedAt: c.addedAt || r.addedAt });
        records.push(r); batch.push(r); added++;
      }
      await db.putMany("records", batch);
      msg.textContent = "Importing… page " + page + " of " + pages + ", " + added + " new so far.";
      scheduleRender();
      page++;
    } while (page <= pages);
    msg.textContent = "Imported " + added + " records from Discogs. Back covers and tracklists load in the background.";
    records.filter((r) => r.discogsId && !r.detailed).forEach((r) => fetchDetails(r, 2));
  } catch (e) { msg.textContent = e.message + " Imported " + added + " before it stopped."; }
});
$("push-btn").addEventListener("click", async () => {
  const msg = $("dg-msg");
  if (!settings.username) { msg.textContent = "Connect your Discogs token first."; return; }
  const todo = records.filter((r) => r.discogsId && !r.synced);
  if (!todo.length) { msg.textContent = "Everything is already in your Discogs collection."; return; }
  let n = 0;
  for (const r of todo) {
    msg.textContent = "Sending " + (n + 1) + " of " + todo.length + "…";
    try { await pushOne(r); n++; } catch (e) { msg.textContent = e.message; return; }
  }
  msg.textContent = "Sent " + n + " records to your Discogs collection.";
});

/* Backup and restore */
function blobToDataURL(b) { return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); }
async function saveFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: name }); return "shared"; } catch (e) { if (e.name === "AbortError") return "cancelled"; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
const stamp = () => new Date().toISOString().slice(0, 10);

/* Saves a backup through the share sheet (or a download). Also what Spindle uses when he reminds you. */
async function saveBackup() {
  const msg = $("data-msg");
  msg.textContent = "Packing your crate…";
  const photos = await db.all("photos");
  const packed = [];
  for (const p of photos) packed.push({ id: p.id, data: await blobToDataURL(p.blob) });
  const json = JSON.stringify({ app: "crate-digger", version: 2, exportedAt: new Date().toISOString(), records, photos: packed, wardrobe: wardrobe.dump(), playLog });
  const how = await saveFile("crate-digger-backup-" + stamp() + ".json", json, "application/json");
  msg.textContent = how === "cancelled" ? "" : "Backup of " + records.length + " records and " + packed.length + " photos " + (how === "shared" ? "ready." : "downloaded.");
  if (how !== "cancelled") {
    const iso = new Date().toISOString();
    backup.saved(iso);
    db.setMeta("lastBackup", iso).then(renderStorage);
  }
  return how;
}
$("backup-btn").addEventListener("click", saveBackup);
$("restore-file").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0]; e.target.value = "";
  const msg = $("data-msg");
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "crate-digger" || !Array.isArray(data.records)) throw new Error("bad");
    for (const p of data.photos || []) await db.put("photos", { id: p.id, blob: await (await fetch(p.data)).blob() });
    let added = 0, updated = 0;
    for (const r of data.records) {
      if (!r || !r.id || !r.source) continue;
      const i = records.findIndex((x) => x.id === r.id);
      if (i > -1) { records[i] = r; updated++; } else { records.push(r); added++; }
    }
    await db.putMany("records", data.records.filter((r) => r && r.id && r.source));
    if (data.wardrobe) wardrobe.restore(data.wardrobe);
    if (Array.isArray(data.playLog)) { playLog = notice.mergeLogs(playLog, data.playLog); db.setMeta("playLog", playLog).catch(() => {}); }
    msg.textContent = "Restored " + added + " new and " + updated + " updated records.";
    scheduleRender(); refreshDatalists();
  } catch (err) { msg.textContent = "That file isn't a Crate Digger backup."; }
});

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildCSV(list) {
  const head = ["artist", "title", "year", "label", "catno", "format", "genres", "styles", "shelf", "copies", "barcode", "notes", "discogs_url", "status", "added"];
  const rows = list.map((r) => [r.artist, r.title, r.year, r.label, r.catno, r.format, (r.genres || []).join("; "), (r.styles || []).join("; "), r.shelf, r.qty, r.barcode, r.notes, r.url, r.status, r.addedAt]);
  return "\uFEFF" + [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
$("csv-btn").addEventListener("click", async () => {
  if (!records.length) { $("data-msg").textContent = "The crate is empty."; return; }
  await saveFile("crate-digger-" + stamp() + ".csv", buildCSV(records), "text/csv");
});

$("erase-btn").addEventListener("click", (e) => { $("erase-n").textContent = records.length; $("erase-confirm").hidden = false; e.currentTarget.hidden = true; $("erase-no").focus(); });
$("erase-no").addEventListener("click", () => { $("erase-confirm").hidden = true; $("erase-btn").hidden = false; });
$("erase-yes").addEventListener("click", async () => {
  await db.clear("records"); await db.clear("photos");
  records = []; ui.sessionIds = [];
  photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls.clear();
  $("erase-confirm").hidden = true; $("erase-btn").hidden = false;
  $("data-msg").textContent = "Erased."; scheduleRender();
});

async function renderStorage() {
  const info = await storageInfo();
  const last = await db.getMeta("lastBackup", null);
  const mb = info.usage != null ? (info.usage / 1048576).toFixed(1) + " MB used" : "";
  const kept = info.persisted ? "Protected from automatic clean-up." : isStandalone() ? "" : "Add it to your Home Screen so iOS never clears it.";
  $("storage-line").textContent = [records.length + " records", mb, kept, last ? "Last backup " + new Date(last).toLocaleDateString() + "." : "No backup yet."].filter(Boolean).join(" · ");
}
function isStandalone() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }

/* =================== Navigation =================== */
function showView(v) {
  ui.view = v;
  ["scan", "collection", "settings"].forEach((n) => { $("view-" + n).hidden = n !== v; });
  document.querySelectorAll(".nav-btn").forEach((b) => { if (b.dataset.view === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  if (v !== "scan" && scanner.isOn()) stopScan();
  if (v === "scan") scanner.getDetector().catch(() => {});
  if (v === "collection") renderCollection();
  if (v === "settings") renderStorage();
  nowPlaying.place();
  window.scrollTo(0, 0);
  if (location.hash.slice(1) !== v) history.replaceState(null, "", "#" + v);
}
/* The Crate Digger wordmark doubles as a shortcut to Scan */
$("home-link").addEventListener("click", (e) => { e.preventDefault(); showView("scan"); });
$("nav").addEventListener("click", (e) => {
  const b = e.target.closest(".nav-btn"); if (!b) return;
  /* Tapping Collection while you're on it brings back the whole crate */
  if (b.dataset.view === "collection" && ui.view === "collection" && ui.attention) { showEverything(); return; }
  showView(b.dataset.view);
});

function renderAll() {
  $("nav-count").textContent = records.length;
  renderRecent();
  if (ui.view === "collection") renderCollection();
}

/* =================== Spindle: moments and plays =================== */
/* Plays: counted each time you say "Put it on" to one of Spindle's picks, and shown on the record's details. */
function markPlayed(r) {
  const before = { last: r.lastPlayed || null, plays: r.plays || 0 };
  r.plays = (r.plays || 0) + 1;
  r.lastPlayed = new Date().toISOString();
  lightsDown.react(r.plays === 1 ? "firstSpin" : "played");
  db.put("records", r).catch(() => {});
  if (ui.sheetId === r.id) renderSheet();
  if (ui.focusId === r.id) renderFocusDetails();
  wardrobe.played(r, before.last, before.plays, r.addedAt);
  /* Spindle's diary: what went on, and anything worth saying about it when the needle drops */
  playLog = notice.addPlay(playLog, r.id, r.lastPlayed);
  db.setMeta("playLog", playLog).catch(() => {});
  const n = notice.onPlay(r, before, records, playLog);
  playNote = n ? { id: r.id, line: n.line, at: Date.now() } : null;
  if (n) saveNoticed();
}
/* What he's said lately, kept so lines stay fresh between visits */
function saveNoticed() { noticed.__recent = notice.remember(); db.setMeta("noticed", noticed).catch(() => {}); }
let playLog = [], playNote = null, noticed = {};
/* The line for the needle drop, if one is waiting for this record (taken once) */
function takePlayNote(r) {
  const n = playNote;
  playNote = null;
  return n && n.id === r.id && Date.now() - n.at < 20000 ? n.line : "";
}
/* Something about your listening lately that he hasn't said in a fortnight, or "" */
function listeningLine() {
  const n = notice.fresh(notice.standing(records, playLog), noticed);
  if (!n) return "";
  noticed[n.key] = new Date().toISOString();
  noticed.__lastKind = n.key.split(":")[0];
  saveNoticed();
  return n.line;
}
function playedLine(r) {
  if (!r.plays) return "0 times. Spindle hasn't put it on yet.";
  return (r.plays === 1 ? "once" : r.plays + " times") + ", last " + ago(r.lastPlayed) + ".";
}
const DAY = 86400000;
function ago(iso) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 14 ? d + " days ago" : d < 60 ? Math.round(d / 7) + " weeks ago" : Math.round(d / 30) + " months ago";
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const say = (n) => (n < WORDS.length ? WORDS[n] : String(n));

/* Crate milestones, said once when the count lands on them */
const MILESTONES = {
  10: "Ten records. That's a stack now, not a pile.",
  25: "Twenty-five. Officially a collection. I don't make the rules.",
  50: "Fifty. You'll want a second shelf soon. Just saying.",
  100: "A hundred records. Somewhere a crate is very proud of you.",
  250: "Two hundred and fifty. At this point the records are collecting you.",
  500: "Five hundred. I'd like it noted I knew you when it was ten.",
  1000: "A thousand records. Take the afternoon off. You've earned it."
};
function milestoneLine(total) { return MILESTONES[total] || ""; }

/* A note about a record Spindle has just picked: new arrival, old favourite, or long-neglected. */
function noteFor(r) {
  const now = Date.now(), added = r.addedAt ? now - new Date(r.addedAt).getTime() : 0;
  if (r.plays >= 3) return "Old friend. That's play number " + (r.plays + 1) + ".";
  if (added < 7 * DAY && !r.plays) return "Fresh off the pile. Give it a proper first listen.";
  if (r.lastPlayed && now - new Date(r.lastPlayed).getTime() > 90 * DAY) return "Last played " + ago(r.lastPlayed) + ". It's been patient.";
  if (!r.plays && added > 180 * DAY) return "Been on the shelf a good while without a spin. Its turn.";
  return "";
}

/* Weather, if you've told him your town in Settings: { kind, temp, unit } or null */
let weather = null;
const townUnit = () => settings.townUnit || (/, (US|LR|MM)$/.test(settings.town || "") ? "F" : "C");
const townShort = () => (settings.town || "").split(",")[0];
async function checkWeather() {
  if (settings.townLat == null || !navigator.onLine) return;
  try { weather = await weatherNow(settings.townLat, settings.townLon, townUnit()); } catch (e) { weather = null; }
  wardrobe.setWeather(weather);
  lighting.refresh();
}
$("town-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("town").value.trim(), st = $("town-status");
  if (!name) {
    await saveSetting("town", ""); await saveSetting("townLat", null); await saveSetting("townLon", null);
    weather = null; lighting.refresh(); st.textContent = "Town cleared. No weather remarks."; return;
  }
  st.textContent = "Looking it up…";
  try {
    const t = await findTown(name);
    if (!t) { st.textContent = "Couldn't find " + name + ". Try adding the state or country."; return; }
    await saveSetting("town", t.label); await saveSetting("townLat", t.lat); await saveSetting("townLon", t.lon); await saveSetting("townUnit", t.unit);
    $("town").value = t.label;
    await checkWeather();
    st.textContent = "Got it: " + t.label + "." + (weather ? " Right now: " + describe(weather, new Date().getHours()) : "");
    if (weather) mood("happy", weatherGreeting(weather, new Date().getHours(), townShort()), 900);
  } catch (err) { st.textContent = err.message || "Couldn't reach the weather service."; }
});

/* What Spindle says when you open the app: the biggest thing that's happened, otherwise the time of day. */
function greetLine() {
  if (!records.length) return "";
  const now = Date.now(), h = new Date().getHours();
  const played = records.filter((r) => r.lastPlayed).map((r) => new Date(r.lastPlayed).getTime());
  const last = played.length ? Math.max(...played) : 0;
  const gap = last ? Math.floor((now - last) / DAY) : 0;
  if (gap >= 10) return say(gap) + " days since anything went on the platter. Not judging. Counting, though.";
  const haul = records.filter((r) => r.addedAt && now - new Date(r.addedAt).getTime() < DAY).length;
  if (haul >= 3) return say(haul) + " new ones since yesterday. Somebody went digging.";
  /* A remark on your listening, at most once a day */
  const today = new Date().toDateString();
  if (noticed.__day !== today) {
    const line = listeningLine();
    if (line) { noticed.__day = today; db.setMeta("noticed", noticed).catch(() => {}); return line; }
  }
  if (weather) return weatherGreeting(weather, h, townShort());
  if (h >= 0 && h < 5) return pick(["Past midnight. Headphones, maybe.", "Late one. Something quiet, for the neighbours' sake."]);
  if (h < 11) return pick(["Morning. Coffee first, then something gentle.", "Early. The good records are still waking up."]);
  if (h < 17) return pick(["Afternoon. Good light for reading liner notes.", "Afternoon. Perfect time for a side you've been ignoring."]);
  if (h < 23) return pick(["Evening. Prime listening hours.", "Evening. This is when the crate earns its keep."]);
  return "Getting late. One more side, then bed.";
}

/* =================== Boot =================== */
async function migrateV1() {
  if (await db.getMeta("migratedV1", false)) return;
  try {
    const raw = localStorage.getItem("crateDigger.v1");
    if (raw) {
      const s = JSON.parse(raw);
      const batch = [];
      for (const it of s.items || []) {
        const r = newRecord({ kind: it.kind === "barcode" || it.kind === "catno" ? it.kind : "query", value: it.value });
        r.qty = it.qty || 1;
        if (it.scannedAt) r.addedAt = it.scannedAt;
        const c = (it.candidates || []).find((x) => x.id === it.chosen);
        if (c) {
          Object.assign(r, { discogsId: c.id, artist: c.artist, title: c.title, year: c.year, country: c.country, label: c.label, catno: c.catno, format: c.format, cover: c.thumb, url: c.url, status: "matched" });
          r.synced = it.status === "added" || it.status === "owned";
        }
        batch.push(r);
      }
      await db.putMany("records", batch);
      if (s.token && !settings.token) { await saveSetting("token", s.token); if (s.username) await saveSetting("username", s.username); }
    }
  } catch (e) { /* nothing to migrate */ }
  await db.setMeta("migratedV1", true);
}

async function boot() {
  try {
    for (const k of Object.keys(settings)) settings[k] = await db.getMeta(k, settings[k]);
    await migrateV1();
    for (const k of ["token", "username"]) settings[k] = await db.getMeta(k, settings[k]);
    records = await db.all("records");
    playLog = await db.getMeta("playLog", null);
    if (!Array.isArray(playLog)) { playLog = notice.seedLog(records); db.setMeta("playLog", playLog).catch(() => {}); }
    noticed = (await db.getMeta("noticed", null)) || {};
    notice.recall(noticed.__recent);
  } catch (e) {
    banner("This browser won't let Crate Digger save data (private browsing?). Records will disappear when you close it.");
  }
  discogs.setToken(settings.token);
  $("token").value = settings.token;
  if (settings.username) setConn("ok", "Connected as " + settings.username);
  $("opt-sync").checked = settings.sync;
  $("opt-sound").checked = settings.sound;
  $("opt-buddy-sound").checked = settings.buddySound;
  setBuddySound(settings.buddySound);
  if (settings.mode === "carousel") settings.mode = "rack";
  $("group-by").value = settings.groupBy;
  $("sort-by").value = settings.sortBy;
  $("install-card").hidden = isStandalone();
  $("version-line").textContent = "Crate Digger " + VERSION;
  if (!window.isSecureContext) banner("The camera only works from an https:// address. Open the GitHub Pages link instead.", "info");
  refreshDatalists();

  /* Finish anything left half done last time. */
  records.forEach((r) => { if (r.status === "looking") r.status = "queued"; });
  if (settings.token) {
    records.filter((r) => r.status === "queued").forEach((r) => lookup(r, 1));
    records.filter((r) => r.discogsId && !r.detailed).forEach((r) => fetchDetails(r, 2));
  }

  const start = location.hash.slice(1);
  showView(["scan", "collection", "settings"].includes(start) ? start : records.length ? "collection" : "scan");
  renderAll();
  await initWardrobe({
    records: () => records,
    lightsOn: () => lightsDown.on,
    say: (line) => mood("happy", line, 1200),
    feel: () => feel.tick && feel.tick(),
    getMeta: (k, f) => db.getMeta(k, f).catch(() => f),
    setMeta: (k, v) => db.setMeta(k, v).catch(() => {})
  });
  await initBackup({
    records: () => records,
    save: saveBackup,
    getMeta: (k, f) => db.getMeta(k, f).catch(() => f),
    setMeta: (k, v) => db.setMeta(k, v).catch(() => {})
  });
  const hello = wardrobe.hasGift() ? "" : greetLine();
  if (hello) mood("", hello);
  /* Once the weather's in, it takes over the greeting unless something bigger was said (a long gap, a new haul). */
  $("town").value = settings.town || "";
  checkWeather().then(() => {
    if (!weather || $("bubble").textContent !== hello) return;
    const again = greetLine();
    if (again !== hello) mood("", again);
  });
  askPersistent();
  if ("serviceWorker" in navigator && window.isSecureContext && location.hostname !== "localhost") {
    /* When a new version takes over, reload once so the update is used now, not on the next open. */
    const hadOld = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadOld || reloaded) return;
      reloaded = true;
      if (scanner.isOn()) stopScan();
      location.reload();
    });
    navigator.serviceWorker.register("sw.js").then((reg) => reg.update()).catch(() => {});
  }
}

/* The records in Covers or List, in the order they're shown (for hide and seek) */
function seekEls() {
  return settings.mode === "covers" ? [...document.querySelectorAll("#covers [data-flip]")] : [...document.querySelectorAll("#list li > [data-open]")];
}

/* Spindle the buddy: what he's allowed to see and do in the app */
initBuddy({
  stage: shelfStage, shelf,
  mode: () => settings.mode,
  inCollection: () => ui.view === "collection",
  count: () => records.length,
  shelfRecord: (i) => shelfList[i],
  recordById: byId,
  hue: (r) => hue(r.artist + r.title),
  coverUrl: async (r) => (r.photoFront ? await photoUrl(r.photoFront) : r.cover || ""),
  note: noteFor,
  sayRecord() {
    const shelfy = ui.view === "collection" && (settings.mode === "rack" || settings.mode === "stack");
    if (shelfy && shelfList[shelf.index]) return shelfList[shelf.index];
    const pool = records.filter((r) => r.title);
    return pool.length ? pick(pool) : records[0];
  },
  /* Before he picks: the Collection is showing, nothing is pulled out or open, and no filter hides everything. */
  async prepare(all) {
    if (sheet.open) sheet.close();
    if (ui.focusId) unfocus();
    if (all || !viewList().length) { ui.category = "__all"; ui.search = ""; ui.attention = false; const cs = $("col-search"); if (cs) cs.value = ""; }
    if (ui.view !== "collection") showView("collection"); else renderCollection();
  },
  onPlayed: markPlayed,
  listen: (r) => listen.open(r),
  weather: () => weather,
  momentLine: () => (weather ? describe(weather, new Date().getHours()) : ""),
  /* "Something for right now": a record for the weather and the hour, and why */
  recommend(skip) {
    const out = recommend(records, weather, new Date().getHours(), skip);
    return out && { ...out, moment: describe(weather, new Date().getHours()) };
  },
  /* Where a record sits in the current Rack or Stack, or -1 */
  shelfIndexOf: (r) => shelfList.indexOf(r),
  soundOn: () => settings.buddySound,
  lightsDown() { if (ui.view !== "collection") showView("collection"); lightsDown.enter(); },
  host() { if (ui.view !== "collection") showView("collection"); host.start(); },
  setSound(on) { saveSetting("buddySound", on); $("opt-buddy-sound").checked = on; setBuddySound(on); },
  /* Hide and seek. Where he hides: one of the dustiest, longest-ignored records in the view, never twice running. */
  hideSpot(skipId) {
    const pool = (settings.mode === "rack" || settings.mode === "stack" ? shelfList : seekEls().map((el) => byId(el.dataset.flip || el.dataset.open))).filter(Boolean);
    const opts = pool.filter((r) => r.id !== skipId);
    if (!opts.length) return null;
    const top = opts.map((r) => ({ r, k: dustOf(r) * 1000 + idleDays(r) })).sort((a, b) => b.k - a.k).slice(0, Math.max(3, Math.ceil(opts.length * 0.15)));
    return pick(top).r;
  },
  /* The record (and its place in the view's order) under a tap, or null */
  recordAt(t) {
    const rk = t.closest && t.closest("#shelf .rk");
    if (rk) { const i = Number(rk.dataset.i); return shelfList[i] ? { record: shelfList[i], index: i } : null; }
    const el = t.closest && (t.closest("#covers .tile") || t.closest("#list li"));
    if (!el) return null;
    const key = el.querySelector(el.matches(".tile") ? "[data-flip]" : ":scope > [data-open]");
    const r = key && byId(key.dataset.flip || key.dataset.open);
    return r ? { record: r, index: seekEls().indexOf(key) } : null;
  },
  seekIndex(r) { return settings.mode === "rack" || settings.mode === "stack" ? shelfList.indexOf(r) : seekEls().findIndex((el) => (el.dataset.flip || el.dataset.open) === r.id); },
  seekCount() { return settings.mode === "rack" || settings.mode === "stack" ? shelfList.length : seekEls().length; },
  elementFor(r) {
    if (settings.mode === "rack" || settings.mode === "stack") { const i = shelfList.indexOf(r); return i < 0 ? null : shelfStage.querySelector('.rk[data-i="' + i + '"]'); }
    if (settings.mode === "covers") { const f = document.querySelector('#covers [data-flip="' + CSS.escape(r.id) + '"]'); return f && f.closest(".tile"); }
    const b = document.querySelector('#list li > [data-open="' + CSS.escape(r.id) + '"]'); return b && b.closest("li");
  },
  /* How long it's waited, for when he's found behind it */
  waitLine(r) {
    if (!r.plays) return r.addedAt && Date.now() - new Date(r.addedAt) > 30 * DAY ? "Never played. It's been here since " + new Date(r.addedAt).toLocaleDateString(undefined, { month: "long", year: "numeric" }) + "." : "Not played yet. Good place to hide.";
    const w = dustWords(r);
    if (!r.lastPlayed) return "Played " + (r.plays === 1 ? "once" : r.plays + " times") + ", not lately." + (w ? " " + w + " on the sleeve, too." : "");
    return "Last played " + ago(r.lastPlayed) + "." + (w ? " " + w + " on the sleeve, too." : "");
  },
  /* "Tell me something": one fact about a record, from what the app already knows */
  fact: (r) => factFor(r, records),
  /* "Tell me something" sometimes: what he's noticed about your listening */
  listening: listeningLine,
  wardrobe,
  backup
});

/* Lights Down: the records full screen, with Spindle in his chair in the corner */
initLightsDown({
  mode: () => settings.mode,
  setMode(m) { saveSetting("mode", m); renderCollection(); },
  rerender() { shelfList = []; renderCollection(); },
  list: viewList,
  art: (r) => art(r),
  sizeVars,
  label: (r) => displayArtist(r) + ", " + displayTitle(r),
  hydrate: hydratePhotos,
  currentId() {
    if (settings.mode === "rack" || settings.mode === "stack") return shelfList[shelf.index] ? shelfList[shelf.index].id : null;
    return ui.ldLast || null;
  },
  goToRecord(id) {
    ui.ldLast = id;
    if (settings.mode === "rack" || settings.mode === "stack") {
      const i = shelfList.findIndex((r) => r.id === id);
      if (i >= 0) { ui.carId = id; shelf.goTo(i, false); }
      return;
    }
    const el = document.querySelector(settings.mode === "covers" ? '#covers [data-flip="' + CSS.escape(id) + '"]' : '#list [data-open="' + CSS.escape(id) + '"]');
    if (!el) return;
    const d = el.closest("details"); if (d) d.open = true;
    el.scrollIntoView({ block: "center" });
    el.classList.remove("ld-here"); void el.offsetWidth; el.classList.add("ld-here");
  },
  isFocused: () => !!ui.focusId || sheet.open,
  cancelDrag: () => shelf.cancelDrag(),
  setShelfZoom: (z) => shelf.setZoom(z),
  getMeta: (k, f) => db.getMeta(k, f).catch(() => f),
  setMeta: (k, v) => db.setMeta(k, v).catch(() => {}),
  host: () => host.start(),
  /* For "Tell me something" in his chair: the record in front of you, or any record */
  record() {
    const id = this.currentId();
    const r = (id && byId(id)) || pick(viewList().length ? viewList() : records);
    return r || null;
  },
  fact: (r) => factFor(r, records),
  soundOn: () => settings.buddySound,
  setSound(on) { saveSetting("buddySound", on); $("opt-buddy-sound").checked = on; setBuddySound(on); },
  onEnter: () => wardrobe.lightsDown(),
  announce
});
$("ld-enter").addEventListener("click", () => lightsDown.enter());

/* Listening mode: the turntable that opens when you put a record on */
initListen({
  sizeOf,
  /* What Spindle has noticed about this play (a run of one genre, an old favourite back), if anything */
  playNote: takePlayNote,
  hue: (r) => hue(r.artist + r.title),
  artist: displayArtist,
  coverUrl: async (r) => (r.photoFront ? await photoUrl(r.photoFront) : r.cover || ""),
  backUrl: async (r) => (r.photoBack ? await photoUrl(r.photoBack) : r.back || ""),
  lightsOn: () => lightsDown.on,
  flipSide: () => lightsDown.react("flipSide"),
  onClose: () => host.listenClosed(),
  /* "Leave it playing" isn't offered during Spindle's Curator's Route, which plays its three in order */
  canLeave: () => !host.on,
  onChange() {
    /* Left playing from a pulled-out record: it goes back to the shelf, and its sleeve onto the stand */
    if (listen.away && ui.focusId && ui.focusId === listen.playingId) unfocus();
    nowPlaying.changed();
  },
  announce
});

/* The now-playing sleeve: on the Rack's ledge, or in the corner, while a record is on */
initNowPlaying({
  stage: shelfStage,
  onRack: () => ui.view === "collection" && settings.mode === "rack" && !$("mode-shelf").hidden,
  lightsOn: () => lightsDown.on,
  hue: (r) => hue(r.artist + r.title),
  artist: displayArtist,
  refreshShelf() { if (shelfList.length && !shelfStage.classList.contains("dragging")) for (let i = 0; i < shelfList.length; i++) shelf.refresh(i); }
});

/* Spindle Host mode: the Curator's Route, a three-record tour of the Rack in Lights Down */
/* Living-room lighting in Lights Down: follows the clock and the weather for your town */
initLighting({
  weather: () => weather,
  async refreshWeather() { await checkWeather(); return weather; },
  getMeta: (k, f) => db.getMeta(k, f).catch(() => f),
  setMeta: (k, v) => db.setMeta(k, v).catch(() => {})
});

initHost({
  stage: shelfStage,
  count: () => viewList().length,
  lightsOn: () => lightsDown.on,
  lightsDown: () => lightsDown.enter(true),
  react: (k) => lightsDown.react(k),
  mode: () => settings.mode,
  setMode(m) { saveSetting("mode", m); renderCollection(); },
  shelfList: () => shelfList.slice(),
  shelfIndexOf: (r) => shelfList.indexOf(r),
  index: () => shelf.index,
  step: (n) => shelf.step(n),
  goTo: (i) => shelf.goTo(i),
  pause: (on) => shelf.pause(on),
  pullOut: (i) => focusRecord(i),
  unfocus,
  play(r) { markPlayed(r); listen.open(r); },
  artist: displayArtist,
  hue: (r) => hue(r.artist + r.title),
  art: (r) => art(r),
  sizeVars,
  hydrate: hydratePhotos,
  onRouteDone: () => wardrobe.routeDone()
});

window.__crate = { scanner, discogs, buildCSV, groupOf, dustClock, rerender() { shelfList = []; renderAll(); }, get records() { return records; } };
boot();
