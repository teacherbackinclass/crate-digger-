/* The now-playing sleeve. While a record is on and you've left the turntable ("Leave it playing"), its
   sleeve stands propped up, like the little stand by a real deck: on the end of the Rack's ledge when the
   Rack is showing, otherwise in the bottom corner of the screen. The record peeks out of the top and turns,
   with the side and track underneath and a thin line for how far through the side you are. When a side
   ends the sleeve gives a little nudge and says so. Tap it to go back to the turntable; ✕ lifts the needle.
   Meanwhile that record's slot on the Rack stands empty, since its sleeve is out. */
import { listen } from "./listen.js";

let api = null, timer = 0;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const css = (s) => String(s).replace(/["\\\n]/g, (c) => "\\" + c);

const el = document.createElement("div");
el.className = "np";
el.hidden = true;
el.innerHTML =
  '<button class="np-stand" type="button">' +
  '<span class="np-disc" aria-hidden="true"><span class="np-spin"><span class="np-lbl"></span></span></span>' +
  '<span class="np-sleeve" aria-hidden="true"></span>' +
  '<span class="np-lip" aria-hidden="true"></span>' +
  '<span class="np-tag" aria-hidden="true">Now playing</span>' +
  '</button>' +
  '<span class="np-meta" aria-hidden="true"><em class="np-k">Now playing</em><b></b><span></span><i class="np-bar"><i></i></i></span>' +
  '<button class="np-x" type="button" aria-label="Lift the needle">✕</button>';
document.body.appendChild(el);
const stand = el.querySelector(".np-stand"), sleeve = el.querySelector(".np-sleeve"), lbl = el.querySelector(".np-lbl");
const tag = el.querySelector(".np-tag"), kick = el.querySelector(".np-k"), metaB = el.querySelector(".np-meta b"), metaS = el.querySelector(".np-meta span"), bar = el.querySelector(".np-bar i");

stand.addEventListener("click", (e) => { e.stopPropagation(); listen.resume(); });
el.querySelector(".np-x").addEventListener("click", (e) => { e.stopPropagation(); listen.close(); });
/* Taps here aren't swipes on the shelf behind */
el.addEventListener("pointerdown", (e) => e.stopPropagation());

let shownFor = "", lastPhase = "";
function place() {
  const onShelf = api.onRack();
  const home = onShelf ? api.stage : document.body;
  if (el.parentNode !== home) home.appendChild(el);
  el.classList.toggle("on-shelf", onShelf);
  el.classList.toggle("floating", !onShelf);
  el.classList.toggle("ld", api.lightsOn());
}
function paint() {
  const s = listen.status();
  if (!s || !s.away) { hide(); return; }
  place();
  if (shownFor !== s.r.id) {
    shownFor = s.r.id;
    const bg = s.front ? 'url("' + css(s.front) + '")' : "none";
    sleeve.style.backgroundImage = bg;
    lbl.style.backgroundImage = bg;
    el.style.setProperty("--hue", api.hue(s.r));
    el.style.setProperty("--vc", s.r.vinylColor || "#120818");
    el.style.setProperty("--rev", (s.rev || 1.8).toFixed(3) + "s");
    metaB.textContent = s.r.title || "Untitled";
  }
  const ended = s.phase === "runout";
  el.classList.toggle("ended", ended);
  el.classList.toggle("spinning", s.phase === "play" || s.phase === "cue");
  if (ended && lastPhase !== "runout") { el.classList.remove("nudge"); void el.offsetWidth; el.classList.add("nudge"); }
  lastPhase = s.phase;
  tag.textContent = kick.textContent = ended ? (s.last ? "All done" : "Flip it") : "Now playing";
  metaS.textContent = ended ? (s.last ? "End of the record" : "Side " + s.side + " is done. Side " + s.next + " next")
    : "Side " + s.side + (s.track ? " · " + s.track : "");
  bar.style.width = (s.frac * 100).toFixed(1) + "%";
  stand.setAttribute("aria-label", (ended ? (s.last ? "Finished: " : "Side " + s.side + " finished: ") : "Now playing: ") + api.artist(s.r) + ", " + (s.r.title || "") + ". Tap to go back to the turntable.");
  el.hidden = false;
}
function hide() {
  if (!el.hidden) el.hidden = true;
  shownFor = ""; lastPhase = "";
  clearInterval(timer); timer = 0;
}

/* Called whenever Listening mode changes (opened, put away, side ended, closed). */
function changed() {
  const s = listen.status();
  if (s && s.away) {
    paint();
    if (!timer) timer = setInterval(paint, 1000);
  } else hide();
  api.refreshShelf && api.refreshShelf();
}

export function initNowPlaying(a) { api = a; }
export const nowPlaying = { changed, place: () => { if (!el.hidden) place(); } };
