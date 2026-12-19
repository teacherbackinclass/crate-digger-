/* Living-room lighting: the light in the room follows the hour and the weather outside.
   Only in Lights Down (and the rooms that open from it: the whole wall, Spindle's listening room,
   the turntable). Warm lamp glow by the chair at night, daylight through a window on the wall by day,
   gray light with rain running down the glass when it's wet out. Kept faint, so the records stay the point.
   Uses the town from Settings (js/weather.js) and the phone's clock. Nothing new leaves the phone. */

let api = null;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

document.body.insertAdjacentHTML("beforeend",
  /* Two layers, each blended straight onto the room: one that tints and darkens, one that adds light */
  '<div class="lt lt-shade" aria-hidden="true"></div>' +
  '<div class="lt lt-light" id="lt-light" aria-hidden="true">' +
  '<div class="lt-win"><div class="lt-pane"></div><div class="lt-wet"></div></div>' +
  '<div class="lt-lamp"></div><div class="lt-haze"></div><div class="lt-flash"></div>' +
  "</div>");
const room = document.getElementById("lt-light");
const wet = room.querySelector(".lt-wet"), flash = room.querySelector(".lt-flash");

/* The window's full light falls on the wall behind the records, never across their covers: a copy of the window
   sits just above each room's own background (the Rack/Stack stage, the page behind Covers and List, the whole wall)
   and under the sleeves. The overlay on top keeps only a faint glare, so the art keeps its color. */
const BACK = '<div class="lt-win"><div class="lt-pane"></div><div class="lt-wet"></div></div>';
const backs = [];
function placeBacks() {
  const homes = [[document.getElementById("shelf"), "lt-back lt-back-in"], [document.getElementById("ld-wall"), "lt-back lt-back-fixed"], [document.body, "lt-back lt-back-fixed lt-back-page"]];
  for (const [home, cls] of homes) {
    if (!home || home.querySelector(":scope > .lt-back")) continue;
    const d = document.createElement("div");
    d.className = cls; d.setAttribute("aria-hidden", "true"); d.innerHTML = BACK;
    home.prepend(d); backs.push(d.querySelector(".lt-wet"));
  }
}

const st = { on: true, force: null, time: "", sky: "", timer: 0, bolt: 0, lastWeather: 0 };

/* ---------- What time of day it is, for the light ---------- */
/* With the town's sunrise and sunset when we have them, otherwise ordinary hours. */
export function phaseOf(min, w) {
  const sr = (w && w.sunrise != null) ? w.sunrise : 7 * 60, ss = (w && w.sunset != null) ? w.sunset : 18 * 60;
  if (min < sr - 60) return "late";
  if (min < sr + 50) return "dawn";
  if (min < ss - 70) return "day";
  if (min < ss + 20) return "golden";
  if (min < 22 * 60) return "evening";
  return "night";
}
const SKIES = ["clear", "partly", "cloudy", "rain", "storm", "snow", "fog"];
const TIME_WORD = { late: "small hours", dawn: "early morning", day: "daytime", golden: "golden hour", evening: "evening", night: "night" };
const SKY_WORD = { clear: "Clear", partly: "Bright", cloudy: "Gray", rain: "Rainy", storm: "Stormy", snow: "Snowy", fog: "Foggy" };

function current() {
  if (st.force) return st.force;
  const now = new Date(), w = api && api.weather();
  return { time: phaseOf(now.getHours() * 60 + now.getMinutes(), w), sky: (w && SKIES.includes(w.kind)) ? w.kind : "clear" };
}
/* Is the lamp by the chair on? After dark always; at the edges of the day if it's dull out; by day only in a storm. */
function lampOn(s) {
  if (s.time === "evening" || s.time === "night" || s.time === "late") return true;
  if (s.time === "day") return s.sky === "storm";
  return s.sky !== "clear" && s.sky !== "partly";
}
/* "Rainy evening, lamp on" */
export function describeLight(s = current()) {
  const lamp = lampOn(s);
  const t = TIME_WORD[s.time];
  return (s.sky === "clear" && (s.time === "night" || s.time === "late") ? "Quiet " : SKY_WORD[s.sky] + " ") + t + (lamp ? ", lamp on" : "");
}

