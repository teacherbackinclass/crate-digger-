/* Lights Down: the records and nothing else.
   The header, tabs, filters and buttons fade away and the Collection fills the screen in whichever
   view you were in. Swipe in from either edge (or anywhere, outside the Rack) to change view, pinch in
   to see the whole wall, and tap a record on the wall to dive back to it. Spindle sits in the corner in
   his armchair like a light switch: tap him for the same four choices as in the app (pick, liner notes,
   hang out, not now), plus the views and Lights up.
   He stays still at rest. Only a First Spin (a record's first ever play) and the Flip Side (turning a
   sleeve over) get him moving. Everything about the app goes through `api`, handed over by app.js. */

import { lighting } from "./lighting.js";
import { BACK } from "./buddy.js";

const MODES = ["rack", "stack", "covers", "list"];
const NAMES = { rack: "Rack", stack: "Stack", covers: "Covers", list: "List" };
const EDGE = 28; /* px from the screen edge where a view swipe can start in the Rack */
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

let api = null;
const st = { on: false, wall: false, menu: false, intro: -1, lastFlip: 0, themeWas: "" };

/* ---------- The pieces, added once at the end of the page ---------- */
document.body.insertAdjacentHTML("beforeend",
  '<div class="ld-dim" id="ld-dim" hidden></div>' +
  '<div class="ld-wall" id="ld-wall" role="dialog" aria-label="The whole wall. Tap a record to go to it." hidden><div class="ld-wall-grid" id="ld-wall-grid"></div></div>' +
  '<div class="ld-pill" id="ld-pill" aria-hidden="true" hidden></div>' +
  '<button class="ld-chair" id="ld-chair" type="button" aria-label="Spindle. Tap for help, views or Lights up." hidden></button>' +
  '<div class="ld-tag" id="ld-tag" aria-hidden="true" hidden></div>' +
  '<div class="say ld-menu" id="ld-menu" role="dialog" aria-label="Spindle" hidden></div>');
const $ = (id) => document.getElementById(id);
const dim = $("ld-dim"), wall = $("ld-wall"), grid = $("ld-wall-grid"), pill = $("ld-pill"), chair = $("ld-chair"), tag = $("ld-tag"), card = $("ld-menu");

/* Spindle in his chair. His record body and face are copied from the sticker, so he's exactly himself;
   the chair, his resting arms and his dangling legs are drawn around him. */
