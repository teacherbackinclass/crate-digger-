import { db, askPersistent, storageInfo, uid } from "./db.js";
import * as discogs from "./discogs.js";
import * as scanner from "./scanner.js";

const VERSION = "2.1.0";

/* =================== State =================== */
let records = [];
const settings = { token: "", username: "", sync: false, sound: true, groupBy: "genre", sortBy: "artist", mode: "carousel" };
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
let renderQueued = false;
function saveRec(r) {
  db.put("records", r).catch(() => toast("Couldn't save. Is the phone out of space?"));
  scheduleRender();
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

function art(r, side = "front") {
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
  return '<span class="disc' + (cls ? " " + cls : "") + '" style="--vc:' + (r.vinylColor || "#120818") + ";--c1:" + hue(r.artist + r.title) + '" aria-hidden="true"></span>';
}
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
  $("spindle").className = "spindle " + (m || "");
  if (line) $("bubble").textContent = line;
  clearTimeout(moodTimer);
  if (m === "happy" || m === "sad") moodTimer = setTimeout(() => { $("spindle").className = "spindle"; }, hold);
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
  r.back = ""; r.images = []; r.tracklist = []; r.detailed = false; r.vinylColor = "";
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
    applyCandidate(r, found[0]);
    r.candidates = found.slice(0, 12).map(slim);
    const pool = found[0].vinyl ? found.filter((c) => c.vinyl) : found;
    const distinct = new Set(pool.map((c) => (c.artist + "|" + c.title).toLowerCase()));
    r.status = distinct.size > 1 ? "pick" : "matched";
    saveRec(r);
    if (r.status === "matched" && ui.sessionIds.includes(r.id)) {
      mood("happy", "Found it: " + r.artist + ", " + r.title + ".", 900);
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
      cover: d.cover || cur.cover, back: d.back, vinylColor: d.vinylColor || cur.vinylColor || "", images: d.images, tracklist: d.tracklist, url: d.url, detailed: true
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
function onCode(code) {
  const existing = records.find((r) => r.barcode === code);
  if (existing) {
    chirp("dupe"); flash("dupe");
    mood("think", "Already have that one" + (existing.title ? ": " + existing.title : "") + ". A second copy? Open it and bump Copies.");
    toast("Already in your crate");
    announce("Already in your collection");
    return;
  }
  const r = newRecord({ kind: "barcode", value: code });
  records.push(r);
  ui.sessionIds.unshift(r.id);
  chirp("ok"); flash("flash");
  const n = ui.sessionIds.length;
  mood("happy", n % 25 === 0 ? n + " records this session! You're on a roll." : LINES[n % LINES.length] + " #" + n, 700);
  announce("Captured " + code.split("").join(" "));
  saveRec(r);
  lookup(r, 1);
}
const LINES = ["Got it!", "Into the crate!", "Nice one.", "Spin it!", "Another gem.", "Dug it.", "Groovy.", "Keep 'em coming."];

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
  chirp("ok"); mood("happy", "Dug it out by name. Nice.", 800);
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
  mood("happy", "Typed in by hand. Respect.", 800);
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
  att.hidden = n === 0 && !ui.attention;
  att.textContent = ui.attention ? "Showing records that need a look. Show everything" : n + (n === 1 ? " record needs" : " records need") + " a look";
  att.setAttribute("aria-pressed", String(ui.attention));
}

function renderCollection() {
  $("col-total").textContent = records.length ? records.length + (records.length === 1 ? " record" : " records") : "";
  renderCats();
  const list = viewList();
  const empty = $("col-empty");
  empty.hidden = list.length > 0;
  empty.textContent = records.length ? "Nothing matches. Clear the search or pick All." : "Your crate is empty. Head to Scan and start digging.";
  ["carousel", "covers", "list"].forEach((m) => { $("mode-" + m).hidden = settings.mode !== m || !list.length; });
  document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === settings.mode)));
  if (!list.length) return;
  if (settings.mode === "carousel") renderCarousel(list);
  if (settings.mode === "covers") renderCovers(list);
  if (settings.mode === "list") renderList(list);
}

/* =================== View 1: Flip (carousel) =================== */
const track = $("car-track");
let carList = [];
let carIndex = 0;
let carBack = false;

/* Sleeves overlap like records leaning in a crate, so the distance between them is less than their width. */
function slideWidth() {
  const s = track.children;
  if (s.length > 1) return s[1].offsetLeft - s[0].offsetLeft || 1;
  return s[0] ? s[0].offsetWidth : 1;
}

