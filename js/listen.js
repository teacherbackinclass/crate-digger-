/* Listening mode: what happens after "Put it on".
   The screen becomes a turntable. The sleeve slides away, the record drops onto the platter and starts
   turning at its real speed (33⅓, or 45 for a 7"), the tonearm swings over and lowers into the lead-in
   groove, and the track list for the side follows along. The arm creeps inward as the side plays, the way
   it does on your deck, worked out from the track lengths. When a side ends, the run-out groove ticks
   and Spindle reminds you to flip it. Tap a track to drop the needle there.

   It doesn't play music: your turntable does that. It keeps time with it, keeps the screen awake,
   and gives the moment some ceremony.

   "Leave it playing" puts the turntable away while the side keeps time: the sleeve stands on the shelf
   as the now-playing sleeve (nowplaying.js) until you tap it to come back or lift the needle. Everything about the app goes through `api`, handed over by app.js. */
import { feel } from "./feel.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, reduced ? Math.min(ms, 60) : ms));
const css = (s) => String(s).replace(/["\\\n]/g, (c) => "\\" + c);

let api = null;
/* r: the record; sides: [{ name, tracks: [{pos,title,dur,secs,at}], len }]; side: index;
   t0: Date.now() at the start of the side (shifted when you drop the needle somewhere);
   phase: "drop" | "cue" | "play" | "runout" | "flip" | "done" */
const st = { open: false, r: null, sides: [], side: 0, t0: 0, phase: "", timer: 0, rev: 1.8, lastTrack: -1, lastRev: 0, said: {}, lock: null, opener: null, away: false };

/* ---------- The pieces, added once ---------- */
document.body.insertAdjacentHTML("beforeend",
  '<div class="ls" id="listen" role="dialog" aria-modal="true" aria-label="Listening" hidden>' +
  '<div class="ls-glow" aria-hidden="true"></div>' +
  '<div class="ls-in">' +
  '<header class="ls-top"><div class="ls-now"><span class="ls-k" id="ls-k">Now spinning</span><b id="ls-title"></b><span id="ls-artist"></span></div>' +
  '<button class="ls-x" id="ls-x" type="button" aria-label="Lift the needle and go back">✕</button></header>' +
  '<div class="ls-deck" id="ls-deck" aria-hidden="true">' +
  '<div class="ls-plinth"></div>' +
  '<div class="ls-platter"><div class="ls-mat"></div></div>' +
  '<div class="ls-sleeve" id="ls-sleeve"></div>' +
  '<div class="ls-rec" id="ls-rec"><div class="ls-spin" id="ls-spin"><div class="ls-vinyl"></div><div class="ls-label" id="ls-label"><span class="ls-side-mark" id="ls-mark">A</span></div></div><div class="ls-sheen"></div></div>' +
  '<div class="ls-pin"></div>' +
  '<div class="ls-speed" id="ls-speed"><span data-rpm="33">33</span><span data-rpm="45">45</span></div>' +
  '<div class="ls-lamp" id="ls-lamp"></div>' +
  '<div class="ls-base"></div>' +
  '<div class="ls-arm" id="ls-arm"><div class="ls-weight"></div><div class="ls-tube"></div><div class="ls-head"></div></div>' +
  "</div>" +
  '<div class="ls-panel">' +
  '<div class="ls-sidebar"><div class="ls-sides" id="ls-sides" role="group" aria-label="Sides"></div><span class="ls-time" id="ls-time"></span></div>' +
  '<div class="ls-bar" aria-hidden="true"><i id="ls-fill"></i></div>' +
  '<div class="ls-acts"><button class="btn go" type="button" id="ls-flip">Flip to side B</button><button class="btn cool" type="button" id="ls-away">Leave it playing</button><button class="btn" type="button" id="ls-done">Lift the needle</button></div>' +
  '<ol class="ls-tracks" id="ls-tracks"></ol>' +
  (window.__LISTEN_PREVIEW ? '<button class="ls-skip" type="button" id="ls-skip">Preview only: skip to the end of this side</button>' : "") +
  "</div></div>" +
  '<button class="ls-buddy" id="ls-buddy" type="button" aria-label="Spindle"></button>' +
  '<div class="ls-say" id="ls-say" role="status" hidden></div>' +
  "</div>");
const $ = (id) => document.getElementById(id);
const root = $("listen"), deck = $("ls-deck"), rec = $("ls-rec"), spin = $("ls-spin"), arm = $("ls-arm"), sleeve = $("ls-sleeve");
const tracksEl = $("ls-tracks"), sidesEl = $("ls-sides"), timeEl = $("ls-time"), fill = $("ls-fill"), flipBtn = $("ls-flip"), sayEl = $("ls-say"), buddyEl = $("ls-buddy");

/* ---------- Sides and timing ---------- */
const secsOf = (d) => { const p = String(d || "").split(":").map(Number); return p.length === 2 && !p.some(isNaN) ? p[0] * 60 + p[1] : p.length === 3 && !p.some(isNaN) ? p[0] * 3600 + p[1] * 60 + p[2] : 0; };
const fmt = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
function buildSides(r) {
  const tl = (r.tracklist || []).filter((t) => t && (t.title || t.pos));
  const sides = [];
  for (const t of tl) {
    const m = /^([A-Z])\d*/i.exec(t.pos || "");
    const name = m ? m[1].toUpperCase() : "";
    if (!sides.length || sides[sides.length - 1].name !== name) sides.push({ name, tracks: [] });
    sides[sides.length - 1].tracks.push({ ...t });
  }
  /* No side letters (a CD-style 1, 2, 3 list): split it down the middle, like the pressing would. */
  if (sides.length === 1 && !sides[0].name && sides[0].tracks.length > 1) {
    const all = sides[0].tracks, half = Math.ceil(all.length / 2);
    sides.splice(0, 1, { name: "A", tracks: all.slice(0, half) }, { name: "B", tracks: all.slice(half) });
  }
  /* No track list yet: two plain sides of about twenty minutes, so the arm and the reminder still work. */
  if (!sides.length) sides.push({ name: "A", tracks: [], len: 20 * 60 }, { name: "B", tracks: [], len: 20 * 60 });
  sides.forEach((sd, i) => {
    if (!sd.name) sd.name = String.fromCharCode(65 + i);
    let at = 0;
    for (const t of sd.tracks) { t.secs = secsOf(t.dur) || 210; t.at = at; at += t.secs; }
    if (sd.tracks.length) sd.len = at;
  });
  return sides;
}
const elapsed = () => (Date.now() - st.t0) / 1000;
const cur = () => st.sides[st.side];

/* ---------- The tonearm ----------
   Deck units: the plinth is 100 wide. The platter's centre is at (40, 40) and the arm pivots at (86, 13),
   with the needle 49 units out. The arm is drawn hanging straight down and turned clockwise to swing the
   needle in over the record, so for any groove radius we find the turn that puts the needle there. */
const C = { x: 40, y: 40 }, PIV = { x: 86, y: 13 }, ARM = 49;
function angleFor(radius) {
  const d = (a) => { const r = a * Math.PI / 180; return Math.hypot(PIV.x - ARM * Math.sin(r) - C.x, PIV.y + ARM * Math.cos(r) - C.y); };
  let lo = 0, hi = 80;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (d(mid) > radius) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
const REC_R = 31; /* a 12" record's radius in deck units */
function grooveAngle(frac) {
  const k = st.k || 1, outer = REC_R * k * 0.95, inner = REC_R * k * 0.4;
  return angleFor(outer - (outer - inner) * Math.max(0, Math.min(1, frac)));
}
function setArm(angle, lifted, ms) {
  arm.style.transitionDuration = (reduced ? 0 : ms == null ? 0.35 : ms / 1000) + "s";
  arm.style.setProperty("--a", angle.toFixed(2) + "deg");
  arm.classList.toggle("up", !!lifted);
}

/* ---------- Drawing ---------- */
function renderSides() {
  sidesEl.innerHTML = st.sides.map((sd, i) => '<button type="button" data-side="' + i + '" aria-pressed="' + (i === st.side) + '">Side ' + esc(sd.name) + "</button>").join("");
  const sd = cur();
  tracksEl.innerHTML = sd.tracks.length
    ? sd.tracks.map((t, i) => '<li><button type="button" class="ls-trk" data-trk="' + i + '"><span class="p">' + esc(t.pos) + '</span><span class="tt">' + esc(t.title) + '</span><span class="d">' + esc(t.dur || "") + "</span></button></li>").join("")
    : '<li class="ls-none">No track list for this one yet. The arm keeps time for about twenty minutes a side.</li>';
  flipBtn.textContent = flipLabel();
  $("ls-mark").textContent = sd.name;
  st.lastTrack = -1;
}
function flipLabel() {
  const next = st.sides[st.side + 1];
  if (next) return "Flip to side " + next.name;
  return st.sides.length === 2 ? "Flip to side " + st.sides[0].name : st.sides.length > 2 ? "Back to side " + st.sides[0].name : "Play it again";
}
function update() {
  if (!st.open) return;
  const sd = cur(), t = elapsed();
  if (st.phase === "play" || st.phase === "runout") {
    const frac = t / sd.len;
    timeEl.textContent = fmt(Math.min(t, sd.len)) + " / " + fmt(sd.len);
    fill.style.width = Math.min(100, frac * 100).toFixed(2) + "%";
    if (st.phase === "play") {
      setArm(grooveAngle(frac), false, 400);
      /* The lead-in crackle settles once the music would have started */
      if (st.settleAt && Date.now() > st.settleAt) { st.settleAt = 0; feel.settle(); }
      let i = sd.tracks.findIndex((x) => t >= x.at && t < x.at + x.secs);
      if (i !== st.lastTrack) {
        tracksEl.querySelectorAll(".ls-trk").forEach((b, k) => { b.classList.toggle("on", k === i); b.classList.toggle("done", i >= 0 && k < i); });
        if (i >= 0) {
          /* Keep the playing track in view inside the list, without moving the page */
          const b = tracksEl.querySelector('[data-trk="' + i + '"]');
          if (b) { const top = b.offsetTop, h = tracksEl.clientHeight; if (top < tracksEl.scrollTop || top + b.offsetHeight > tracksEl.scrollTop + h) tracksEl.scrollTo({ top: Math.max(0, top - h / 3), behavior: reduced ? "auto" : "smooth" }); }
        }
        if (i >= 0 && i === sd.tracks.length - 1 && st.lastTrack >= 0 && !st.said["last" + st.side]) { st.said["last" + st.side] = 1; say(pick(LAST)); }
        st.lastTrack = i;
      }
      if (frac >= 1) runout();
    } else {
      /* Run-out: the needle rides the locked groove and ticks once a turn */
      /* ...for a few seconds, then it fades and leaves you to it */
      const now = Date.now();
      if (st.runoutAt && now - st.runoutAt > 6000) { st.runoutAt = 0; feel.settle(); }
      else if (st.runoutAt && now - st.lastRev >= st.rev * 1000) { st.lastRev = now; feel.runoutTick(); }
    }
  }
}
function runout() {
  st.phase = "runout";
  st.runoutAt = Date.now();
  setArm(grooveAngle(1.04), false, 900);
  feel.runout();
  tracksEl.querySelectorAll(".ls-trk").forEach((b) => { b.classList.remove("on"); b.classList.add("done"); });
  const last = st.side >= st.sides.length - 1;
  root.classList.add("ended");
  if (last) {
    $("ls-done").textContent = "Back in the sleeve";
    say(pick(END), 6000);
  } else {
    say(pick(FLIP_NOW).replace("{B}", st.sides[st.side + 1].name), 7000);
  }
  api.announce(last ? "That's the end of the record." : "End of side " + cur().name + ". Time to flip it.");
  changed();
}
const changed = () => { api && api.onChange && api.onChange(); };

/* ---------- Spindle's lines ---------- */
const DOWN = ["Needle's down. Let it breathe a second.", "Dust off, needle down. Good.", "There's the crackle. Now we wait.", "Lead-in groove. Best three seconds in music."];
const FIRSTS = ["First spin. Mind the dust.", "First time on the platter. Big day.", "Breaking it in. I'll remember where I was."];
const LAST = ["Last one on this side. Stay close.", "Final track this side. Don't wander off.", "Closing number. Flip's coming."];
const FLIP_NOW = ["Side's done. That ticking is the run-out groove asking nicely. Flip it to {B}.", "End of the side. Up you get. Side {B}'s waiting.", "Run-out groove. Your cue, not mine. Side {B}."];
const FLIPPED = ["Flip side. Where they hide the good one.", "Side {S}. The deep cuts live here.", "Turned over. Proper.", "Side {S}. Fresh groove, same dust."];
const END = ["That's the lot. Back in the sleeve before it collects opinions.", "End of the record. Sit with it a second.", "All done. Spine out, back on the shelf."];
const DROPPED = ["Skipping ahead. Bold.", "Needle moved. Nobody saw.", "Straight to the good one."];

let sayTimer = 0;
function say(text, ms = 3200) {
  sayEl.textContent = text;
  sayEl.hidden = false;
  sayEl.classList.remove("out"); void sayEl.offsetWidth;
  buddyEl.classList.remove("nod"); void buddyEl.offsetWidth; buddyEl.classList.add("nod");
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { sayEl.classList.add("out"); sayTimer = setTimeout(() => { sayEl.hidden = true; }, 350); }, ms);
}
/* Spindle in the corner. In Lights Down his armchair is already there, so he talks from it; otherwise
   a small copy of his sticker sits in the same spot. */
function dressBuddy() {
  const ld = api.lightsOn();
  root.classList.toggle("ld", ld);
  if (ld) { buddyEl.innerHTML = ""; return; }
  if (!buddyEl.firstChild) {
    const src = document.querySelector("#sticker svg");
    if (src) buddyEl.innerHTML = src.outerHTML.replace(/\sid="[^"]*"/g, "");
  }
}

/* ---------- Opening, the drop and the needle ---------- */
async function open(r) {
  if (!r) return;
  if (st.open) close(true);
  st.open = true; st.away = false; st.r = r; st.side = 0; st.said = {}; st.phase = "drop";
  st.opener = document.activeElement;
  st.sides = buildSides(r);
  const size = api.sizeOf(r);
  st.k = size.k || 1;
  const rpm = size.kind === "seven" || /45 ?rpm/i.test(r.format || "") ? 45 : 33;
  st.rev = rpm === 45 ? 60 / 45 : 60 / (100 / 3);
  root.style.setProperty("--rev", st.rev.toFixed(3) + "s");
  root.style.setProperty("--k", st.k);
  root.style.setProperty("--vc", r.vinylColor || "#120818");
  root.style.setProperty("--hue", api.hue(r));
  $("ls-speed").dataset.rpm = String(rpm);
  $("ls-title").textContent = r.title || "Untitled";
  $("ls-artist").textContent = api.artist(r);
  $("ls-k").textContent = "Now spinning";
  $("ls-done").textContent = "Lift the needle";
  $("ls-away").hidden = !!(api.canLeave && !api.canLeave());
  root.classList.remove("ended", "flipping", "spinning", "landed");
  const front = await api.coverUrl(r);
  st.front = front; st.back = (await api.backUrl(r)) || "";
  const bg = front ? 'url("' + css(front) + '")' : "none";
  $("ls-label").style.backgroundImage = bg;
  sleeve.style.backgroundImage = bg;
  renderSides();
  timeEl.textContent = "0:00 / " + fmt(cur().len);
  fill.style.width = "0%";
  setArm(0, true, 0);
  dressBuddy();
  root.hidden = false;
  document.documentElement.classList.add("ls-open");
  void root.offsetWidth;
  root.classList.add("in");
  wake(true);
  $("ls-x").focus({ preventScroll: true });
  api.announce("Listening. " + api.artist(r) + ", " + (r.title || "") + ". Side " + cur().name + ".");
  changed();
  /* The sleeve slides off to the side, the record drops onto the platter */
  feel.sleeve();
  await sleep(420);
  if (!st.open || st.r !== r) return;
  root.classList.add("landed");
  await sleep(380);
  if (!st.open || st.r !== r) return;
  feel.land();
  root.classList.add("spinning");
  await sleep(450);
  if (!st.open || st.r !== r) return;
  const note = api.playNote ? api.playNote(r) : "";
  await dropNeedle(0, note || (r.plays === 1 ? pick(FIRSTS) : pick(DOWN)));
}
/* Swing over to a point in the side (seconds from its start) and lower the needle. */
async function dropNeedle(at, line) {
  const r = st.r, sd = cur();
  st.phase = "cue";
  root.classList.remove("ended");
  setArm(grooveAngle(at / sd.len), true, 750);
  await sleep(800);
  if (!st.open || st.r !== r) return;
  setArm(grooveAngle(at / sd.len), false, 260);
  await sleep(240);
  if (!st.open || st.r !== r) return;
  feel.needleDown();
  st.settleAt = Date.now() + 4000;
  st.t0 = Date.now() - at * 1000;
  st.lastTrack = -1;
  st.phase = "play";
  if (line) say(line, line.length > 48 ? 5600 : 3200);
  changed();
  clearInterval(st.timer);
  st.timer = setInterval(update, 250);
  update();
}
function liftArm(home) {
  feel.needleUp();
  setArm(home ? 0 : parseFloat(arm.style.getPropertyValue("--a")) || 0, true, home ? 700 : 200);
}
/* Turning the record over: needle up and home, the disc lifts, turns over in the air and drops back. */
async function flip(to) {
  if (st.phase === "flip" || st.phase === "drop") return;
  const r = st.r;
  const target = to != null ? to : (st.side + 1) % st.sides.length;
  st.phase = "flip";
  clearInterval(st.timer);
  root.classList.remove("ended");
  $("ls-done").textContent = "Lift the needle";
  liftArm(true);
  await sleep(650);
  if (!st.open || st.r !== r) return;
  root.classList.remove("spinning");
  root.classList.add("flipping");
  await sleep(380);
  st.side = target;
  /* Side B shows the back of the sleeve on its label when we have it */
  const img = st.side % 2 && st.back ? st.back : st.front;
  $("ls-label").style.backgroundImage = img ? 'url("' + css(img) + '")' : "none";
  renderSides();
  timeEl.textContent = "0:00 / " + fmt(cur().len);
  fill.style.width = "0%";
  await sleep(380);
  if (!st.open || st.r !== r) return;
  root.classList.remove("flipping");
  feel.land();
  root.classList.add("spinning");
  api.flipSide();
  await sleep(500);
  if (!st.open || st.r !== r) return;
  await dropNeedle(0, pick(FLIPPED).replace("{S}", cur().name));
}
function close(quick) {
  if (!st.open) return;
  const wasAway = st.away;
  st.open = false; st.away = false; st.phase = "";
  clearInterval(st.timer); clearTimeout(sayTimer);
  feel.needleUp();
  wake(false);
  const done = () => {
    root.hidden = true; sayEl.hidden = true;
    root.classList.remove("in", "out", "ended", "flipping", "spinning", "landed");
    document.documentElement.classList.remove("ls-open");
  };
  if (quick || reduced || wasAway) done();
  else { root.classList.add("out"); setTimeout(done, 320); }
  if (!wasAway && st.opener && st.opener.focus && document.contains(st.opener)) st.opener.focus({ preventScroll: true });
  api.onClose && api.onClose(st.r);
  changed();
}

/* Leave it playing: the turntable steps aside and the side keeps time, the sleeve on the shelf. */
function leave() {
  if (!st.open || st.away) return;
  st.away = true;
  clearTimeout(sayTimer);
  const done = () => {
    if (!st.away) return;
    root.hidden = true; sayEl.hidden = true;
    root.classList.remove("out");
    document.documentElement.classList.remove("ls-open");
  };
  if (reduced) done();
  else { root.classList.add("out"); setTimeout(done, 320); }
  if (st.opener && st.opener.focus && document.contains(st.opener)) st.opener.focus({ preventScroll: true });
  api.announce("Still spinning. The sleeve's on the shelf; tap it to come back.");
  changed();
}
/* Back to the turntable from the now-playing sleeve. */
function resume() {
  if (!st.open || !st.away) return;
  st.away = false;
  st.opener = document.activeElement;
  dressBuddy();
  root.classList.remove("out");
  root.hidden = false;
  document.documentElement.classList.add("ls-open");
  void root.offsetWidth;
  root.classList.add("in");
  update();
  $("ls-x").focus({ preventScroll: true });
  if (st.phase === "runout") say(st.side < st.sides.length - 1 ? "Welcome back. Side " + st.sides[st.side + 1].name + "'s waiting." : "Welcome back. That was the lot.", 4000);
  changed();
}
/* What the now-playing sleeve needs to know. */
function status() {
  if (!st.open) return null;
  const sd = cur(), t = elapsed();
  const playing = st.phase === "play";
  const trk = playing ? sd.tracks.find((x) => t >= x.at && t < x.at + x.secs) : null;
  return {
    r: st.r, away: st.away, phase: st.phase, side: sd.name, front: st.front,
    next: st.sides[st.side + 1] ? st.sides[st.side + 1].name : "", last: st.side >= st.sides.length - 1,
    track: trk ? trk.title : "", frac: playing || st.phase === "runout" ? Math.min(1, t / sd.len) : 0,
    left: playing ? Math.max(0, sd.len - t) : 0, rev: st.rev
  };
}

/* Keep the screen on while a record plays (where the browser allows it). */
async function wake(on) {
  try {
    if (on && "wakeLock" in navigator && !st.lock) { st.lock = await navigator.wakeLock.request("screen"); st.lock.addEventListener("release", () => { st.lock = null; }); }
    else if (!on && st.lock) { const l = st.lock; st.lock = null; await l.release(); }
  } catch (e) { st.lock = null; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && st.open) { wake(true); update(); } });

/* ---------- Taps ---------- */
$("ls-x").addEventListener("click", () => close());
$("ls-done").addEventListener("click", () => close());
$("ls-away").addEventListener("click", () => leave());
flipBtn.addEventListener("click", () => { const next = st.side + 1 < st.sides.length ? st.side + 1 : 0; flip(next); });
sidesEl.addEventListener("click", (e) => { const b = e.target.closest("[data-side]"); if (b && Number(b.dataset.side) !== st.side) flip(Number(b.dataset.side)); });
tracksEl.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-trk]"); if (!b || st.phase === "flip" || st.phase === "drop" || st.phase === "cue") return;
  const t = cur().tracks[Number(b.dataset.trk)]; if (!t) return;
  clearInterval(st.timer);
  liftArm(false);
  await sleep(220);
  dropNeedle(t.at, Math.random() < 0.5 ? pick(DROPPED) : "");
});
buddyEl.addEventListener("click", () => {
  const sd = cur(), left = sd.len - elapsed();
  if (st.phase === "runout") say(st.side < st.sides.length - 1 ? "Flip it. I'm not getting up." : "That's the record. Shelf it or spin it again.");
  else if (st.phase === "play") say(left > 90 ? "About " + Math.round(left / 60) + " minutes left on side " + sd.name + ". I'll tell you when." : "Nearly the end of side " + sd.name + ". Stay close.");
});
const skip = $("ls-skip");
if (skip) skip.addEventListener("click", () => { if (st.phase === "play") { const sd = cur(); st.t0 = Date.now() - (sd.len - 6) * 1000; update(); } });
root.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); close(); }
  else if (e.key === "f" || e.key === "F") { e.preventDefault(); flipBtn.click(); }
});

/* ---------- Hooking up ---------- */
export function initListen(a) { api = a; }
export const listen = { open, close, leave, resume, status, get isOpen() { return st.open; }, get away() { return st.away; }, get playingId() { return st.open && st.r ? st.r.id : null; } };