function buildChair() {
  const src = document.querySelector("#sticker svg .body");
  chair.innerHTML =
    '<svg viewBox="0 0 160 172" role="presentation">' +
    /* chair: back, cushion, skirt, stubby legs, arms */
    '<g class="ld-c">' +
    '<path d="M44 160 l-3 10 M116 160 l3 10" stroke="#0D0511" stroke-width="6" stroke-linecap="round"/>' +
    '<rect x="24" y="16" width="112" height="104" rx="34" fill="#1FB5A8" stroke="#0D0511" stroke-width="4"/>' +
    '<path d="M44 34 q36 -14 72 0" fill="none" stroke="#FFF1D6" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/>' +
    '<rect x="30" y="122" width="100" height="40" rx="8" fill="#178F85" stroke="#0D0511" stroke-width="4"/>' +
    '<rect x="28" y="104" width="104" height="24" rx="10" fill="#F5B700" stroke="#0D0511" stroke-width="4"/>' +
    '<rect x="6" y="80" width="34" height="80" rx="15" fill="#1FB5A8" stroke="#0D0511" stroke-width="4"/>' +
    '<rect x="120" y="80" width="34" height="80" rx="15" fill="#1FB5A8" stroke="#0D0511" stroke-width="4"/>' +
    "</g>" +
    /* Spindle, sunk into the cushion */
    '<g class="ld-sp"><g transform="translate(80 68) scale(.74) translate(-60 -58)">' + (src ? src.outerHTML.replace(/\sid="[^"]*"/g, "") : "") + "</g></g>" +
    /* arms resting on the chair arms */
    '<g class="ld-arms" fill="none" stroke="#0D0511" stroke-width="4" stroke-linecap="round">' +
    '<path d="M44 82 q-10 4 -18 0"/><path d="M116 82 q10 4 18 0"/>' +
    '<circle cx="24" cy="81" r="5.5" fill="#FFF1D6" stroke-width="3"/><circle cx="136" cy="81" r="5.5" fill="#FFF1D6" stroke-width="3"/>' +
    "</g>" +
    /* legs over the cushion's edge, feet off the floor */
    '<g class="ld-leg l"><path d="M70 104 L66 142" stroke="#0D0511" stroke-width="4.5" stroke-linecap="round"/>' +
    '<path d="M54 146 q2 -7 12 -5 l5 2 q2 5 -3 6 h-12 q-3 0 -2 -3z" fill="#F0447F" stroke="#0D0511" stroke-width="3"/></g>' +
    '<g class="ld-leg r"><path d="M90 104 L94 142" stroke="#0D0511" stroke-width="4.5" stroke-linecap="round"/>' +
    '<path d="M106 146 q-2 -7 -12 -5 l-5 2 q-2 5 3 6 h12 q3 0 2 -3z" fill="#1FB5A8" stroke="#0D0511" stroke-width="3"/></g>' +
    "</svg>";
}

/* ---------- In and out ---------- */
async function enter(quiet) {
  if (st.on) return;
  st.on = true; st.fs = false;
  if (api.onEnter) api.onEnter();
  /* A real full screen where the browser has one (desktop, Android), asked for while it's still your tap.
     An iPhone Home Screen app is already full screen. */
  try { const el = document.documentElement; if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {}); } catch (e) { /* not offered */ }
  if (!chair.firstChild) buildChair();
  Object.assign(zoom, await api.getMeta("ldZoom", {}));
  await fade(() => {
    restoreZoom(true);
    document.body.classList.add("lights-down");
    chair.hidden = false;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { st.themeWas = meta.content; meta.content = "#0D0511"; }
    api.rerender();
    window.scrollTo(0, 0);
  });
  api.announce("Lights down. Just the records. Spindle is in the bottom corner if you need him.");
  if (!quiet && !(await api.getMeta("ldIntroSeen", false))) setTimeout(() => { if (st.on) intro(0); }, reduced ? 0 : 650);
  /* Otherwise, the first time the lights go down this visit, a word about the light in the room */
  else if (!st.saidLight) setTimeout(() => {
    const line = lighting.remark();
    if (st.on && !st.menu && line) { st.saidLight = true; say(line, 3200); }
  }, reduced ? 300 : 1400);
}
async function leave() {
  if (!st.on) return;
  st.on = false;
  closeCard(); closeWall();
  await fade(() => {
    document.body.classList.remove("lights-down");
    restoreZoom(false);
    chair.hidden = true; tag.hidden = true; pill.hidden = true;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && st.themeWas) meta.content = st.themeWas;
    api.rerender();
  });
  try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { /* ignore */ }
  api.announce("Lights up.");
}
/* The room dims, the change happens in the dark, and it comes back up. */
function fade(fn) {
  if (reduced) { fn(); return Promise.resolve(); }
  dim.hidden = false; dim.classList.remove("up"); void dim.offsetWidth; dim.classList.add("down");
  return new Promise((res) => setTimeout(() => {
    fn();
    dim.classList.remove("down"); dim.classList.add("up");
    setTimeout(() => { dim.hidden = true; dim.classList.remove("up"); res(); }, 360);
  }, 300));
}
/* Leaving the browser's full screen (Esc on a computer) turns the lights back up too. */
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) { st.fs = true; return; }
  if (st.on && st.fs) leave();
});

/* ---------- Changing view ---------- */
function setMode(m) {
  if (!MODES.includes(m) || m === api.mode()) { showPill(); return; }
  restoreZoom(true, m);
  api.setMode(m);
  window.scrollTo(0, 0);
  showPill();
}
function stepMode(n) {
  const i = MODES.indexOf(api.mode());
  setMode(MODES[(i + n + MODES.length) % MODES.length]);
}
let pillTimer = 0;
function showPill(text) {
  pill.innerHTML = text ? esc(text) : '<b>' + NAMES[api.mode()] + "</b>" + MODES.map((m) => '<i class="' + (m === api.mode() ? "on" : "") + '"></i>').join("");
  pill.hidden = false;
  pill.classList.remove("out"); void pill.offsetWidth;
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => { pill.classList.add("out"); pillTimer = setTimeout(() => { pill.hidden = true; }, 400); }, 1100);
}

/* ---------- Gestures ---------- */
/* In the Rack a sideways drag moves the records, so a view swipe has to start at the screen's edge.
   The shelf never sees a touch that starts there. */
