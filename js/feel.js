/* Feel and sound: the small physical bits that make the app feel like handling records.
   - A light haptic tick as each record passes the middle of the Rack or Stack.
   - A soft sleeve sound when a record is pulled out.
   - The needle: a thump as it lands, crackle in the lead-in groove, and the tick of the run-out groove.
   All of it is synthesized (no sound files) and sits behind the same "Sounds & feel" switch as Spindle's
   scratches and bloops, so one switch quiets the lot.

   Haptics: Android browsers have navigator.vibrate. iPhone Safari doesn't, but since iOS 18 tapping an
   <input type="checkbox" switch> gives the system's own light tick, so on iPhone we tap a hidden one. */
import { sharedAudio, isSoundOn } from "./buddy.js";

/* ---------- Haptics ---------- */
let sw = null, lastTick = 0, lastWipe = 0;
function iosTick() {
  if (!sw) {
    sw = document.createElement("label");
    sw.setAttribute("aria-hidden", "true");
    sw.style.cssText = "position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden";
    const box = document.createElement("input");
    box.type = "checkbox"; box.setAttribute("switch", ""); box.tabIndex = -1;
    sw.appendChild(box);
    /* Keep these taps to ourselves, so nothing else on the page thinks you tapped. */
    sw.addEventListener("click", (e) => e.stopPropagation());
    box.addEventListener("click", (e) => e.stopPropagation());
    document.body.appendChild(sw);
  }
  sw.click();
}
function buzz(ms) {
  if (!isSoundOn()) return;
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
    else iosTick();
  } catch (e) { /* no haptics here */ }
}

/* ---------- Sound helpers ---------- */
function env(g, t, peak, a, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function noise(A, t, dur, type, f0, f1, peak, a = 0.01, q = 0.8) {
  const s = A.ctx.createBufferSource(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain();
  s.buffer = A.noise; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, a, dur); s.connect(f).connect(g).connect(A.out); s.start(t, Math.random()); s.stop(t + a + dur + 0.05);
}
function thump(A, t, f0, f1, dur, peak) {
  const o = A.ctx.createOscillator(), g = A.ctx.createGain();
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.004, dur); o.connect(g).connect(A.out); o.start(t); o.stop(t + dur + 0.05);
}
/* One dust pop: a few milliseconds of bright noise */
function pop(A, t, peak) { noise(A, t, 0.004 + Math.random() * 0.01, "highpass", 1800 + Math.random() * 3000, 1500, peak, 0.001, 0.5); }

/* ---------- The crackle bed while a record spins ----------
   It plays in the lead-in groove for a few seconds, then fades out so your real record has the room,
   and comes back briefly in the run-out. */
const bed = { gain: null, src: null, timer: 0, level: 0 };
function startBed(level) {
  const A = sharedAudio(); if (!A) return;
  if (!bed.gain) {
    bed.gain = A.ctx.createGain(); bed.gain.gain.value = 0.0001;
    const lp = A.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520;
    bed.src = A.ctx.createBufferSource(); bed.src.buffer = A.noise; bed.src.loop = true;
    bed.src.connect(lp).connect(bed.gain).connect(A.out); bed.src.start();
  }
  setBed(level);
  clearInterval(bed.timer);
  /* Pops are scheduled a little ahead in small batches, so a busy page doesn't make them clump. */
  bed.timer = setInterval(() => {
    const B = sharedAudio(); if (!B || !bed.level) return;
    const now = B.ctx.currentTime, n = Math.round(1 + Math.random() * 4 * bed.level * 3);
    for (let i = 0; i < n; i++) pop(B, now + Math.random() * 0.2, (0.03 + Math.random() * 0.12) * Math.min(1, bed.level * 2.5) * (Math.random() < 0.08 ? 3 : 1));
  }, 200);
}
function setBed(level) {
  bed.level = level;
  const A = sharedAudio(); if (!A || !bed.gain) return;
  const t = A.ctx.currentTime;
  bed.gain.gain.cancelScheduledValues(t);
  bed.gain.gain.setTargetAtTime(Math.max(0.0001, level * 0.09), t, 0.6);
}
/* fade: seconds to fade out over (a quick cut when the needle lifts) */
function stopBed(fade = 0.25) {
  clearInterval(bed.timer); bed.timer = 0; bed.level = 0;
  const A = sharedAudio();
  if (bed.gain && A) {
    const g = bed.gain, s = bed.src, t = A.ctx.currentTime;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + fade);
    setTimeout(() => { try { s.stop(); } catch (e) { /* already stopped */ } g.disconnect(); }, fade * 1000 + 200);
  }
  bed.gain = null; bed.src = null;
}

export const feel = {
  /* A record passing the middle of the Rack or Stack. Throttled so a fast fling is a purr, not a buzz. */
  tick() {
    const now = performance.now();
    if (now - lastTick < 55) return;
    lastTick = now;
    buzz(6);
  },
  /* A sleeve sliding out of the shelf: soft paper-on-paper, a breath of air at the end. */
  sleeve() {
    buzz(10);
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    noise(A, t, 0.34, "bandpass", 700, 2200, 0.16, 0.09, 0.7);
    noise(A, t + 0.05, 0.3, "highpass", 3500, 6500, 0.05, 0.08, 0.5);
    noise(A, t + 0.3, 0.14, "lowpass", 900, 300, 0.07, 0.02, 0.6);
  },
  /* The record settling onto the platter */
  land() {
    buzz(14);
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    thump(A, t, 120, 55, 0.16, 0.22);
    noise(A, t, 0.08, "lowpass", 900, 200, 0.12, 0.004);
  },
  /* The needle meeting the groove: a soft thump through the speakers, then the lead-in crackle. */
  needleDown() {
    buzz(18);
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    thump(A, t, 70, 38, 0.32, 0.4);
    noise(A, t, 0.05, "bandpass", 2500, 1200, 0.18, 0.002, 1.2);
    for (let i = 0; i < 6; i++) pop(A, t + 0.05 + Math.random() * 0.5, 0.1 + Math.random() * 0.12);
    startBed(0.6);
  },
  /* After the lead-in, the crackle fades away so your record has the room to itself. */
  settle() { if (bed.gain) stopBed(1.6); },
  /* The run-out groove: a soft tick every turn of the platter, crackle back up. */
  runout() { startBed(0.35); },
  runoutTick() {
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    thump(A, t, 160, 70, 0.07, 0.16);
    noise(A, t, 0.03, "bandpass", 1800, 900, 0.12, 0.002, 1);
  },
  /* Needle up: a little lift scrape and silence */
  needleUp() {
    buzz(8);
    const A = sharedAudio();
    if (A) { const t = A.ctx.currentTime; noise(A, t, 0.07, "bandpass", 1400, 3200, 0.1, 0.003, 1.4); }
    stopBed();
  },
  /* A thumb wiping dust off a sleeve: a dry little brush of paper, throttled so a rub is a soft hiss. */
  wipe() {
    const now = performance.now();
    if (now - lastWipe < 90) return;
    lastWipe = now;
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    noise(A, t, 0.11, "bandpass", 2600 + Math.random() * 1400, 1800, 0.05, 0.02, 0.9);
  },
  /* The last of the dust blown off: a breath of air and a small tick. */
  clean() {
    buzz(12);
    const A = sharedAudio(); if (!A) return;
    const t = A.ctx.currentTime;
    noise(A, t, 0.32, "lowpass", 1800, 500, 0.09, 0.03, 0.6);
    noise(A, t + 0.02, 0.22, "highpass", 4200, 7000, 0.035, 0.04, 0.5);
  },
  stop: stopBed
};
