/* Dust: records that haven't been played in a while gather dust, and you wipe it off.
   - A record starts collecting dust a month after it was last played, cleaned or added, and keeps
     gathering it for about eight months, from a light film to properly furry.
   - Every view shows it on the sleeve (and on the spine in the Rack), drawn over the art.
   - Pull a dusty record out (or open it) and rub the front of the sleeve with your finger to clean it.
     Playing a record cleans it too, since you'd never put on a dusty one.
   Nothing new is stored except r.dustedAt, the last time you wiped it. */
import { feel } from "./feel.js";

const DAY = 86400000;
export const DUST_AFTER = 30;   /* days before any dust shows */
export const DUST_FULL = 240;   /* days until it's as thick as it gets */
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Preview builds can move the dust clock forward to try it out. */
export const dustClock = { skewDays: 0 };
const now = () => Date.now() + dustClock.skewDays * DAY;
const t = (iso) => { const v = iso ? new Date(iso).getTime() : 0; return isNaN(v) ? 0 : v; };

/* Days since the record last had attention (played, wiped or added). */
export function idleDays(r) {
  const since = Math.max(t(r.lastPlayed), t(r.dustedAt), t(r.addedAt));
  return since ? (now() - since) / DAY : 0;
}
/* 0 = clean, otherwise 0.2 (a light film) up to 1 (thick with it). */
export function dustOf(r) {
  if (!r) return 0;
  const d = idleDays(r);
  if (d < DUST_AFTER) return 0;
  return Math.min(1, 0.2 + 0.8 * (d - DUST_AFTER) / (DUST_FULL - DUST_AFTER));
}
export function dustWords(r) {
  const d = dustOf(r);
  if (!d) return "";
  return d < 0.45 ? "A light film" : d < 0.8 ? "Dusty" : "Thick with it";
}
/* The layer drawn over a sleeve's art, or "" when it's clean. */
export function dustLayer(r) {
  const d = dustOf(r);
  return d ? '<i class="dust" aria-hidden="true" style="--dust:' + d.toFixed(2) + '"></i>' : "";
}

/* ---------- The dust texture ----------
   Drawn once on a canvas and shared by every sleeve through a CSS variable: fine grains, a few bigger
   specks and the odd fibre, all in a pale grey-cream so it reads as dust on dark and bright covers. */
function speckle(size, n, fibres) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  for (let i = 0; i < n; i++) {
    const r = Math.random() < 0.9 ? 0.4 + Math.random() * 0.8 : 1.2 + Math.random() * 1.6;
    g.fillStyle = "rgba(" + (225 + Math.random() * 25 | 0) + "," + (215 + Math.random() * 25 | 0) + "," + (195 + Math.random() * 25 | 0) + "," + (0.35 + Math.random() * 0.5).toFixed(2) + ")";
    g.beginPath(); g.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2); g.fill();
  }
  g.lineCap = "round";
  for (let i = 0; i < fibres; i++) {
    const x = Math.random() * size, y = Math.random() * size, a = Math.random() * Math.PI * 2, l = 6 + Math.random() * 14;
    g.strokeStyle = "rgba(235,225,205," + (0.35 + Math.random() * 0.3).toFixed(2) + ")";
    g.lineWidth = 0.6 + Math.random() * 0.5;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a + 0.8) * l * 0.6, y + Math.sin(a + 0.8) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return c;
}
try {
  const url = speckle(180, 520, 7).toDataURL("image/png");
  document.documentElement.style.setProperty("--dust-img", 'url("' + url + '")');
} catch (e) { /* no canvas: the plain film still shows */ }

/* ---------- Wiping ----------
   Puts a canvas of dust over the front of the sleeve inside `root` (the inspect stage used when a record
   is pulled out or opened). Rubbing it erases the dust under your finger; once most of it is gone the
   rest blows away and onClean() saves it. A tap without rubbing still turns the sleeve as before. */