const nearEdge = (x) => x < EDGE || x > innerWidth - EDGE;
/* While Spindle hosts a Curator's Route, the tour drives the rack and gestures sit out. */
const hosting = () => document.body.classList.contains("hosting");
addEventListener("pointerdown", (e) => {
  if (!st.on || st.wall || st.menu || hosting() || e.pointerType === "mouse") return;
  if (nearEdge(e.clientX) && !api.isFocused()) e.stopPropagation();
}, true);

/* ---------- Pinch: zoom the records in and out, in every view and on the wall ----------
   Pinch out (fingers apart) to get closer, pinch in to see more at once. Each view keeps its own zoom.
   Works from a touch screen (two fingers), Safari's own pinch events (iPhone, iPad, Mac trackpad),
   and Chrome/Edge/Firefox trackpads (a pinch arrives as ctrl+wheel). While two fingers are down,
   nothing counts as a swipe, until every finger is off the glass. */
const ZOOM = { rack: [0.45, 2.2], stack: [0.45, 2.2], covers: [0.4, 2.8], list: [0.8, 1.8], wall: [0.45, 3] };
const zoom = { rack: 1, stack: 1, covers: 1, list: 1, wall: 1 };
const pz = { on: false, src: "", r: 1, z0: 1, key: "", timer: 0 };
const zkey = () => (st.wall ? "wall" : api.mode());
function wallCols() { return Math.max(2, Math.round(Math.sqrt(api.list().length * innerWidth / Math.max(1, innerHeight)) / zoom.wall)); }
/* The record nearest the middle of the screen, so a zoom keeps it where it was. */
function anchor() {
  const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const it = el && el.closest(".ld-tile, .tile, .rows li");
  return it ? { it, top: it.getBoundingClientRect().top } : null;
}
function applyZoom(key, z) {
  const [lo, hi] = ZOOM[key];
  z = Math.max(lo, Math.min(hi, z));
  zoom[key] = z;
  if (key === "rack" || key === "stack") { api.setShelfZoom(z); return; }
  const a = anchor();
  if (key === "covers") document.body.style.setProperty("--ldz", z.toFixed(3));
  else if (key === "list") document.body.style.setProperty("--ldzl", z.toFixed(3));
  else if (key === "wall") grid.style.setProperty("--cols", String(wallCols()));
  if (a) {
    const dy = a.it.getBoundingClientRect().top - a.top;
    if (key === "wall") wall.scrollTop += dy; else window.scrollBy(0, dy);
  }
}
/* Put each view's saved zoom back (on the way in), or everything to normal (on the way out). */
function restoreZoom(on, m = api.mode()) {
  api.setShelfZoom(on && (m === "rack" || m === "stack") ? zoom[m] : 1);
  document.body.style.setProperty("--ldz", String(zoom.covers));
  document.body.style.setProperty("--ldzl", String(zoom.list));
}
function pinchStart(src) {
  if (pz.on || st.menu || hosting() || api.isFocused()) return false;
  sw = null; multi = true;
  api.cancelDrag();
  pz.on = true; pz.src = src; pz.r = 1; pz.key = zkey(); pz.z0 = zoom[pz.key];
  return true;
}
function pinchMove(r) {
  if (!pz.on) return;
  pz.r = r;
  applyZoom(pz.key, pz.z0 * r);
}
function pinchEnd() {
  if (!pz.on) return;
  pz.on = false; pz.src = "";
  pinchT = performance.now();
  api.setMeta("ldZoom", { ...zoom });
}

