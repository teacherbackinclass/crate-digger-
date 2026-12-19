/* Spindle as a buddy. Idle, he's a flat sticker in the header (or the bottom corner once that scrolls away).
   Tap him and he peels off, asks what you want, and in the Collection picks you a record his own way in each
   view: runs the rack, spins the stack, drops a Plinko disc down the covers, or thinks it over in the list.
   Say yes and he dances in the record's genre; say no and he goes again. The ✕ sends him back at any point.
   Everything he does goes through `api`, which app.js hands over in initBuddy(). */

let api = null;
const $ = (id) => document.getElementById(id);
/* Tapping the ✕ sets this. Every wait checks it, so whatever Spindle is in the middle of stops cleanly. */
let shooed = false;
class Shoo extends Error {}
const check = () => { if (shooed) throw new Shoo(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)).then(check);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* =================== Sound (synthesized, no files) =================== */
const sound = { on: false, ctx: null, out: null, noise: null, beat: null };
function audio() {
  if (!sound.on) return null;
  try {
    if (!sound.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      sound.ctx = new AC();
      sound.out = sound.ctx.createGain(); sound.out.gain.value = 0.55; sound.out.connect(sound.ctx.destination);
      const len = sound.ctx.sampleRate * 2, buf = sound.ctx.createBuffer(1, len, sound.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      sound.noise = buf;
    }
    if (sound.ctx.state !== "running") { const pr = sound.ctx.resume(); if (pr && pr.catch) pr.catch(() => {}); }
    return sound.ctx;
  } catch (e) { return null; }
}
/* iPhone fixes.
   1. Safari only lets sound start inside a tap, so the first tap anywhere wakes the audio up.
   2. Web Audio on iPhone obeys the ring/silent switch. Asking for "playback" (iOS 17+), and on older
      iOS quietly looping a silent <audio> clip, makes it play like music does, switch or not. */
let unlocked = false, silentEl = null;
function silentWav() {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, str) => [...str].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  b.fill(128, 44);
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...b));
}
function unlockAudio() {
  if (!sound.on) return;
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* older Safari */ }
  if (!navigator.audioSession) {
    try {
      if (!silentEl) { silentEl = new Audio(silentWav()); silentEl.loop = true; silentEl.setAttribute("playsinline", ""); silentEl.volume = 0.01; }
      const pr = silentEl.play(); if (pr && pr.catch) pr.catch(() => {});
    } catch (e) { /* ignore */ }
  }
  const c = audio(); if (!c) return;
  if (c.state !== "running") { const pr = c.resume(); if (pr && pr.catch) pr.catch(() => {}); }
  if (!unlocked) {
    /* A one-sample silent sound, played inside the tap, is what actually opens the gate on iOS. */
    const src = c.createBufferSource(); src.buffer = c.createBuffer(1, 1, 22050); src.connect(c.destination); src.start(0);
    unlocked = true;
  }
}
["touchend", "pointerup", "click", "keydown"].forEach((ev) => addEventListener(ev, unlockAudio, { capture: true, passive: true }));
/* Coming back to the tab after a call or the lock screen leaves the audio "interrupted". */
document.addEventListener("visibilitychange", () => { if (!document.hidden && sound.ctx && sound.ctx.state !== "running") sound.ctx.resume().catch(() => {}); });

function env(g, t, peak, a, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(type, f0, f1, dur, peak = 0.25, when = 0) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.01, dur); o.connect(g).connect(sound.out); o.start(t); o.stop(t + dur + 0.05);
}
function hiss(dur, filt, f0, f1, peak = 0.3, when = 0, q = 1) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + when, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = sound.noise; f.type = filt; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.008, dur); s.connect(f).connect(g).connect(sound.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
const sfx = {
  bloop() { tone("sine", 420, 900, 0.14, 0.3); },
  bloopDown() { tone("sine", 700, 260, 0.18, 0.28); },
  pop() { tone("triangle", 300, 1200, 0.08, 0.25); },
  peel() { hiss(0.32, "highpass", 1200, 6000, 0.22); tone("square", 90, 60, 0.05, 0.05, 0.3); },
  thwap() { tone("sine", 190, 50, 0.18, 0.5); hiss(0.05, "bandpass", 900, 600, 0.35); },
  /* A record scratch: a burst of filtered noise pushed forward, then dragged back. */
  scratch() {
    const c = audio(); if (!c) return;
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = sound.noise; f.type = "bandpass"; f.Q.value = 7;
    f.frequency.setValueAtTime(380, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.11);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.2); f.frequency.exponentialRampToValueAtTime(1900, t + 0.3); f.frequency.exponentialRampToValueAtTime(260, t + 0.42);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.02); g.gain.exponentialRampToValueAtTime(0.15, t + 0.19);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.24); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
    s.connect(f).connect(g).connect(sound.out); s.start(t, Math.random()); s.stop(t + 0.5);
  },
  step(k) { tone("sine", k % 2 ? 900 : 760, k % 2 ? 700 : 600, 0.03, 0.05); }
};