export function attachWipe(root, r, onClean) {
  const d = dustOf(r);
  const art = root && root.querySelector(".insp-face.front .art");
  if (!d || !art || art.querySelector(".dust-wipe")) return;
  const W = 240, cv = document.createElement("canvas");
  cv.className = "dust-wipe";
  cv.width = cv.height = W;
  cv.setAttribute("aria-hidden", "true");
  const g = cv.getContext("2d");
  /* the film */
  g.fillStyle = "rgba(214,204,186," + (0.22 + d * 0.38).toFixed(2) + ")";
  g.fillRect(0, 0, W, W);
  /* the grain, denser the longer it's sat */
  const tex = speckle(W, Math.round(500 + d * 1500), Math.round(4 + d * 16));
  g.globalAlpha = 0.55 + d * 0.45;
  g.drawImage(tex, 0, 0);
  g.globalAlpha = 1;
  art.appendChild(cv);
  art.classList.add("wiping");

  const N = 12, cells = new Uint8Array(N * N);
  let cleared = 0, done = false, wiping = null, moved = false;
  const brush = W * 0.11;
  function rub(x, y) {
    g.globalCompositeOperation = "destination-out";
    const grad = g.createRadialGradient(x, y, 0, x, y, brush);
    grad.addColorStop(0, "rgba(0,0,0,.9)");
    grad.addColorStop(0.6, "rgba(0,0,0,.45)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, brush, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = "source-over";
    /* count the cells the brush has passed over (twice over counts as clean) */
    const cs = W / N, rr = brush * 0.8;
    for (let cy = Math.max(0, Math.floor((y - rr) / cs)); cy <= Math.min(N - 1, Math.floor((y + rr) / cs)); cy++) {
      for (let cx = Math.max(0, Math.floor((x - rr) / cs)); cx <= Math.min(N - 1, Math.floor((x + rr) / cs)); cx++) {
        const k = cy * N + cx;
        if (Math.hypot((cx + 0.5) * cs - x, (cy + 0.5) * cs - y) > rr || cells[k] >= 2) continue;
        if (++cells[k] === 2) cleared++;
      }
    }
    if (!done && cleared / (N * N) > 0.62) finish();
  }
  function point(e) {
    const b = cv.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * W];
  }
  function line(a, b) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (brush * 0.35)));
    for (let i = 1; i <= steps; i++) rub(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps);
  }
  cv.addEventListener("pointerdown", (e) => {
    if (done || e.button > 0) return;
    /* Only the front face gets wiped: once the sleeve is turned or the record is out, a tap is a tap. */
    const box = cv.closest(".inspect");
    if (box && box.dataset.state !== "0") return;
    wiping = { id: e.pointerId, last: point(e), start: point(e) };
    moved = false;
    e.stopPropagation(); /* the shelf behind doesn't start a swipe */
  });
  cv.addEventListener("pointermove", (e) => {
    if (!wiping || e.pointerId !== wiping.id) return;
    const p = point(e);
    if (!moved && Math.hypot(p[0] - wiping.start[0], p[1] - wiping.start[1]) < 5) return;
    if (!moved) { moved = true; try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
    e.preventDefault();
    line(wiping.last, p);
    wiping.last = p;
    feel.wipe();
  });
  const end = (e) => { if (wiping && e.pointerId === wiping.id) wiping = null; };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);
  /* A rub isn't a tap: don't let it turn the sleeve over. */
  cv.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } });

  function finish() {
    done = true; wiping = null;
    feel.clean();
    /* the last of it lifts off in a little puff */
    const puff = document.createElement("span");
    puff.className = "dust-puff";
    puff.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 14; i++) {
      const s = document.createElement("i");
      s.style.cssText = "--x:" + (Math.random() * 100).toFixed(0) + "%;--y:" + (Math.random() * 100).toFixed(0) + "%;--dx:" + ((Math.random() - 0.5) * 90).toFixed(0) + "px;--dy:" + (-20 - Math.random() * 70).toFixed(0) + "px;--d:" + (Math.random() * 0.25).toFixed(2) + "s";
      puff.appendChild(s);
    }
    art.appendChild(puff);
    cv.classList.add("gone");
    const layer = art.querySelector(".dust");
    if (layer) layer.classList.add("gone");
    setTimeout(() => { cv.remove(); puff.remove(); if (layer) layer.remove(); art.classList.remove("wiping"); }, reduced ? 50 : 900);
    onClean && onClean(r);
  }
}

/* What to say under the sleeve: an invitation while it's dusty, a small word once it's clean. */
export function wipeHint(r) {
  const d = dustOf(r);
  if (!d) return "";
  const days = Math.round(idleDays(r));
  const span = days >= 60 ? Math.round(days / 30) + " months" : days + " days";
  return d < 0.45 ? "A light film after " + span + ". Rub the sleeve to wipe it."
    : d < 0.8 ? "Dusty. " + span + " on the shelf. Rub the sleeve clean."
      : "Thick with dust after " + span + ". Give it a proper wipe.";
}
const CLEAN = ["Clean. Like it just came home.", "That's better. It can breathe again.", "Dust off. Ready when you are."];
export const cleanLine = () => CLEAN[Math.floor(Math.random() * CLEAN.length)];