let sw = null, multi = false, t0d = 0, pinchT = 0;
const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
addEventListener("touchstart", (e) => {
  if (!st.on || st.menu || hosting()) return;
  if (e.touches.length >= 2) {
    sw = null; multi = true;
    if (e.touches.length === 2 && (pz.src === "touch" || pinchStart("touch"))) { pz.src = "touch"; t0d = dist(e.touches) / (pz.r || 1); }
    return;
  }
  /* One finger on the glass means every earlier finger is gone, even if the browser never said so. */
  multi = false;
  if (pz.on && pz.src === "touch") pinchEnd();
  if (st.wall || api.isFocused()) { sw = null; return; }
  const t = e.touches[0];
  sw = { x: t.clientX, y: t.clientY, t: performance.now(), edge: nearEdge(t.clientX) };
}, { capture: true, passive: true });
addEventListener("touchmove", (e) => {
  if (!st.on) return;
  if (e.touches.length >= 2) {
    /* Ours, not the browser's zoom */
    e.preventDefault();
    sw = null;
    if (pz.on && pz.src === "touch" && e.touches.length === 2 && t0d) pinchMove(dist(e.touches) / t0d);
  }
}, { capture: true, passive: false });
function touchDone(e) {
  if (!st.on || hosting()) return;
  if (pz.on && pz.src === "touch" && e.touches.length < 2) pinchEnd();
  if (multi) { sw = null; if (e.touches.length === 0) multi = false; return; }
  if (e.type === "touchcancel") { sw = null; return; }
  const s = sw; sw = null;
  if (!s || st.wall || st.menu) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - s.x, dy = t.clientY - s.y, dt = performance.now() - s.t;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 700) return;
  /* The Rack only swaps view from an edge swipe; every other view takes a sideways swipe anywhere. */
  if (api.mode() === "rack" && !s.edge) return;
  stepMode(dx < 0 ? 1 : -1);
}
addEventListener("touchend", touchDone, { capture: true, passive: true });
addEventListener("touchcancel", touchDone, { capture: true, passive: true });

/* Safari's pinch events. On iPhone the touch handlers above already drive it; on a Mac trackpad these are all there is. */
document.addEventListener("gesturestart", (e) => { if (!st.on) return; e.preventDefault(); if (!pz.on) pinchStart("gesture"); }, { passive: false });
document.addEventListener("gesturechange", (e) => { if (!st.on) return; e.preventDefault(); if (pz.src === "gesture") pinchMove(e.scale); }, { passive: false });
document.addEventListener("gestureend", (e) => { if (!st.on) return; e.preventDefault(); if (pz.src === "gesture") pinchEnd(); }, { passive: false });

/* Other browsers' trackpad pinch: ctrl+wheel. It ends when the wheel goes quiet. */
addEventListener("wheel", (e) => {
  if (!st.on) return;
  /* While a pinch is going, and just after, stray scroll events don't move the records. */
  if (!e.ctrlKey) { if (pz.on || performance.now() - pinchT < 350) { e.preventDefault(); e.stopPropagation(); } return; }
  pinchT = performance.now();
  e.preventDefault(); e.stopPropagation();
  if (!pz.on && !pinchStart("wheel")) return;
  if (pz.src !== "wheel") return;
  /* A Mac trackpad sends many tiny steps, with short pauses mid-pinch: wait a beat before calling it done. */
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  pinchMove(pz.r * Math.exp(-dy * 0.012));
  clearTimeout(pz.timer);
  pz.timer = setTimeout(pinchEnd, 420);
}, { capture: true, passive: false });

addEventListener("keydown", (e) => {
  if (!st.on || hosting() || e.target.closest("input, select, textarea")) return;
  if (e.key === "Escape") {
    if (st.menu) { e.preventDefault(); closeCard(); return; }
    if (st.wall) { e.preventDefault(); closeWall(true); return; }
    if (api.isFocused()) return; /* the app puts the pulled-out record back first */
    e.preventDefault(); leave(); return;
  }
  if (st.menu) return;
  const n = "1234".indexOf(e.key);
  if (n >= 0) { e.preventDefault(); setMode(MODES[n]); return; }
  if (e.key === "[" || e.key === "]") { e.preventDefault(); stepMode(e.key === "]" ? 1 : -1); return; }
  if (e.key === "w" || e.key === "W") { e.preventDefault(); st.wall ? closeWall(true) : openWall(); }
}, true);

/* ---------- The whole wall ---------- */
function openWall() {
  if (st.wall) return;
  closeCard();
  const list = api.list();
  grid.style.setProperty("--cols", String(wallCols()));
  grid.innerHTML = list.map((r) => '<button class="ld-tile" type="button" style="' + api.sizeVars(r) + '" data-id="' + esc(r.id) + '" aria-label="' + esc(api.label(r)) + '">' + api.art(r) + "</button>").join("");
  api.hydrate(grid);
  st.wall = true;
  wall.hidden = false;
  wall.classList.remove("in"); void wall.offsetWidth; wall.classList.add("in");
  const cur = api.currentId && api.currentId();
  const on = cur && grid.querySelector('[data-id="' + CSS.escape(cur) + '"]');
  if (on) { on.classList.add("here"); on.scrollIntoView({ block: "center" }); }
  showPill("The whole wall");
}
function closeWall(back) {
  if (!st.wall) return;
  st.wall = false;
  wall.hidden = true; grid.innerHTML = "";
  if (back) showPill();
}
wall.addEventListener("click", (e) => {
  const t = e.target.closest(".ld-tile"); if (!t) return;
  closeWall();
  api.goToRecord(t.dataset.id);
  showPill();
});