/* Short beats so the dances have something to move to. */
const BEATS = {
  rock: { bpm: 150, steps: 8, play(n, t, sp) {
    hat(t); if (n % 4 === 0 || n === 3) kick(t); if (n === 2 || n === 6) snare(t);
    if (n % 4 === 0) chug(t, n === 4 ? 98 : 82, sp * 3.6);
  } },
  latin: { bpm: 190, steps: 16, play(n, t) {
    if ([0, 3, 6, 10, 12].includes(n)) clave(t);
    if (n % 4 === 3) conga(t, 330); if (n % 8 === 7) conga(t + 0.0, 220);
    if (n % 2 === 0) shaker(t);
    if (n % 8 === 4) bass(t, n < 8 ? 98 : 131);
  } },
  jazz: { bpm: 150, steps: 12, swing: true, play(n, t) {
    /* triplet grid: ride on 1, 2, swung-and of 2, 3, 4, swung-and of 4 */
    if ([0, 3, 5, 6, 9, 11].includes(n)) ride(t);
    if (n === 3 || n === 9) hatPedal(t);
    if (n % 3 === 0) bass(t, [110, 123, 131, 147][n / 3]);
  } },
  shoegaze: { bpm: 84, steps: 8, play(n, t, sp) {
    if (n === 0) { wash(t, [147, 220, 294, 370], sp * 8.5); }
    if (n === 4) { wash(t, [131, 196, 262, 330], sp * 4.5); }
    if (n === 0 || n === 5) kick(t); if (n === 2 || n === 6) snare(t);
    noiseHit(t, "highpass", 6500, sp * 1.8, 0.07);
  } },
  electro: { bpm: 120, steps: 8, play(n, t) {
    if (n % 2 === 0) kick(t); if (n % 2 === 1) hat(t); if (n === 2 || n === 6) clap(t);
    oscHit(t, "square", [220, 330, 262, 392, 220, 440, 262, 330][n], 0.09, 0.06);
  } },
  boombap: { bpm: 90, steps: 8, play(n, t) {
    if (n === 0 || n === 3 || n === 5) kick(t); if (n === 2 || n === 6) snare(t); hat(t);
    if (n === 0 || n === 5) bass(t, n ? 62 : 55);
  } },
  folk: { bpm: 126, steps: 8, play(n, t) {
    if (n % 2 === 0) kick(t); if (n === 2 || n === 6) clap(t);
    if (n % 2 === 0) oscHit(t, "triangle", [196, 247, 294, 247][n / 2], 0.25, 0.18);
  } },
  groove: { bpm: 108, steps: 8, play(n, t) {
    if (n % 2 === 0) kick(t); if (n % 2 === 1) hat(t, true); if (n === 2 || n === 6) snare(t);
    if (n === 0 || n === 3 || n === 5) bass(t, n === 3 ? 82 : 73);
  } }
};
function at(t, fn) { fn(t); }
function kick(t) { const c = sound.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); env(g, t, 0.8, 0.003, 0.18); o.connect(g).connect(sound.out); o.start(t); o.stop(t + 0.25); }
function noiseHit(t, type, freq, dur, peak, q = 1) { const c = sound.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = sound.noise; f.type = type; f.frequency.value = freq; f.Q.value = q; env(g, t, peak, 0.002, dur); s.connect(f).connect(g).connect(sound.out); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
function clap(t) { noiseHit(t, "bandpass", 1300, 0.09, 0.4, 1.2); noiseHit(t + 0.012, "bandpass", 1300, 0.08, 0.3, 1.2); }
/* A fuzzy, detuned guitar wash for the shoegaze dance. */
function wash(t, freqs, dur) {
  const c = sound.ctx, lp = c.createBiquadFilter(), g = c.createGain();
  lp.type = "lowpass"; lp.frequency.setValueAtTime(700, t); lp.frequency.linearRampToValueAtTime(1800, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lp.connect(g).connect(sound.out);
  for (const f of freqs) for (const d of [-7, 7]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
}
function snare(t) { noiseHit(t, "bandpass", 1800, 0.14, 0.45, 0.8); }
function hat(t, open) { noiseHit(t, "highpass", 7000, open ? 0.12 : 0.04, 0.16); }
function hatPedal(t) { noiseHit(t, "highpass", 6000, 0.05, 0.12); }
function ride(t) { noiseHit(t, "bandpass", 5200, 0.35, 0.12, 2); oscHit(t, "triangle", 3100, 0.3, 0.025); }
function shaker(t) { noiseHit(t, "highpass", 5000, 0.05, 0.08); }
function clave(t) { oscHit(t, "sine", 2400, 0.06, 0.35); }
function conga(t, f) { const c = sound.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f * 1.4, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.04); env(g, t, 0.4, 0.003, 0.22); o.connect(g).connect(sound.out); o.start(t); o.stop(t + 0.3); }
function bass(t, f) { oscHit(t, "triangle", f, 0.32, 0.4); }
function oscHit(t, type, f, dur, peak) { const c = sound.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; env(g, t, peak, 0.004, dur); o.connect(g).connect(sound.out); o.start(t); o.stop(t + dur + 0.05); }
function chug(t, f, dur) {
  const c = sound.ctx, o = c.createOscillator(), o2 = c.createOscillator(), sh = c.createWaveShaper(), lp = c.createBiquadFilter(), g = c.createGain();
  const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 6); }
  sh.curve = curve; o.type = o2.type = "sawtooth"; o.frequency.value = f; o2.frequency.value = f * 1.5; lp.frequency.value = 1400;
  env(g, t, 0.12, 0.005, dur); o.connect(sh); o2.connect(sh); sh.connect(lp).connect(g).connect(sound.out);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
function startBeat(style) {
  stopBeat();
  const c = audio(); if (!c) return;
  const b = BEATS[style];
  const sp = 60 / b.bpm / (b.swing ? 3 : 2);
  let n = 0, next = c.currentTime + 0.05;
  const timer = setInterval(() => {
    while (next < c.currentTime + 0.15) { b.play(n, next, sp); next += sp; n = (n + 1) % b.steps; }
  }, 40);
  sound.beat = timer;
}
function stopBeat() { if (sound.beat) { clearInterval(sound.beat); sound.beat = null; } }


/* =================== What he says =================== */
const hourNow = () => new Date().getHours();
function greeting() {
  const hour = hourNow();
  /* With a town set, he opens with the weather: "Raining, 54° this evening." */
  const m = api && api.momentLine ? api.momentLine() : "";
  if (m) return m;
  if (hour >= 23 || hour < 5) return "Late one. Keep it low for the neighbours.";
  if (hour < 11) return "Early. The good records are still waking up.";
  if (hour < 17) return "Afternoon. Good light for reading liner notes.";
  return "Evening. This is when the crate earns its keep.";
}
const LINES = {
  "Rock": ["Loud one. The neighbours are about to form an opinion.", "Turn it up until the sleeve rattles. That's the correct volume."],
  "Latin": ["Hard to sit still for this one. I wouldn't try.", "The horns come in halfway through side A. Worth the wait."],
  "Jazz": ["The drummer's doing four things at once on side two. Listen for it.", "Let this one play all the way through. No skipping."],
  "Electronic": ["Lots of knobs were turned to make this. You can tell.", "Somebody spent a whole winter on these arpeggios."],
  "Funk / Soul": ["Worn in the good way. You can hear it in the run-out.", "Sounds better with the lights a bit lower."],
  "Folk": ["Quiet one. Let the crackle do some of the talking.", "Give it a dust first. It's earned the effort."],
  "Hip Hop": ["Half of this is samples from records you probably own. Fun homework.", "The bass on this wants a proper pair of speakers."]
};
Object.assign(LINES, {
  "Pop": ["Three minutes, a big chorus, no apologies. Fair enough.", "The single everyone knows is track four. Listen to track five."],
  "Reggae": ["Turn the bass up and the hurry down.", "Heavy on the off-beat. Your foot will work it out."],
  "Blues": ["Twelve bars and a bad week. Classic combination.", "This one sounds better a little scratchy. Lucky you."],
  "Classical": ["Long one. Side A is a commitment. Worth it.", "Somebody's going to clap between movements. Don't let it be you."],
  "Stage & Screen": ["You'll be picturing the film the whole way through. That's allowed.", "Soundtrack. Good for pretending something dramatic is happening."]
});
LINES["Shoegaze"] = ["Wall of guitars. Find a pedal you like and live inside it.", "You won't catch the lyrics. That's not the point."];
function lineFor(r) {
  const h = hourNow();
  if (genreOf(r) === "Electronic" && h >= 5 && h < 11) return "Bold move putting on a heavy synth album before coffee.";
  return pick(LINES[styleKey(r)] || LINES[genreOf(r)] || ["Good pull. I'd have gone for it too."]);
}
/* Every dance: its beat, and what he says before it. */
const MOVES = {
  headbang: { beat: "rock", say: "Headbanging is mandatory. House rules." },
  airdrums: { beat: "rock", say: "Air drums. Four on the floor, crash on the one." },
  shoegaze: { beat: "shoegaze", say: "Shoegaze. Eyes down, volume up, no sudden movements." },
  salsa: { beat: "latin", say: "Salsa. Quick, quick, slow." },
  shimmy: { beat: "latin", say: "Mambo shimmy. It's all in the shoulders." },
  swing: { beat: "jazz", say: "Swing. Mind the kicks." },
  jazzhands: { beat: "jazz", say: "Jazz hands. Deeply unfashionable. Doing it anyway." },
  robot: { beat: "electro", say: "The robot. Seemed only fair." },
  bounce: { beat: "boombap", say: "Head nod, small bounce. Don't overdo it." },
  soulspin: { beat: "groove", say: "One spin, one point. Classic." },
  jig: { beat: "folk", say: "A little jig. Folk rules allow it." },
  groove: { beat: "groove", say: "Easy two-step. Nothing fancy." },
  turntable: { beat: "groove", say: "Turntable spin. I am, technically, a record." }
};
const MOVES_FOR = {
  "Shoegaze": ["shoegaze"], "Rock": ["headbang", "airdrums"], "Latin": ["salsa", "shimmy"], "Jazz": ["swing", "jazzhands"],
  "Electronic": ["robot"], "Hip Hop": ["bounce"], "Funk / Soul": ["soulspin", "groove"], "Folk": ["jig"]
};
let lastMove = "";
/* Picks a move for the record's style or genre, never the same one twice running,
   and now and then throws in the turntable spin instead. */
function moveFor(r) {
  const opts = MOVES_FOR[styleKey(r)] || MOVES_FOR[genreOf(r)] || ["groove"];
  let m = opts.length > 1 ? pick(opts.filter((x) => x !== lastMove)) : opts[0];
  if (m === lastMove || Math.random() < 0.18) m = lastMove === "turntable" ? opts[0] : "turntable";
  lastMove = m;
  return m;
}

/* =================== Spindle =================== */
/* The buddy, his bubble and the ✕ live at the end of the page. His art is a copy of the sticker's. */
document.body.insertAdjacentHTML("beforeend",
  '<div class="buddy" id="buddy" hidden><div class="buddy-shadow"></div><div class="buddy-flip"><div class="buddy-body" id="buddy-body"></div></div><div class="held" id="held"></div></div>' +
  '<div class="say" id="say" role="dialog" aria-live="polite" hidden></div>' +
  '<button class="shoo" id="shoo" type="button" aria-label="Send Spindle back to the corner" hidden>✕</button>');
const sticker = $("sticker"), slot = $("spindle"), buddy = $("buddy"), body = $("buddy-body"), say = $("say"), held = $("held");
{
  const art = sticker.querySelector("svg").cloneNode(true);
  art.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  body.appendChild(art);
}

const B = { x: 0, y: 0, out: false, busy: false, faceLeft: false };
function bw() { return buddy.offsetWidth || 92; }
function bh() { return bw() * 140 / 120; }
function place(x, y) { B.x = x; B.y = y; buddy.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)"; placeSay(); placeShoo(); }
function face(left) { B.faceLeft = left; buddy.classList.toggle("left", left); }
function mood(m) { buddy.classList.remove("happy", "think", "sad", "look-down"); if (m) buddy.classList.add(m); }
function pose(...cls) {
  buddy.classList.remove("idle", "run", "air", "crouch", "skid", "pop", "stick", "wheel", "toss", "tap-head", "point", "wag");
  [...buddy.classList].filter((c) => c.startsWith("dance-")).forEach((c) => buddy.classList.remove(c));
  for (const c of cls) if (c) buddy.classList.add(c);
}

/* Move along a path. pathFn(t) gives {x, y} for t from 0 to 1, read fresh every frame. */
function travel(ms, pathFn, onFrame) {
  return new Promise((res) => {
    if (reduced) ms = Math.min(ms, 1);
    const t0 = performance.now();
    function f(now) {
      const t = Math.min(1, (now - t0) / ms);
      if (shooed) { res(); return; }
      const p = pathFn(t); place(p.x, p.y);
      if (onFrame) onFrame(t);
      if (t < 1) requestAnimationFrame(f); else res();
    }
    requestAnimationFrame(f);
  }).then(check);
}
const ease = (t) => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
/* A hop from where he is to (x, y), arcing up by h. */
function hop(x, y, ms = 520, h = 60) {
  const x0 = B.x, y0 = B.y;
  face(x < x0 - 2);
  pose("air");
  return travel(ms, (t) => { const e = ease(t); return { x: x0 + (x - x0) * e, y: y0 + (y - y0) * e - Math.sin(Math.PI * t) * h }; })
    .then(() => { pose("crouch"); return sleep(120); });
}

/* Where the sticker sits on screen right now */
function stickerSpot() {
  const r = sticker.getBoundingClientRect();
  return { x: r.left + r.width / 2 - bw() / 2, y: r.top + r.height / 2 - bh() / 2, r };
}
function clampToView(x, y) {
  const w = innerWidth, h = innerHeight;
  return { x: Math.max(8, Math.min(w - bw() - 8, x)), y: Math.max(70, Math.min(h - bh() - 12, y)) };
}

/* ---------- The speech bubble ---------- */
let sayResolve = null;
function placeSay() {
  if (say.hidden) return;
  const vw = innerWidth, vh = innerHeight;
  /* Never taller than the screen: a long menu scrolls inside the bubble (landscape phones). */
  say.style.maxHeight = Math.max(160, vh - 16) + "px";
  const w = say.offsetWidth, h = say.offsetHeight;
  const cx = B.x + bw() / 2;
  let x = cx - w * 0.75, y;
  const above = B.y - h - 14, below = B.y + bh() + 12;
  if (above > 12 && (below + h > vh - 8 || B.y > vh * 0.45)) { y = above; say.style.setProperty("--oy", "100%"); }
  else if (below + h <= vh - 8 || vh >= vw) { y = Math.min(below, vh - h - 8); say.style.setProperty("--oy", "0%"); }
  else {
    /* Wide, short screen with no room above or below him: sit beside him instead of on top of him. */
    const left = B.x - w - 12, right = B.x + bw() + 12;
    x = left >= 12 && (cx > vw / 2 || right + w > vw - 12) ? left : right;
    y = B.y + bh() / 2 - h / 2;
    say.style.setProperty("--oy", "50%");
  }
  y = Math.max(8, Math.min(vh - h - 8, y));
  x = Math.max(12, Math.min(vw - w - 12, x));
  say.style.setProperty("--ox", Math.max(0, Math.min(100, ((cx - x) / w) * 100)) + "%");
  say.style.transform = "";
  say.style.left = x + "px"; say.style.top = y + "px";
  placeShoo();
}
/* Shows a bubble. opts: [{label, value, cls, hint, now}]. `now` runs inside the tap itself (the share sheet needs that). Resolves with the chosen value, or after `hold` ms. */
function speak(html, opts, hold) {
  check();
  const asGrid = opts && opts.grid, asScroll = opts && opts.scroll;
  opts = opts && opts.filter(Boolean);
  if (opts && asGrid) opts.grid = true;
  if (opts && asScroll) opts.scroll = true;
  return new Promise((res) => {
    say.classList.remove("out");
    /* An option marked `back` becomes the little ‹ arrow beside the heading instead of a button in the list. */
    const bk = opts ? opts.findIndex((o) => o.back) : -1;
    const shown = opts ? opts.map((o, k) => [o, k]).filter(([o]) => !o.back) : [];
    const grid = opts && (opts.grid || (shown.length === 2 && !shown[0][0].hint)) ? " two" : "";
    if (bk >= 0) html = html.replace("<h3>", '<div class="say-head"><button class="say-back" type="button" data-k="' + bk + '" aria-label="Back">' + BACK + '</button><h3>').replace("</h3>", "</h3></div>");
    say.innerHTML = html + (shown.length
      ? '<div class="opts' + grid + (opts.scroll ? " scroll" : "") + '">' + shown.map(([o, k]) =>
        '<button class="btn ' + (o.cls || "") + '" type="button" data-k="' + k + '"><span class="lbl">' + esc(o.label) + "</span>" + (o.hint ? "<i>" + esc(o.hint) + "</i>" : "") + "</button>").join("") + "</div>"
      : "");
    say.hidden = false;
    say.style.animation = "none"; void say.offsetWidth; say.style.animation = "";
    placeSay();
    const mine = (v) => { if (sayResolve === mine) sayResolve = null; res(v); };
    sayResolve = mine;
    placeShoo();
    if (opts && opts.length) {
      say.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { sfx.pop(); const o = opts[Number(b.dataset.k)]; if (o.now) o.run = o.now(); hush().catch(() => {}).then(() => mine(opts[Number(b.dataset.k)].value)); }, { once: true }));
      const first = say.querySelector(".opts [data-k]") || say.querySelector("[data-k]"); if (first) first.focus({ preventScroll: true });
    } else if (hold) setTimeout(() => { if (sayResolve === mine) hush().catch(() => {}).then(() => mine()); }, hold);
  }).then((v) => { check(); return v; });
}
/* ---------- The ✕: send him back to the corner from anywhere ---------- */
const shoo = $("shoo");
function placeShoo() {
  if (!B.out || buddy.hidden) { shoo.hidden = true; return; }
  shoo.hidden = false;
  /* On the bubble's corner while he's talking, otherwise just above his head */
  /* Measured from the bubble's own position and size, not its on-screen box: while the bubble pops in
     it is scaled down, and the on-screen box would drop the ✕ into the middle of the menu. */
  const talking = !say.hidden;
  const x = talking ? parseFloat(say.style.left) + say.offsetWidth - 22 : B.x + bw() - 8;
  const y = talking ? parseFloat(say.style.top) - 14 : B.y - 18;
  shoo.style.left = Math.round(Math.max(4, Math.min(innerWidth - 44, x))) + "px";
  shoo.style.top = Math.round(Math.max(4, Math.min(innerHeight - 44, y))) + "px";
}
shoo.addEventListener("click", () => {
  if (!B.out || shooed) return;
  shooed = true;
  sfx.bloopDown();
  if (sayResolve) sayResolve(undefined);
});
/* Runs one of his routines; if the ✕ was tapped part-way, tidies up and sticks him back. */
async function routine(fn) {
  try { await fn(); }
  catch (e) {
    /* Anything going wrong mid-routine still lands him safely back on the wall. */
    if (!(e instanceof Shoo)) console.error(e);
    shooed = false;
    aim = null;
    stopBeat();
    document.querySelectorAll(".plinko-disc").forEach((d) => d.remove());
    document.querySelectorAll(".picked, .pointed, .bump").forEach((x) => x.classList.remove("picked", "pointed", "bump"));
    buddy.classList.remove("hold", "wag", "slow");
    pose("idle"); mood(null);
    api.shelf.pause(false);
    await stickBack();
  }
}