/* What Spindle says about the light when the lights go down (nothing on an ordinary clear day) */
const REMARK = {
  rain: ["Rain on the glass. Lamp's on. Good.", "Raining. The records don't mind.", "Wet out. Nowhere to be."],
  storm: ["Thunder somewhere. Turn it up a little.", "Storm's going. We're fine in here."],
  snow: ["Snowing. Nobody's going anywhere. Perfect.", "Snow light. Everything looks quieter."],
  fog: ["Foggy out. The room got smaller. I like it.", "Can't see the street. Don't need to."],
  golden: ["Sun's low. Ten good minutes of light.", "Golden hour. Pick something warm."],
  dawn: ["Early light. Something gentle.", "Barely morning. Go easy."],
  evening: ["Lamp's on. Evening officially started.", "Blue out the window, lamp on in here. Good."],
  night: ["Just the lamp. Right amount of light.", "Lamp's on, street's quiet."],
  late: ["Small hours. One lamp, low volume.", "Late. Just us and the lamp."]
};
export function remark(s = current()) {
  const pool = REMARK[s.sky] || (s.time === "day" ? null : REMARK[s.time]);
  return pool ? pool[Math.floor(Math.random() * pool.length)] : "";
}

/* ---------- Drawing it ---------- */
function rnd(a, b) { return a + Math.random() * (b - a); }
/* Drops on the glass: each one sits, swells, then runs down and leaves a short trail */
function drops(n) {
  let h = "";
  for (let i = 0; i < n; i++) {
    const s = rnd(6, 16).toFixed(1);
    h += '<i style="left:' + rnd(2, 96).toFixed(1) + "%;top:" + rnd(-8, 70).toFixed(1) + "%;--s:" + s + "px;--d:" + rnd(3.5, 9).toFixed(2) + "s;animation-delay:" + rnd(-9, 0).toFixed(2) + 's"></i>';
  }
  return h;
}
/* Snow drifting past outside: just soft dots in the window light */
function flakes(n) {
  let h = "";
  for (let i = 0; i < n; i++) {
    h += '<b style="left:' + rnd(0, 100).toFixed(1) + "%;--s:" + rnd(3, 7).toFixed(1) + "px;--d:" + rnd(7, 14).toFixed(2) + "s;--x:" + rnd(-24, 24).toFixed(0) + "px;animation-delay:" + rnd(-14, 0).toFixed(2) + 's"></b>';
  }
  return h;
}

function apply() {
  const s = current();
  const b = document.body;
  placeBacks();
  b.classList.toggle("lt-on", st.on);
  if (s.time === st.time && s.sky === st.sky) return;
  st.time = s.time; st.sky = s.sky;
  b.dataset.ltTime = s.time; b.dataset.ltSky = s.sky; b.dataset.ltLamp = lampOn(s) ? "on" : "off";
  wet.innerHTML = s.sky === "rain" ? drops(26) : s.sky === "storm" ? drops(38) : s.sky === "snow" ? flakes(30) : "";
  for (const w of backs) w.innerHTML = wet.innerHTML;
  clearTimeout(st.bolt);
  if (s.sky === "storm" && !reduced) thunder();
}
/* Now and then, far off: the window goes white for a blink or two */
function thunder() {
  st.bolt = setTimeout(() => {
    if (st.sky !== "storm") return;
    if (st.on && document.body.classList.contains("lights-down")) {
      flash.classList.remove("go"); void flash.offsetWidth; flash.classList.add("go");
    }
    thunder();
  }, rnd(9000, 24000));
}

/* The weather's checked again every 15 minutes while the lights are down; the clock every minute. */
function tick() {
  clearTimeout(st.timer);
  if (document.body.classList.contains("lights-down") && api && api.refreshWeather && Date.now() - st.lastWeather > 15 * 60 * 1000) {
    st.lastWeather = Date.now();
    api.refreshWeather().then(apply, () => {});
  }
  apply();
  st.timer = setTimeout(tick, 60 * 1000);
}

/* ---------- Hooking up ---------- */
export async function initLighting(a) {
  api = a;
  st.on = await api.getMeta("roomLight", true);
  st.lastWeather = Date.now(); /* the app has just checked it */
  tick();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
}
export const lighting = {
  get on() { return st.on; },
  toggle() { st.on = !st.on; api.setMeta("roomLight", st.on); apply(); return st.on; },
  describe: () => describeLight(),
  remark: () => (st.on ? remark() : ""),
  scene: () => current(),
  /* For trying it out: { time, sky } holds a scene, null goes back to the real clock and weather. */
  hold(scene) { st.force = scene; st.time = ""; apply(); },
  refresh() { st.time = ""; apply(); }
};