/* ---------- Spindle's card: help, views, the wall, Lights up ---------- */
const ASIDES = ["Just you and the records.", "I'll keep it down.", "Good light for it.", "Take your time. I'm comfortable.", "The chair stays. I'm not getting up for less than a first spin."];
function openCard(html) {
  card.innerHTML = html;
  card.hidden = false; st.menu = true;
  card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
  const f = card.querySelector("button"); if (f) f.focus({ preventScroll: true });
}
function closeCard() {
  if (!st.menu) return;
  st.menu = false; card.hidden = true; card.innerHTML = "";
  if (st.intro >= 0) { st.intro = -1; api.setMeta("ldIntroSeen", true); }
  chair.focus({ preventScroll: true });
}
/* Same four choices as in the app, plus Lights up. The views row stays on top: it's how you get around. */
function menu() {
  const m = api.mode();
  openCard(
    '<h3>Lights down</h3><p class="aside">' + esc(pick(ASIDES)) + "</p>" +
    '<div class="ld-views" role="group" aria-label="View">' + MODES.map((x) => '<button type="button" data-mode="' + x + '" aria-pressed="' + (x === m) + '">' + NAMES[x] + "</button>").join("") + "</div>" +
    '<div class="opts">' +
    '<button class="btn go" type="button" data-sub="pick">Pick me a record<i>' + (st.wall ? "or leave the wall" : "or see them all") + "</i></button>" +
    '<button class="btn cool" type="button" data-sub="notes">Liner notes<i>facts + how-to</i></button>' +
    '<button class="btn hot" type="button" data-sub="hang">Hang with Spindle<i>light + sound</i></button>' +
    '<button class="btn" type="button" data-act="skip">Not now<i>stay in the chair</i></button>' +
    '<button class="btn go" type="button" data-act="up">Lights up<i>back to the app</i></button>' +
    "</div>");
}
/* A submenu card with the ‹ back arrow */
function sub(title, line, buttons) {
  openCard('<div class="say-head"><button class="ld-back" type="button" data-act="menu" aria-label="Back">' + BACK + '</button><h3>' + esc(title) + "</h3></div>" +
    '<p class="aside">' + esc(line) + '</p><div class="opts">' + buttons + "</div>");
}
function subMenu(which, line) {
  const m = api.mode();
  if (which === "pick") sub("Pick me a record", line || "I'll pick, or you can see the lot.",
    '<button class="btn hot" type="button" data-act="host">Curator\'s Route<i>3-record tour</i></button>' +
    (st.wall ? '<button class="btn cool" type="button" data-act="unwall">Back to the ' + NAMES[m] + "<i>off the wall</i></button>"
      : '<button class="btn cool" type="button" data-act="wall">The whole wall<i>every record</i></button>'));
  else if (which === "notes") sub("Liner notes", line || "Quietly, though.",
    '<button class="btn go" type="button" data-act="fact">Tell me something<i>about this one</i></button>' +
    '<button class="btn cool" type="button" data-act="help">How does this work?<i>3 steps</i></button>');
  else sub("Hang with Spindle", line || "From the chair. I'm not getting up.",
    '<button class="btn" type="button" data-act="light" aria-pressed="' + lighting.on + '">Room light<i>' + esc(lighting.on ? lighting.describe().toLowerCase() : "off · tap to follow the weather") + "</i></button>" +
    '<button class="btn" type="button" data-act="sound" aria-pressed="' + !!api.soundOn() + '">' + (api.soundOn() ? "Sounds off" : "Sounds on") + "<i>scratches + needle</i></button>");
}
function fact() {
  const r = api.record();
  if (!r) { subMenu("notes"); return; }
  openCard('<div class="say-head"><button class="ld-back" type="button" data-act="notes" aria-label="Back">' + BACK + '</button><h3>Tell me something</h3></div>' +
    '<p class="aside"><b>' + esc(r.title) + "</b>, " + esc(r.artist) + "</p><p>" + esc(api.fact(r)) + "</p>" +
    '<div class="opts two"><button class="btn go" type="button" data-act="fact">Another</button><button class="btn" type="button" data-act="skip">That\'ll do</button></div>');
}
const STEPS = [
  { h: "Swipe to change view", p: "Swipe in from either edge to go Rack, Stack, Covers, List. Outside the Rack, a sideways swipe anywhere works too." },
  { h: "Pinch to zoom", p: "Pinch out to get closer to the records, pinch in to see more of them at once. Works in every view, and on the whole wall (tap me for that)." },
  { h: "I'm the light switch", p: "Tap me to switch views, get a pick or the whole wall, hear something about a record, or Lights up to leave. Otherwise I'll sit here and keep quiet." }
];
function intro(i) {
  st.intro = i;
  const s = STEPS[i];
  openCard(
    '<p class="ld-step">' + (i + 1) + " of " + STEPS.length + "</p><h3>" + esc(s.h) + "</h3><p>" + esc(s.p) + "</p>" +
    '<div class="opts two">' +
    (i ? '<button class="btn" type="button" data-intro="' + (i - 1) + '">Back</button>' : '<button class="btn" type="button" data-act="skip">Skip</button>') +
    (i < STEPS.length - 1 ? '<button class="btn go" type="button" data-intro="' + (i + 1) + '">Next</button>' : '<button class="btn go" type="button" data-act="done">Got it</button>') +
    "</div>");
}
card.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.mode) { closeCard(); closeWall(); setMode(b.dataset.mode); return; }
  if (b.dataset.intro) { intro(Number(b.dataset.intro)); return; }
  if (b.dataset.sub) { subMenu(b.dataset.sub); return; }
  const a = b.dataset.act;
  if (a === "menu") menu();
  else if (a === "notes") subMenu("notes");
  else if (a === "fact") fact();
  else if (a === "sound") { api.setSound(!api.soundOn()); subMenu("hang", api.soundOn() ? "Sound's on. Quietly." : "Quiet it is."); }
  else if (a === "wall") { closeCard(); openWall(); }
  else if (a === "unwall") { closeCard(); closeWall(true); }
  else if (a === "help") intro(0);
  else if (a === "light") { lighting.toggle(); subMenu("hang"); }
  else if (a === "host") { closeCard(); closeWall(); api.host(); }
  else if (a === "up") { closeCard(); leave(); }
  else if (a === "skip" || a === "done") closeCard();
});
chair.addEventListener("click", () => { if (st.menu) closeCard(); else menu(); });
/* Tapping anywhere else puts the card away */
document.addEventListener("pointerdown", (e) => {
  if (st.menu && !e.target.closest("#ld-menu, #ld-chair")) closeCard();
}, true);