function hush() {
  if (say.hidden) return Promise.resolve();
  say.classList.add("out");
  return new Promise((r) => setTimeout(r, 170)).then(() => { say.hidden = true; say.classList.remove("out"); placeShoo(); check(); });
}
/* Turning the phone (or the Safari bars sliding away) changes the screen under him: keep him, his bubble
   and the ✕ on it, and pinned to each other. The bubble also re-measures when its contents change size. */
function refit() {
  if (B.out && !buddy.hidden) {
    const x = Math.max(4, Math.min(innerWidth - bw() - 4, B.x)), y = Math.max(4, Math.min(innerHeight - bh() - 4, B.y));
    if (x !== B.x || y !== B.y) { place(x, y); return; }
  }
  placeSay(); placeShoo();
}
addEventListener("resize", refit);
addEventListener("orientationchange", () => setTimeout(refit, 250));
if (window.visualViewport) visualViewport.addEventListener("resize", refit);
if (window.ResizeObserver) new ResizeObserver(() => { if (!say.hidden) { placeSay(); } }).observe(say);
addEventListener("scroll", () => { placeSay(); placeShoo(); }, { passive: true });

/* ---------- Peel off, and stick back ---------- */
async function peelOff() {
  B.out = true;
  sfx.peel();
  sticker.classList.add("peel");
  const s = stickerSpot();
  await sleep(reduced ? 0 : 300);
  buddy.style.setProperty("--bw", Math.round(Math.min(Math.max(s.r.width * 0.9, 76), 96)) + "px");
  place(s.x, s.y);
  buddy.hidden = false;
  face(false);
  pose("pop"); mood("happy");
  sfx.bloop();
  await sleep(reduced ? 0 : 250);
  sticker.classList.remove("peel"); sticker.classList.add("gone");
  /* Hop down out of the corner to somewhere with room for the bubble */
  const docked = sticker.classList.contains("docked");
  const to = clampToView(docked ? s.x - 40 : s.x - 30, docked ? s.y - 70 : s.y + 70);
  await hop(to.x, to.y, 520, 50);
  pose("idle"); mood(null);
}
async function stickBack() {
  aim = null;
  api.shelf.pause(false);
  await hush();
  mood("happy");
  const s = stickerSpot();
  const onScreen = s.r.bottom > 0 && s.r.top < innerHeight;
  if (!onScreen) {
    /* The corner's scrolled away: he heads for the docked spot instead. */
    sticker.classList.add("docked");
  }
  const t = stickerSpot();
  await hop(t.x, t.y, 600, 80);
  pose("stick");
  sfx.thwap();
  await sleep(reduced ? 0 : 260);
  buddy.hidden = true; pose(); mood(null);
  buddy.classList.remove("hold"); held.style.backgroundImage = "";
  sticker.classList.remove("gone"); sticker.classList.add("slap");
  setTimeout(() => sticker.classList.remove("slap"), 500);
  B.out = false; B.busy = false;
  placeShoo();
  updateDock();
}