function renderCarousel(list) {
  carList = list;
  let want = Math.max(0, list.findIndex((r) => r.id === ui.carId));
  track.innerHTML = list.map((r, i) =>
    '<li class="slide" data-i="' + i + '" aria-roledescription="slide" aria-label="' + (i + 1) + " of " + list.length + ": " + esc(displayArtist(r) + ", " + displayTitle(r)) + '">' +
      '<span class="sl">' + disc(r) + (i === want && carBack ? art(r, "back") : art(r)) + "</span></li>").join("");
  hydratePhotos(track);
  const sc = $("scrubber");
  sc.max = String(Math.max(0, list.length - 1));
  carIndex = -1;
  /* Jump without animation to the record we were on. */
  track.scrollLeft = want * slideWidth();
  updateCarousel(true, true);
}

/* Records near the middle face you; the further out, the more they turn until only a sliver
   of the sleeve shows, like flipping through a packed shelf. */
function updateCarousel(force, all) {
  const w = slideWidth();
  const pos = track.scrollLeft / w;
  const idx = Math.max(0, Math.min(carList.length - 1, Math.round(pos)));
  const slides = track.children;
  const full = slides[0] ? slides[0].offsetWidth : 0;
  const from = all ? 0 : Math.max(0, Math.floor(pos) - 30), to = all ? slides.length - 1 : Math.min(slides.length - 1, Math.ceil(pos) + 30);
  for (let i = from; i <= to; i++) {
    const d = i - pos, ad = Math.min(Math.abs(d), 1), sg = Math.sign(d);
    const st = slides[i].style;
    st.setProperty("--tx", (sg * ad * full * 0.42).toFixed(1) + "px");
    st.setProperty("--ry", (-sg * ad * 72).toFixed(1) + "deg");
    st.setProperty("--sc", (1 - ad * 0.1).toFixed(3));
    st.setProperty("--shade", (Math.min(Math.abs(d), 6) * 0.07 + ad * 0.12).toFixed(2));
    st.zIndex = String(1000 - Math.round(Math.abs(d) * 10));
  }
  if (idx !== carIndex || force) {
    if (slides[carIndex]) slides[carIndex].classList.remove("current");
    if (carBack && slides[carIndex] && carList[carIndex]) { slides[carIndex].querySelector(".art").outerHTML = art(carList[carIndex]); hydratePhotos(slides[carIndex]); }
    if (idx !== carIndex) carBack = false;
    carIndex = idx;
    if (slides[idx]) slides[idx].classList.add("current");
    const r = carList[idx];
    ui.carId = r ? r.id : null;
    $("scrubber").value = String(idx);
    $("car-prev").disabled = idx <= 0;
    $("car-next").disabled = idx >= carList.length - 1;
    renderCarInfo(r);
  }
}

function renderCarInfo(r) {
  const box = $("car-info");
  if (!r) { box.innerHTML = ""; return; }
  const tags = [r.year, ...(r.genres || []), ...(r.styles || []).slice(0, 2), r.shelf].filter(Boolean);
  box.innerHTML =
    '<span class="eyebrow">' + esc(groupOf(r)) + "</span>" +
    '<div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + "</div>" +
    '<div class="sub">' + esc([r.year, r.label, r.format].filter(Boolean).join(" · ")) + "</div>" +
    (tags.length ? '<div class="tags">' + tags.map((t) => '<span class="tag">' + esc(t) + "</span>").join("") + "</div>" : "") +
    '<div class="row"><button class="btn small go" type="button" data-open="' + r.id + '">Details</button>' +
    '<button class="btn small" type="button" id="car-flip" aria-pressed="' + carBack + '">' + (carBack ? "Show front" : "Show back") + "</button></div>" +
    '<span class="sub">' + (carIndex + 1) + " of " + carList.length + "</span>";
}

function goTo(i, smooth = true) {
  i = Math.max(0, Math.min(carList.length - 1, i));
  track.scrollTo({ left: i * slideWidth(), behavior: smooth && !reduceMotion() ? "smooth" : "auto" });
}
function reduceMotion() { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }

let carRaf = 0;
track.addEventListener("scroll", () => {
  cancelAnimationFrame(carRaf);
  carRaf = requestAnimationFrame(() => updateCarousel());
}, { passive: true });
$("car-prev").addEventListener("click", () => goTo(carIndex - 1));
$("car-next").addEventListener("click", () => goTo(carIndex + 1));
$("scrubber").addEventListener("input", (e) => goTo(Number(e.target.value), false));
track.addEventListener("keydown", (e) => {
  const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
  if (k) { e.preventDefault(); goTo(carIndex + k); }
  else if (e.key === "Home") { e.preventDefault(); goTo(0); }
  else if (e.key === "End") { e.preventDefault(); goTo(carList.length - 1); }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (carList[carIndex]) openSheet(carList[carIndex].id); }
});
/* Mouse wheel: one notch moves one record, vertical wheels included. */
let wheelAt = 0, wheelAcc = 0;
track.addEventListener("wheel", (e) => {
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (!d) return;
  e.preventDefault();
  wheelAcc += d;
  const now = performance.now();
  if (Math.abs(wheelAcc) > 30 && now - wheelAt > 160) {
    goTo(carIndex + Math.sign(wheelAcc));
    wheelAt = now; wheelAcc = 0;
  }
}, { passive: false });
/* Mouse drag (touch already swipes natively). */
let drag = null;
track.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  drag = { x: e.clientX, left: track.scrollLeft, moved: false, id: e.pointerId };
});
track.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; track.classList.add("dragging"); track.setPointerCapture(drag.id); }
  if (drag.moved) track.scrollLeft = drag.left - dx;
});
function endDrag(e) {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.moved) return;
  track.classList.remove("dragging");
  const w = slideWidth(), dx = e.clientX - d.x;
  let i = Math.round(track.scrollLeft / w);
  if (Math.abs(dx) > w * 0.15 && i === Math.round(d.left / w)) i -= Math.sign(dx);
  goTo(i);
  track._suppressClick = true;
  setTimeout(() => { track._suppressClick = false; }, 50);
}
track.addEventListener("pointerup", endDrag);
track.addEventListener("pointercancel", endDrag);
track.addEventListener("click", (e) => {
  if (track._suppressClick) return;
  const s = e.target.closest(".slide"); if (!s) return;
  const i = Number(s.dataset.i);
  if (i === carIndex) openSheet(carList[i].id); else goTo(i);
});
$("car-info").addEventListener("click", (e) => {
  if (e.target.id !== "car-flip") return;
  carBack = !carBack;
  const s = track.children[carIndex], r = carList[carIndex];
  if (s && r) { s.querySelector(".art").outerHTML = art(r, carBack ? "back" : "front"); hydratePhotos(s); }
  renderCarInfo(r);
  $("car-flip").focus();
});
window.addEventListener("resize", () => { if (settings.mode === "carousel" && ui.view === "collection") goTo(carIndex, false); });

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
      '<div class="tile"><button class="flip" type="button" data-flip="' + r.id + '" aria-pressed="' + ui.flipAll + '" aria-label="Flip cover of ' + esc(displayArtist(r) + ", " + displayTitle(r)) + '">' +
      '<span class="flip-in"><span class="face front">' + art(r) + '<span class="side-tag">Front</span></span>' +
      '<span class="face back">' + art(r, "back") + '<span class="side-tag">Back</span></span></span></button>' +
      '<button class="cap" type="button" data-open="' + r.id + '"><div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + (r.year ? " · " + esc(r.year) : "") + "</div></button></div>"
    ).join("") + "</div>").join("");
  hydratePhotos(box);
}
$("covers").addEventListener("click", (e) => {
  const f = e.target.closest("[data-flip]"); if (!f) return;
  f.setAttribute("aria-pressed", String(f.getAttribute("aria-pressed") !== "true"));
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
      '<li><button type="button" data-open="' + r.id + '">' + art(r) + '<span class="meta"><div class="a">' + esc(displayArtist(r)) + '</div><div class="t">' + esc(displayTitle(r)) + "</div></span>" +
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
  renderCollection();
});
$("attention").addEventListener("click", () => { ui.attention = !ui.attention; ui.category = "__all"; ui.carId = null; renderCollection(); });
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
  if (o && !o.closest("#car-track")) openSheet(o.dataset.open);
  const g = e.target.closest("[data-goto]");
  if (g) showView(g.dataset.goto);
});

/* Arrow keys flip the crate from anywhere in the collection, unless you're typing. */
document.addEventListener("keydown", (e) => {
  if (ui.view !== "collection" || settings.mode !== "carousel" || $("sheet").open) return;
  if (e.target.closest("input, select, textarea, [contenteditable], #car-track")) return;
  if (e.key === "ArrowRight") { e.preventDefault(); goTo(carIndex + 1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); goTo(carIndex - 1); }
});