/* ---------- His rare moments ---------- */
let tagTimer = 0;
function say(text, ms = 2400) {
  tag.textContent = text;
  tag.hidden = false;
  tag.classList.remove("out"); void tag.offsetWidth;
  clearTimeout(tagTimer);
  tagTimer = setTimeout(() => { tag.classList.add("out"); tagTimer = setTimeout(() => { tag.hidden = true; }, 400); }, ms);
}
function move(cls, ms) {
  chair.classList.remove("first-spin", "flip-side"); void chair.offsetWidth;
  chair.classList.add(cls);
  setTimeout(() => chair.classList.remove(cls), reduced ? 0 : ms);
}
const FIRST = ["First spin. Mind the dust.", "First time on the platter. Big day.", "Breaking it in. Good.", "First spin. I'll remember where I was."];
const FLIP = ["Flip side.", "The other side. Always worth it.", "Side B. Where they hide the good one.", "Turned over. Proper."];
function react(kind) {
  if (!st.on) return;
  if (kind === "firstSpin") { move("first-spin", 1700); say(pick(FIRST), 2800); return; }
  if (kind === "flipSide") {
    /* Only now and then, so it stays a moment */
    const now = Date.now();
    if (now - st.lastFlip < 25000) return;
    st.lastFlip = now;
    move("flip-side", 1000); say(pick(FLIP));
    return;
  }
  if (kind === "back") { say(pick(["Back in the chair. Good walk.", "Feet up. That was a decent route.", "Chair's still warm. Good."]), 2200); return; }
  if (kind === "played") say(pick(["On it goes.", "Needle's down.", "Good pick."]), 1800);
}

/* ---------- Hooking up ---------- */
export function initLightsDown(a) { api = a; }
export const lightsDown = { enter, leave, react, get on() { return st.on; } };