/* ---------- The menu ---------- */
/* The ‹ back arrow on submenus, drawn so it sits dead centre on every phone */
export const BACK = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
async function menu(aside) {
  pose("idle");
  const wd = api.wardrobe;
  /* Something turned up in the crate: that comes first. */
  const gift = wd && wd.nextGift();
  if (gift) {
    mood("happy");
    const one = gift.items.length === 1;
    const v = await speak('<h3>' + esc(gift.title) + '</h3><div class="wd-gifts' + (one ? "" : " many") + '">' + gift.art + "</div><p>" + esc(gift.line) + "</p>",
      one ? [{ label: "Wear it", value: "wear", cls: "go" }, { label: "Later", value: "later" }]
        : [{ label: "Open the wardrobe", value: "open", cls: "go" }, { label: "Later", value: "later" }]);
    mood(null);
    if (v === "open") { await stickBack(); wd.open(); return; }
    const line = wd.ack(v === "wear");
    if (line) { sfx.thwap(); await speak("<p>" + esc(line) + "</p>", null, 1900); }
    return menu("Anything else?");
  }
  /* A backup's due (the little floppy on his sticker): he asks once a day, before the menu. */
  const bk = api.backup && api.backup.ask();
  if (bk) {
    const save = { label: "Save a backup", value: "save", cls: "go", hint: "to iCloud", now: () => api.backup.save() };
    const v = await speak("<h3>" + esc(bk.title) + "</h3><p>" + esc(bk.line) + "</p>", [
      save,
      { label: "Next week", value: "snooze", hint: "ask me then" },
      { label: "Not now", value: "later" }
    ]);
    if (v === "save") { const line = await save.run; sfx.thwap(); await speak("<p>" + esc(line) + "</p>", null, 1900); return menu("Anything else?"); }
    if (v === "snooze") { await speak("<p>" + esc(api.backup.snooze()) + "</p>", null, 1600); return menu("Anything else?"); }
  }
  const sugg = !aside && wd ? wd.menuAside() : "";
  const wsg = wd && wd.suggestion();
  const n = api.count();
  /* Four choices up top. In the Collection the first is the view's own picker, straight away; elsewhere it's
     "Pick me a record", which heads to the Collection first. The rest open small submenus with a ‹ back arrow. */
  const here = api.inCollection && api.inCollection();
  const choice = await speak('<h3>What do you want?</h3><p class="aside">' + esc(aside || sugg || greeting()) + "</p>", [
    n ? { label: here ? ROUTINE[api.mode()] || "Pick me a record" : "Pick me a record", value: "pick", cls: "go", hint: "weather + time" } : null,
    { label: "Liner notes", value: "notes", cls: "cool", hint: n ? "facts + how-to" : "how this works" },
    { label: "Hang with Spindle", value: "hang", cls: "hot", hint: "dress me, dance" },
    { label: "Not now", value: "none", hint: "back to the wall" }
  ]);
  if (choice === "pick") return pickForNow();
  if (choice === "notes") return notesMenu();
  if (choice === "hang") return hangMenu();
  await speak("<p>" + esc(pick(["Fair enough. I'll be up here.", "Right you are. Back to the wall.", "Noted. Holler if the crate needs me."])) + "</p>", null, 1500);
  return stickBack();
}

/* A submenu bubble: a heading with the ‹ arrow, a line, and its choices. Resolves "back" for the arrow. */
function submenu(title, line, opts) {
  const list = [{ back: true, value: "back" }, ...opts];
  if (opts.grid) list.grid = true;
  if (opts.scroll) list.scroll = true;
  return speak("<h3>" + esc(title) + '</h3><p class="aside">' + esc(line) + "</p>", list);
}

/* ---------- Pick me a record ---------- */
/* One picker: he does the view's routine and lands on a record that suits the hour (and the weather, with a
   town set), then says why. Turn it down and he goes again for the next best fit. */
const ROUTINE = { rack: "Run the rack", stack: "Spin the stack", covers: "Drop the disc", list: "Pick the list" };
async function pickForNow(random) {
  aimSkip = new Set(lastPick != null ? [lastPick] : []);
  aim = random ? null : api.recommend(aimSkip);
  /* Nothing suits the moment? He falls back to a fair random pick. */
  await api.prepare(!!aim);
  await sleep(reduced ? 0 : 250);
  const m = api.mode();
  if (m === "stack") return spinTheStack();
  if (m === "covers") return plinko();
  if (m === "list") return listPick();
  return runTheRack();
}

/* ---------- Liner notes ---------- */
async function notesMenu(line) {
  const n = api.count();
  const c = await submenu("Liner notes", line || pick(["Ask away. I read the back of everything.", "The small print. My favourite part.", "I know a few things."]), [
    n ? { label: "Tell me something", value: "fact", cls: "go", hint: "about a record" } : null,
    { label: "How does this work?", value: "help", cls: "cool", hint: "4 quick tips" }
  ]);
  if (c === "back") return menu();
  if (c === "help") { await howTo(); return notesMenu("Anything else from the sleeve?"); }
  return tellMe();
}
async function tellMe() {
  const r = api.sayRecord();
  if (!r) return notesMenu();
  mood("think");
  await speak('<div class="typing"><span></span><span></span><span></span></div>', null, 800);
  mood(null);
  /* Now and then, something he's noticed about your listening instead of a record fact */
  const heard = api.listening && Math.random() < 0.34 ? api.listening() : "";
  const body = heard ? '<p class="aside"><b>Your listening</b>, lately</p><p>' + esc(heard) + "</p>"
    : '<p class="aside"><b>' + esc(r.title) + "</b>, " + esc(r.artist) + "</p><p>" + esc(api.fact(r)) + "</p>";
  const again = await speak(body, [
    { label: "Another", value: "more", cls: "go" },
    { label: "That'll do", value: "done" }
  ]);
  if (again === "more") return tellMe();
  return menu("Anything else?");
}
const TIPS = [
  { h: "Scan it in", p: "Point the camera at the barcode on the back. I'll find it on Discogs. Already got it? I'll say so." },
  { h: "Four ways to look", p: "Rack is spines on a shelf, Stack flips through like a crate, Covers is the fronts in a grid, and List is everything by category." },
  { h: "Pull one out", p: "Tap a spine or a cover to pull it out. Tap the sleeve to turn it over. Put it on starts the turntable and counts a play." },
  { h: "Tap me", p: "My first button picks you a record for right now, in whichever view you're in. I'll also tell you something about one, dance, play hide and seek, or host a Curator's Route." }
];
async function howTo() {
  for (let i = 0; i < TIPS.length;) {
    const t = TIPS[i];
    const v = await speak('<p class="ld-step">' + (i + 1) + " of " + TIPS.length + "</p><h3>" + esc(t.h) + "</h3><p>" + esc(t.p) + "</p>", [
      { label: i ? "Back" : "Skip", value: i ? -1 : "skip" },
      { label: i < TIPS.length - 1 ? "Next" : "Got it", value: 1, cls: "go" }
    ]);
    if (v === "skip") return;
    i += v;
  }
}