/* =================== Record details =================== */
const sheet = $("sheet");
function openSheet(id) {
  const r = byId(id); if (!r) return;
  ui.sheetId = id;
  renderSheet();
  if (!sheet.open) sheet.showModal();
  if (r.discogsId && !r.detailed) fetchDetails(r, 0);
}
sheet.addEventListener("close", () => { ui.sheetId = null; });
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
    '<div class="hero"><div class="hero-rec">' + disc(r, "out") + art(r) + "</div></div>" +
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
      : '<dl class="facts">' + fact("Year", r.year) + fact("Label", r.label) + fact("Cat #", r.catno) + fact("Format", r.format) + fact("Country", r.country) + fact("Barcode", r.barcode) + "</dl>") +
    "<h3>Front &amp; back</h3><div class=\"covers2\">" + slot(r, "front") + slot(r, "back") + "</div>" +
    '<div class="two"><label class="field">My shelf<input class="input" list="shelf-list" data-edit="shelf" placeholder="e.g. Living room, Sell" value="' + esc(r.shelf) + '"></label>' +
    '<label class="field">Copies<input class="input" type="number" min="1" max="99" data-edit="qty" value="' + r.qty + '"></label></div>' +
    '<label class="field">Notes<textarea class="input" data-edit="notes" placeholder="Condition, where you found it, price…">' + esc(r.notes) + "</textarea></label>" +
    (r.tracklist && r.tracklist.length ? "<h3>Tracklist</h3><ol class=\"tracks\">" + r.tracklist.map((t) => '<li><span class="p">' + esc(t.pos) + "</span><span>" + esc(t.title) + '</span><span class="d">' + esc(t.dur) + "</span></li>").join("") + "</ol>" : "") +
    (r.candidates && r.candidates.length > 1 ?
      '<details class="drawer"' + (r.status === "pick" ? " open" : "") + "><summary>Not the right pressing? (" + r.candidates.length + ')</summary><div class="picks">' +
      r.candidates.map((c, i) => '<button type="button" data-pick="' + i + '" aria-current="' + (c.discogsId === r.discogsId) + '">' + art({ ...c, status: "matched", source: { kind: "query" } }) +
        "<span><b>" + esc(c.artist) + "</b> – " + esc(c.title) + '<div class="sub">' + esc([c.year, c.country, c.label, c.catno, c.format].filter(Boolean).join(" · ")) + "</div></span></button>").join("") + "</div></details>" : "") +
    '<div class="row">' + (r.url ? '<a class="btn small" href="' + esc(r.url) + '" target="_blank" rel="noopener">Open on Discogs</a>' : "") +
    (r.discogsId && !r.detailed ? '<span class="hint">Loading back cover and tracklist…</span>' : "") + "</div>" +
    '<div class="danger-zone row"><button class="btn small hot" type="button" data-remove>Remove from collection</button>' +
    '<span id="remove-confirm" hidden><b>Remove it?</b> <button class="btn small hot" type="button" data-remove-yes>Yes</button> <button class="btn small ghost" type="button" data-remove-no>No</button></span></div>';
  hydratePhotos(body);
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
    records = records.filter((x) => x.id !== r.id);
    ui.sessionIds = ui.sessionIds.filter((x) => x !== r.id);
    await db.del("records", r.id);
    for (const p of [r.photoFront, r.photoBack]) if (p) db.del("photos", p);
    if (r.barcode) scanner.forget(r.barcode);
    sheet.close(); scheduleRender(); toast("Removed");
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

$("backup-btn").addEventListener("click", async () => {
  const msg = $("data-msg");
  msg.textContent = "Packing your crate…";
  const photos = await db.all("photos");
  const packed = [];
  for (const p of photos) packed.push({ id: p.id, data: await blobToDataURL(p.blob) });
  const json = JSON.stringify({ app: "crate-digger", version: 2, exportedAt: new Date().toISOString(), records, photos: packed });
  const how = await saveFile("crate-digger-backup-" + stamp() + ".json", json, "application/json");
  msg.textContent = how === "cancelled" ? "" : "Backup of " + records.length + " records and " + packed.length + " photos " + (how === "shared" ? "ready." : "downloaded.");
  if (how !== "cancelled") db.setMeta("lastBackup", new Date().toISOString()).then(renderStorage);
});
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
  window.scrollTo(0, 0);
  if (location.hash.slice(1) !== v) history.replaceState(null, "", "#" + v);
}
$("nav").addEventListener("click", (e) => { const b = e.target.closest(".nav-btn"); if (b) showView(b.dataset.view); });

function renderAll() {
  $("nav-count").textContent = records.length;
  renderRecent();
  if (ui.view === "collection") renderCollection();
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
  } catch (e) {
    banner("This browser won't let Crate Digger save data (private browsing?). Records will disappear when you close it.");
  }
  discogs.setToken(settings.token);
  $("token").value = settings.token;
  if (settings.username) setConn("ok", "Connected as " + settings.username);
  $("opt-sync").checked = settings.sync;
  $("opt-sound").checked = settings.sound;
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
  askPersistent();
  if ("serviceWorker" in navigator && window.isSecureContext && location.hostname !== "localhost") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

window.__crate = { scanner, discogs, buildCSV, groupOf, get records() { return records; } };
boot();