/* ---------- Hang with Spindle ---------- */
async function hangMenu(line) {
  const wd = api.wardrobe, wsg = wd && wd.suggestion(), n = api.count();
  const c = await submenu("Hang with Spindle", line || pick(["I'm free. Mostly.", "What'll it be?", "I don't have plans."]), [
    { label: "Dance for me", value: "dance", cls: "go", hint: "13 moves" },
    n >= 2 ? { label: "Hide and seek", value: "seek", cls: "cool", hint: "find me" } : null,
    n ? { label: "Surprise me", value: "random", hint: "totally random" } : null,
    wd ? { label: "Wardrobe", value: "wardrobe", cls: "hot", hint: wsg ? wsg.name.toLowerCase() + " weather" : wd.count + " of " + wd.total + " found" } : null,
    n >= 3 && api.host ? { label: "Curator's Route", value: "host", hint: "I host 3 records" } : null
  ]);
  if (c === "back") return menu();
  if (c === "dance") return danceMenu();
  if (c === "seek") return hideAndSeek();
  if (c === "random") return pickForNow(true);
  if (c === "host") {
    await speak("<p>" + esc(pick(["Right. Lights down, I'll walk you through three.", "Give me the rack. I've got a route in mind.", "Three records, in an order. Follow me."])) + "</p>", null, 1600);
    await stickBack();
    api.host();
    return;
  }
  await speak("<p>" + esc(pick(["Let's see what's in the crate.", "Dress me. Within reason.", "Wardrobe. Mind the cape."])) + "</p>", null, 1100);
  await stickBack();
  wd.open();
}

/* ---------- Hide and seek ----------
   He hides behind one of the dustiest, longest-ignored records in the view you're in. Tap records to look:
   he calls out warmer or colder, and the hiding sleeve gives a little wobble now and then. Find him and he
   pops out and tells you how long that record's been waiting. Finds count toward wardrobe pieces. */
let lastHide = null;
const seekTag = document.createElement("div");
seekTag.className = "seek-tag"; seekTag.hidden = true; seekTag.setAttribute("aria-live", "polite");
const seekBar = document.createElement("div");
seekBar.className = "seek-bar"; seekBar.hidden = true;
seekBar.innerHTML = '<span>Find Spindle</span><button class="btn small" type="button">Give up</button>';
document.body.append(seekTag, seekBar);
let tagT = 0;
function callOut(text, x, y) {
  seekTag.textContent = text;
  seekTag.hidden = false;
  seekTag.style.left = Math.round(Math.max(70, Math.min(innerWidth - 70, x))) + "px";
  seekTag.style.top = Math.round(Math.max(60, y - 30)) + "px";
  seekTag.classList.remove("pop"); void seekTag.offsetWidth; seekTag.classList.add("pop");
  clearTimeout(tagT); tagT = setTimeout(() => { seekTag.hidden = true; }, 1400);
}
/* His head peeking out from behind the hiding record: off the top, or out of one side at the middle or the
   bottom, picked at random each game. He's put inside the record itself, behind the sleeve (in the Rack and
   Stack he sits inside it, between front and back), so the sleeve covers him and only the part past its edge
   shows. Tapping him counts as tapping the record. */
const peek = document.createElement("span");
peek.className = "seek-peek"; peek.setAttribute("aria-hidden", "true");
{
  const art = sticker.querySelector("svg").cloneNode(true);
  art.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  const inner = document.createElement("span"); inner.className = "seek-peek-in"; inner.appendChild(art);
  peek.appendChild(inner);
}
function mountPeek(el, spot) {
  if (!el) { peek.remove(); return; }
  let host, box, z = "";
  if (el.classList.contains("rk")) { host = el.querySelector(".rk-box"); box = { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight }; z = "translateZ(0px) "; }
  else if (el.classList.contains("tile")) { host = el.querySelector(".flip-in"); box = host && { x: 0, y: 0, w: host.offsetWidth, h: host.offsetHeight }; z = "translateZ(-1px) "; }
  else { host = el; const a = el.querySelector(".art"); box = a && { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight }; }
  if (!host || !box || !box.w) { peek.remove(); return; }
  el.classList.add("seek-host");
  if (peek.parentNode !== host) host.appendChild(peek);
  const w = Math.round(Math.max(26, Math.min(60, box.w * 0.42))), h = Math.round(w * 140 / 120);
  let x, y, tilt;
  if (spot.where === "top") { x = spot.side > 0 ? box.w - w - box.w * 0.1 : box.w * 0.1; y = -h * 0.5; tilt = spot.side * 6; }
  else {
    y = spot.where === "middle" ? box.h / 2 - h * 0.45 : box.h - h * 0.72;
    x = spot.side > 0 ? box.w - w * 0.42 : -w * 0.58;
    tilt = spot.side * 18;
  }
  peek.style.width = w + "px"; peek.style.height = h + "px";
  peek.style.transform = z + "translate(" + (box.x + x).toFixed(1) + "px," + (box.y + y).toFixed(1) + "px)";
  peek.style.setProperty("--tilt", tilt + "deg");
}
function unmountPeek() {
  peek.remove();
  document.querySelectorAll(".seek-host").forEach((x) => x.classList.remove("seek-host"));
}
function seek(r) {
  return new Promise((res) => {
    const mode = api.mode();
    let looks = 0;
    const spot = { where: pick(["top", "middle", "bottom"]), side: Math.random() < 0.5 ? -1 : 1 };
    /* The shelf rebuilds records as it moves, so he's put back in place a few times a second */
    const follow = setInterval(() => mountPeek(api.elementFor(r), spot), 250);
    mountPeek(api.elementFor(r), spot);
    const end = (v) => {
      clearInterval(follow); unmountPeek();
      document.removeEventListener("click", onTap, true);
      clearInterval(tick);
      seekBar.hidden = true;
      document.querySelectorAll(".seek-wobble").forEach((x) => x.classList.remove("seek-wobble"));
      res(v);
    };
    function onTap(e) {
      if (e.target.closest(".seek-bar")) return;
      const hit = api.recordAt(e.target);
      if (!hit) return;
      if ((mode === "rack" || mode === "stack") && api.shelf.dragging) return;
      e.preventDefault(); e.stopPropagation();
      looks++;
      if (hit.record.id === r.id) { end({ found: true, looks }); return; }
      if (mode === "rack" || mode === "stack") api.shelf.goTo(hit.index);
      const d = Math.abs(hit.index - api.seekIndex(r)), n = Math.max(2, api.seekCount());
      sfx.step(looks);
      const heat = d <= 1 ? "Hot. Really hot." : d <= Math.max(3, n * 0.08) ? "Warmer." : d <= n * 0.3 ? "Lukewarm." : pick(["Cold.", "Freezing.", "Not even close."]);
      /* On the Rack, where most of the shelf is off screen, he also says which way. */
      const way = mode === "rack" && d > 1 ? (api.seekIndex(r) > hit.index ? " Go right." : " Go left.") : "";
      callOut(heat + way, e.clientX, e.clientY);
    }
    document.addEventListener("click", onTap, true);
    seekBar.hidden = false;
    seekBar.querySelector("button").onclick = () => end({ found: false, looks });
    /* Every few seconds the sleeve he's behind gives a wobble. Leave the Collection or switch view and he gives up. */
    const tick = setInterval(() => {
      if (!api.inCollection() || api.mode() !== mode || !document.body.contains(seekBar)) { end({ bored: true }); return; }
      const el = api.elementFor(r);
      if (!el) return;
      el.classList.remove("seek-wobble"); void el.offsetWidth; el.classList.add("seek-wobble");
      sfx.step(1);
    }, reduced ? 6000 : 4500);
  });
}
async function hideAndSeek() {
  await api.prepare(false);
  const r = api.hideSpot(lastHide);
  if (!r) return hangMenu("Nowhere good to hide. Add a few more records.");
  lastHide = r.id;
  mood("happy");
  await speak("<p>" + esc(pick(["Count to ten. No peeking.", "Eyes shut. I know a dusty one.", "Hide and seek. I'll be somewhere nobody's looked in a while."])) + "</p>", null, 1700);
  mood(null);
  await hush();
  /* Gone, in a puff */
  sfx.peel();
  pose("air");
  buddy.classList.add("poof");
  await sleep(reduced ? 0 : 380);
  buddy.hidden = true; buddy.classList.remove("poof");
  shoo.hidden = true;
  B.busy = true;
  const out = await seek(r);
  B.busy = false;
  /* Back out from behind the record */
  const el = api.elementFor(r);
  if (el) {
    const rr = el.getBoundingClientRect();
    if (rr.bottom < 0 || rr.top > innerHeight) { el.scrollIntoView({ block: "center" }); await sleep(250); }
    const r2 = el.getBoundingClientRect();
    const p = clampToView(r2.left + r2.width / 2 - bw() / 2, r2.top + r2.height / 2 - bh() / 2);
    place(p.x, p.y);
  }
  buddy.hidden = false;
  pose("pop"); sfx.bloop();
  placeShoo();
  await sleep(reduced ? 0 : 300);
  pose("idle");
  if (out.bored) {
    mood("sad");
    await speak("<p>" + esc(pick(["You wandered off. I got bored behind " + r.title + ".", "Game over, I suppose. I was behind " + r.title + "."])) + "</p>", null, 2200);
    mood(null);
    return stickBack();
  }
  const wd = api.wardrobe;
  let line, count = 0;
  if (out.found) {
    count = wd ? wd.found() : 0;
    mood("happy");
    line = (out.looks <= 2 ? pick(["That was quick.", "Straight to me. Unsettling."]) : out.looks <= 6 ? pick(["Found me.", "Alright, you got me."]) : "Found me. Took you " + out.looks + " goes.") +
      (count ? " That's " + (count === 1 ? "your first find." : (count === 2 ? "twice" : count + " times") + " you've found me now.") : "");
  } else {
    mood("think");
    line = pick(["Behind this one the whole time.", "Right here. You walked past me twice."]);
  }
  const why = api.waitLine(r);
  const gift = wd && wd.hasGift();
  const v = await speak("<p>" + esc(line) + '</p><p class="aside"><b>' + esc(r.title) + "</b>, " + esc(r.artist) + ". " + esc(why) + "</p>" +
    (gift ? "<p>" + esc("Finding me that often earns you something.") + "</p>" : ""), [
    gift ? { label: "See what you earned", value: "gift", cls: "hot" } : null,
    { label: "Put it on", value: "play", cls: "go" },
    { label: "Hide again", value: "again", cls: "cool" },
    { label: "Done", value: "done", hint: "back to the wall" }
  ]);
  mood(null);
  if (v === "gift") return menu();
  if (v === "play") return dance(r);
  if (v === "again") return hideAndSeek();
  await speak("<p>" + esc(pick(["Good game. Back on the wall.", "I'll be up here. Easier to find.", "Right. Back to being a sticker."])) + "</p>", null, 1300);
  return stickBack();
}

/* Dance for me: every move he knows, by name, in a list that scrolls. */
const DANCES = [
  ["headbang", "Headbang", "rock"], ["airdrums", "Air drums", "rock"], ["salsa", "Salsa", "latin"], ["shimmy", "Mambo shimmy", "latin"],
  ["swing", "Swing", "jazz"], ["jazzhands", "Jazz hands", "jazz"], ["soulspin", "Spin and point", "funk & soul"], ["groove", "Easy two-step", "funk & soul"],
  ["robot", "The robot", "electronic"], ["bounce", "Head nod bounce", "hip hop"], ["jig", "A little jig", "folk"], ["shoegaze", "Shoegaze sway", "shoegaze"],
  ["turntable", "Turntable spin", "any record"]
];
async function danceMenu(line) {
  const opts = DANCES.map(([value, label, hint]) => ({ label, value, hint }));
  opts.scroll = true;
  const move = await submenu("Dance for me", line || pick(["Pick a move. I know them all.", "What are we doing? I take requests.", "Name it. I've been practising."]), opts);
  if (move === "back") return hangMenu();
  lastMove = move;
  sfx.scratch();
  await sleep(300);
  mood(move === "shoegaze" ? "look-down" : "happy");
  pose("dance-" + move);
  startBeat(MOVES[move].beat);
  await speak("<p>" + esc(MOVES[move].say) + "</p>", null, 6000);
  stopBeat();
  sfx.bloopDown();
  pose("idle"); mood(null);
  return danceMenu(pick(["Another? I'm warmed up now.", "Again? Pick a different one.", "That's one. I've got twelve more."]));
}

/* ---------- Run the rack ---------- */
/* The top edge of whichever record is under x, so his feet follow the arc of the rack. */
function rackTopAt(x) {
  let best = null, bd = Infinity;
  api.stage.querySelectorAll(".rk:not([hidden])").forEach((el) => {
    const r = el.getBoundingClientRect();
    const d = Math.abs((r.left + r.right) / 2 - x);
    if (d < bd && r.width > 0) { bd = d; best = r; }
  });
  const sr = api.stage.getBoundingClientRect();
  return Math.max(sr.top + 6, best ? best.top : sr.top + sr.height * 0.25);
}
let surfY = null;
function onRack(x) {
  const target = rackTopAt(x + bw() / 2) - bh() * 0.93;
  surfY = surfY == null ? target : surfY + (target - surfY) * 0.25;
  return surfY;
}
async function runTheRack(passes = 4) {
  await hush();
  B.busy = true;
  mood(null);
  await speak("<p>" + esc(pick(["Hang on. Let me have a look along the top.", "Give me a minute. I know where everything is, roughly.", "Right. Stand back."])) + "</p>", null, 1400);
  /* Bring the rack into view and get up on it */
  const sr0 = api.stage.getBoundingClientRect();
  if (sr0.top < 70 || sr0.bottom > innerHeight - 10) {
    api.stage.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    await sleep(reduced ? 50 : 550);
  }
  api.shelf.pause(true);
  let sr = api.stage.getBoundingClientRect();
  const panel = $("shelf-panel");
  const leftX = () => { const pr = panel.getBoundingClientRect(); return (pr.width ? pr.right : api.stage.getBoundingClientRect().left) + 6; };
  const rightX = () => api.stage.getBoundingClientRect().right - bw() - 6;
  surfY = null;
  await hop(rightX(), onRack(rightX()), 650, 90);
  if (reduced) passes = 0;
  /* Back and forth. The records roll along in the direction he runs. */
  let dir = -1;
  for (let p = 0; p < passes; p++) {
    face(dir < 0);
    pose("run");
    sfx.scratch();
    const from = B.x, to = dir < 0 ? leftX() : rightX();
    let lastStep = 0, stepN = 0;
    const span = Math.abs(to - from);
    await travel(Math.max(700, span * 3.6), (t) => {
      const x = from + (to - from) * (0.15 * ease(t) + 0.85 * t);
      return { x: Math.max(Math.min(x, rightX()), leftX()), y: onRack(x) };
    }, (t) => {
      const now = performance.now();
      if (now - lastStep > 150 && t < 0.95) { lastStep = now; api.shelf.step(dir > 0 ? -1 : 1); sfx.step(stepN++); }
    });
    pose("skid");
    await sleep(160);
    dir = -dir;
  }
  /* Settle on a record and stand over it */
  const choice = aimIndex() >= 0 ? aimIndex() : pickIndex(api.shelf.index, 2);
  api.shelf.goTo(choice);
  const mid = () => { const r = api.stage.querySelector(".rk.on"); const b = r ? r.getBoundingClientRect() : api.stage.getBoundingClientRect(); return (b.left + b.right) / 2 - bw() / 2; };
  pose("run"); face(mid() < B.x);
  await travel(600, (t) => { const x = B.x + (mid() - B.x) * ease(t) * 0.5; return { x, y: onRack(x) }; });
  await sleep(250);
  const mx = mid();
  await travel(300, (t) => ({ x: B.x + (mx - B.x) * t, y: onRack(B.x) }));
  return pickUp(api.shelfRecord(api.shelf.index));
}

async function pickUp(r, again = () => runTheRack(2), againLabel = "Nah, run again", opt = {}) {
  lastPick = r.id;
  const aimed = !!(aim && aim.record === r);
  if (aimed) {
    /* Turning down a "right now" pick gets the next best one for the moment, not a random one. */
    const next = again;
    again = () => { aimSkip.add(r.id); aim = api.recommend(aimSkip); return next(); };
  } else aim = null;
  const el = opt.el || api.stage.querySelector(".rk.on");
  if (opt.wag) {
    /* In the list he doesn't carry it: he points, then wags a finger while you decide. */
    if (el) el.classList.add("picked");
    sfx.bloop();
    pose("idle", "wag"); mood(null);
  } else {
    pose("crouch"); mood("look-down");
    await sleep(380);
    if (el) el.classList.add("picked");
    held.style.backgroundImage = ""; held.style.backgroundColor = api.hue(r);
    api.coverUrl(r).then((u) => { if (u) held.style.backgroundImage = "url(\"" + u.replace(/"/g, "%22") + "\")"; });
    sfx.bloop();
    pose("idle"); mood("happy");
    buddy.classList.add("hold");
    await sleep(500);
    mood(null);
  }
  const yes = await speak("<p>This one. <b>" + esc(r.title) + "</b>, " + esc(r.artist) + ".</p><p class=\"aside\">" + esc(aimed ? aim.moment + " " + aim.why : lineFor(r)) + (api.note(r) ? " " + esc(api.note(r)) : "") + "</p>", [
    { label: "Put it on", value: true, cls: "go" },
    { label: againLabel, value: false }
  ]);
  document.querySelectorAll(".picked").forEach((x) => x.classList.remove("picked"));
  buddy.classList.remove("wag");
  if (!yes) {
    buddy.classList.remove("hold");
    mood("sad");
    sfx.scratch();
    await speak("<p>" + esc(pick(["Fair. It'll keep.", "Not that one, then. Again.", "Noted. Going again."])) + "</p>", null, 1300);
    mood(null);
    return again();
  }
  buddy.classList.remove("hold");
  return dance(r);
}

async function dance(r, ms = 6500, move) {
  move = move || moveFor(r);
  if (r) api.onPlayed(r);
  sfx.scratch();
  await sleep(350);
  mood(move === "shoegaze" ? "look-down" : "happy");
  pose("dance-" + move);
  startBeat(MOVES[move].beat);
  const now = r ? '<p class="aside">Now playing <b>' + esc(r.title) + "</b></p>" : "";
  await speak(now + "<p>" + esc(MOVES[move].say) + "</p>", null, ms);
  stopBeat();
  sfx.bloopDown();
  pose("idle");
  mood(null);
  api.shelf.pause(false);
  if (r && api.listen) {
    /* He said yes, so it goes on the turntable. */
    await speak("<p>" + esc(pick(["Right. To the turntable.", "Go on, then. Needle's waiting.", "Good. I'll get the platter going."])) + "</p>", null, 1300);
    await stickBack();
    return api.listen(r);
  }
  await speak("<p>" + esc(pick(["Right. Back on the wall.", "That'll do. I'll be in the corner.", "Good. Flip it when side A runs out."])) + "</p>", null, 1500);
  return stickBack();
}

/* A fair random record: not the one in front of you, not the last pick, and at least `gap` records away
   when the crate is big enough. */
let lastPick = -1;
/* A "Something for right now" pick in progress: { record, why, moment }, and the records already turned down */
let aim = null, aimSkip = new Set();
/* Where the aimed record is on the shelf, or -1 */
const aimIndex = () => (aim ? api.shelfIndexOf(aim.record) : -1);
function pickIndex(from, gap = 1) {
  const n = api.shelf.count;
  const idOf = (i) => { const r = api.shelfRecord(i); return r ? r.id : null; };
  let opts = [...Array(n).keys()].filter((i) => idOf(i) !== lastPick && Math.abs(i - from) >= gap);
  if (!opts.length) opts = [...Array(n).keys()].filter((i) => i !== from);
  return opts.length ? pick(opts) : from;
}

/* ---------- Spin the stack ---------- */
/* He grabs the edge of the front sleeve and spins the stack like a wheel: a little wind-up one way,
   then a big spin the other, ticking slower and slower until it stops on one. */
async function spinTheStack(first = true) {
  await hush();
  B.busy = true;
  mood(null);
  await speak("<p>" + esc(first ? pick(["Let's see where this lands.", "Right. Big spin. Stand clear.", "Round and round. No peeking."]) : pick(["Again, then. Harder this time.", "One more go."])) + "</p>", null, 1300);
  const sr0 = api.stage.getBoundingClientRect();
  if (sr0.top < 70 || sr0.bottom > innerHeight - 10) {
    api.stage.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    await sleep(reduced ? 50 : 550);
  }
  api.shelf.pause(true);
  /* Stand beside the front sleeve, hands on its edge */
  const spot = () => {
    const hero = api.stage.querySelector(".rk.on"), sr = api.stage.getBoundingClientRect();
    const r = hero ? hero.getBoundingClientRect() : sr;
    return { x: Math.min(sr.right - bw() * 0.85, r.right - bw() * 0.3), y: sr.top + sr.height / 2 - bh() * 0.55 };
  };
  if (first || Math.abs(B.x - spot().x) > 4) { const p = spot(); await hop(p.x, p.y, 600, 80); }
  face(true);
  pose("wheel"); mood("think");
  /* Where it stops is chosen first, fairly, from the whole stack (never the record it's on or the last
     pick, and a decent distance away), then the spin travels there. Earlier the spin bounced off the ends
     and tended to stall between the first two or last two records. */
  let idx = api.shelf.index;
  const dest = aimIndex() >= 0 ? aimIndex() : pickIndex(idx, 4);
  const dir = Math.sign(dest - idx) || 1;
  /* Wind-up the other way, if there's room */
  for (let k = 0; k < 2; k++) { const w = idx - dir; if (w >= 0 && w < api.shelf.count) { idx = w; api.shelf.goTo(idx); } sfx.step(k); await sleep(reduced ? 0 : 220); }
  sfx.scratch();
  mood(null);
  /* The big spin, ticking slower and slower */
  const total = Math.abs(dest - idx);
  for (let k = 1; k <= total; k++) {
    idx += dir; api.shelf.goTo(idx);
    sfx.step(k);
    const f = k / total;
    if (f > 0.55) buddy.classList.add("slow");
    await sleep(reduced ? 0 : 70 + f * f * 380);
  }
  buddy.classList.remove("slow");
  await sleep(450);
  pose("idle");
  const r = api.shelfRecord(dest);
  return pickUp(r, () => spinTheStack(false), "Nah, spin again");
}

/* ---------- Covers: Plinko ---------- */
/* He flicks a little disc onto the top row of covers. It bounces down row by row, nudged left or right
   off each cover like a Plinko peg, and whichever cover it comes to rest on is the pick. */
function coverRows() {
  const rows = [];
  document.querySelectorAll("#covers .tile").forEach((t) => {
    const r = t.getBoundingClientRect(), y = Math.round(r.top + scrollY);
    let row = rows.find((w) => Math.abs(w.y - y) < 20);
    if (!row) { row = { y, tiles: [] }; rows.push(row); }
    row.tiles.push(t);
  });
  rows.sort((a, b) => a.y - b.y);
  return rows;
}
/* Page coordinates, so the disc stays put on the covers while the page scrolls. */
function flyDisc(disc, from, to, ms, h) {
  return new Promise((res) => {
    if (reduced) ms = 1;
    const t0 = performance.now();
    (function f(now) {
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * h;
      disc.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      if (t < 1) requestAnimationFrame(f); else res();
    })(t0);
  });
}
async function plinko(first = true) {
  await hush();
  B.busy = true;
  mood(null);
  await speak("<p>" + esc(first ? pick(["Plinko. Wherever it lands, that's the record.", "Let gravity decide. It's got decent taste.", "One disc. No take-backs. Mostly."]) : pick(["Another disc, then.", "Fine. Best of two."])) + "</p>", null, 1400);
  /* Start from the covers on screen, and bounce down at most eight rows, so a big crate doesn't take all night. */
  let rows = coverRows();
  if (!rows.length) return stickBack();
  let first0 = rows.findIndex((w) => w.y > scrollY + 90);
  if (first0 < 0 || first0 > rows.length - 2) first0 = Math.max(0, rows.length - 4);
  /* Aiming for a particular cover: start a few rows above it so the disc ends there */
  const goal = aim ? document.querySelector('#covers [data-flip="' + aim.record.id + '"]') : null;
  const goalTile = goal && goal.closest(".tile");
  const goalRow = goalTile ? rows.findIndex((w) => w.tiles.includes(goalTile)) : -1;
  if (goalRow >= 0) first0 = Math.max(0, goalRow - 3 - Math.floor(Math.random() * 3));
  scrollTo({ top: rows[first0].y - Math.min(200, innerHeight * 0.28), behavior: reduced ? "auto" : "smooth" });
  await sleep(reduced ? 50 : 600);
  rows = coverRows().slice(first0, first0 + 8);
  /* Stand on the top row */
  const r0 = rows[0].tiles[Math.floor(rows[0].tiles.length / 2)].getBoundingClientRect();
  await hop(r0.left + r0.width / 2 - bw() / 2, r0.top - bh() * 0.93, 600, 70);
  face(false);
  pose("idle", "toss"); mood("think");
  sfx.pop();
  const D = 34;
  const disc = document.createElement("div");
  disc.className = "plinko-disc";
  document.body.appendChild(disc);
  let at = { x: B.x + bw() * 0.05 + scrollX, y: B.y + bh() * 0.2 + scrollY };
  disc.style.transform = "translate3d(" + at.x + "px," + at.y + "px,0)";
  await sleep(200);
  pose("idle"); mood("look-down");
  const gi = goalTile ? rows.findIndex((w) => w.tiles.includes(goalTile)) : -1;
  const stopRow = gi >= 0 ? gi : Math.min(rows.length - 1, Math.max(1, Math.floor(rows.length * (0.45 + Math.random() * 0.55))));
  const goalX = gi >= 0 ? (() => { const g = goalTile.getBoundingClientRect(); return g.left + g.width / 2 + scrollX; })() : null;
  let tile = null, x = at.x + D / 2;
  for (let i = 0; i <= stopRow; i++) {
    const row = rows[i];
    /* Nudged about half a cover left or right, it lands on the nearest cover in this row */
    const w = row.tiles[0].getBoundingClientRect().width;
    let aimX = x + (Math.random() < 0.5 ? -1 : 1) * w * 0.55;
    /* When aiming, drift toward the goal cover and land on it on the last bounce */
    if (goalX != null) aimX = i === stopRow ? goalX : aimX + (goalX - aimX) * ((i + 1) / (stopRow + 1));
    tile = row.tiles.reduce((best, t) => { const r = t.getBoundingClientRect(), c = r.left + r.width / 2 + scrollX; return Math.abs(c - aimX) < Math.abs(best.c - aimX) ? { t, c } : best; }, { t: row.tiles[0], c: Infinity }).t;
    const tr = tile.getBoundingClientRect();
    const fw = tile.querySelector(".flip").getBoundingClientRect().height;
    const to = { x: tr.left + scrollX + tr.width * (0.3 + Math.random() * 0.4) - D / 2, y: tr.top + scrollY + fw * (i === stopRow ? 0.5 : 0.2) - D / 2 };
    scrollTo({ top: to.y - innerHeight * 0.45, behavior: reduced ? "auto" : "smooth" });
    await flyDisc(disc, at, to, i === 0 ? 420 : 340, 46);
    at = to; x = to.x + D / 2;
    tile.classList.remove("bump"); void tile.offsetWidth; tile.classList.add("bump");
    tone("triangle", 500 + i * 70, 700 + i * 70, 0.07, 0.2);
  }
  disc.classList.add("rest");
  sfx.bloop();
  await sleep(500);
  const r = api.recordById(tile.querySelector("[data-flip]").dataset.flip);
  tile.classList.add("picked");
  /* Go and stand on the winning cover */
  const tr = tile.getBoundingClientRect();
  mood(null);
  await hop(tr.left + tr.width / 2 - bw() / 2, tr.top - bh() * 0.9, 650, 90);
  disc.remove();
  return pickUp(r, () => plinko(false), "Nah, drop another", { el: tile });
}

/* ---------- List: thinking it over ---------- */
let lastGroup = null;
async function listPick(first = true) {
  await hush();
  B.busy = true;
  const groups = [...document.querySelectorAll("#list details.group")];
  const lt = $("list").getBoundingClientRect();
  if (lt.top < 60 || lt.top > innerHeight * 0.5) { scrollTo({ top: lt.top + scrollY - 140, behavior: reduced ? "auto" : "smooth" }); await sleep(reduced ? 50 : 550); }
  /* Taps his head, thinking */
  if (first) { const l0 = $("list").getBoundingClientRect(); const p = clampToView(l0.right - bw() - 10, l0.top - bh() * 0.7); await hop(p.x, p.y, 520, 50); }
  face(true);
  pose("idle", "tap-head"); mood("think");
  await speak("<p>" + esc(first ? pick(["Hmm. Give me a second.", "Thinking. Don't rush me.", "I know exactly what you need. Nearly."]) : pick(["Back to the drawing board.", "Fine. Thinking again."])) + "</p>", null, 1900);
  /* Points at a category */
  const goalLi = aim ? (document.querySelector('#list [data-open="' + aim.record.id + '"]') || {}).closest?.("li") : null;
  const g = goalLi ? goalLi.closest("details.group") : pick(groups.filter((x) => x !== lastGroup)); lastGroup = g;
  g.open = true;
  const sum = g.querySelector("summary");
  sum.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  await sleep(reduced ? 50 : 500);
  const sr = sum.getBoundingClientRect();
  await hop(sr.right - bw() * 1.05, sr.top + sr.height / 2 - bh() * 0.55, 520, 60);
  face(true); pose("idle", "point"); mood(null);
  sum.classList.add("pointed"); sfx.pop();
  const genre = sum.firstChild.textContent.trim();
  await speak("<p>" + esc(pick(["Something from " + genre + ", I think.", genre + ". Trust me on this.", "We're doing " + genre + " today."])) + "</p>", null, 1600);
  /* Then at one record in it */
  const li = goalLi || pick([...g.querySelectorAll(".rows li")]);
  li.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  await sleep(reduced ? 50 : 450);
  sum.classList.remove("pointed");
  const rr = li.getBoundingClientRect();
  await hop(rr.right - bw() * 0.95, rr.top + rr.height / 2 - bh() * 0.62, 420, 40);
  face(true); pose("idle", "point");
  await sleep(350);
  return pickUp(api.recordById(li.querySelector("[data-open]").dataset.open), () => listPick(false), "Nah, think again", { el: li, wag: true });
}

/* ---------- Wiring ---------- */
sticker.addEventListener("click", async () => {
  if (B.out || B.busy) return;
  B.busy = true;
  await routine(async () => { await peelOff(); await menu(); });
});
body.addEventListener("click", () => {
  /* Tapping him while he's just standing about brings the menu back. */
  if (B.out && !sayResolve && buddy.classList.contains("idle") && !B.busy) routine(menu);
});
/* Dock the sticker in the bottom corner once the header scrolls away. */
function updateDock() {
  if (B.out) return;
  const r = slot.getBoundingClientRect();
  /* Only while the header is in the page (it's hidden in nothing), and scrolled past */
  const away = r.height > 0 && r.bottom < 40;
  if (away !== sticker.classList.contains("docked")) sticker.classList.toggle("docked", away);
}
addEventListener("scroll", updateDock, { passive: true });
updateDock();

/* =================== Genres, as Discogs names them =================== */
function genreOf(r) {
  const g = (r.genres && r.genres[0]) || "";
  return g.startsWith("Folk") ? "Folk" : g;
}
/* A style with its own line or dance (Shoegaze, say) wins over the broad genre. */
function styleKey(r) { return (r.styles || []).find((x) => LINES[x] || MOVES_FOR[x]); }

/* =================== Hooking up to the app =================== */
export function initBuddy(a) {
  api = a;
  sound.on = !!api.soundOn();
}
/* Called when the sound setting changes elsewhere (Settings). */
export function setBuddySound(on) {
  sound.on = !!on;
  if (on) unlockAudio(); else { stopBeat(); if (silentEl) silentEl.pause(); }
}
/* Shared with feel.js, so the sleeve and needle sounds use the same audio (and the same switch). */
export function sharedAudio() { const c = audio(); return c ? { ctx: c, out: sound.out, noise: sound.noise } : null; }
export function isSoundOn() { return sound.on; }
export { lineFor, genreOf };
