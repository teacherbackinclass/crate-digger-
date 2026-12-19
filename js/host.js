/* Spindle Host mode: the Curator's Route.
   Spindle gets out of his armchair and hosts a short tour of the Rack in Lights Down. Instead of
   alphabetical or random, he picks a three-record arc (a warm up, a detour, a closer), walks along the
   top of the rack from one record to the next while the rack pans under him, pulls each one out and
   reads you a few lines of liner notes. Keep it or swap it. Nothing plays during the walk: once all three
   are kept he takes you to his listening room, puts them on a stand in order and plays them there.
   Everything about the app goes through `api`, handed over by app.js. Lighting and outfits come later. */

import { feel } from "./feel.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

let api = null;
const st = { on: false, gen: 0, kept: [], stop: -1, last: new Set(), listening: false, inRoom: false, at: 0, done: new Set() };
class Ended extends Error {}

/* ---------- The pieces, added once at the end of the page ---------- */
document.body.insertAdjacentHTML("beforeend",
  '<div class="buddy hs-walker" id="hs-walker" hidden><div class="buddy-shadow"></div><div class="buddy-flip"><div class="buddy-body" id="hs-body"></div></div></div>' +
  '<div class="hs-room" id="hs-room" aria-label="Spindle\'s listening room" hidden></div>' +
  '<div class="hs-note" id="hs-note" role="dialog" aria-live="polite" aria-label="Curator\'s Route" hidden></div>');
const $ = (id) => document.getElementById(id);
const walker = $("hs-walker"), wbody = $("hs-body"), note = $("hs-note"), room = $("hs-room");

/* ---------- Abort: the ✕ or Lights up ends the tour from anywhere ---------- */
function alive(g) { if (!st.on || g !== st.gen) throw new Ended(); }
const sleep = (ms, g) => new Promise((r) => setTimeout(r, reduced ? Math.min(ms, 60) : ms)).then(() => alive(g));

/* ---------- Spindle on his feet: the same body, poses and moves as the buddy ---------- */
const W = { x: 0, y: 0 };
const bw = () => walker.offsetWidth || 80;
const bh = () => bw() * 140 / 120;
function place(x, y) { W.x = x; W.y = y; walker.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)"; }
function face(left) { walker.classList.toggle("left", left); }
function mood(m) { walker.classList.remove("happy", "think", "sad", "look-down"); if (m) walker.classList.add(m); }
function pose(...cls) {
  walker.classList.remove("idle", "run", "air", "crouch", "skid", "pop", "stick", "point", "walk");
  for (const c of cls) if (c) walker.classList.add(c);
}
function travel(ms, g, pathFn, onFrame) {
  return new Promise((res) => {
    if (reduced) ms = 1;
    const t0 = performance.now();
    (function f(now) {
      if (!st.on || g !== st.gen) { res(); return; }
      const t = Math.min(1, (now - t0) / ms);
      const p = pathFn(t); place(p.x, p.y);
      if (onFrame) onFrame(t);
      if (t < 1) requestAnimationFrame(f); else res();
    })(t0);
  }).then(() => alive(g));
}
function hop(x, y, g, ms = 520, h = 60) {
  const x0 = W.x, y0 = W.y;
  face(x < x0 - 2);
  pose("air");
  return travel(ms, g, (t) => { const e = ease(t); return { x: x0 + (x - x0) * e, y: y0 + (y - y0) * e - Math.sin(Math.PI * t) * h }; })
    .then(() => { pose("crouch"); return sleep(110, g); });
}

/* The top edge of whichever record is under x, so his feet follow the arc of the rack. */
function rackTopAt(x) {
  let best = null, bd = Infinity;
  api.stage.querySelectorAll(".rk:not([hidden])").forEach((el) => {
    const r = el.getBoundingClientRect();
    const d = Math.abs((r.left + r.right) / 2 - x);
    if (d < bd && r.width > 0) { bd = d; best = r; }
  });
  const sr = api.stage.getBoundingClientRect();
  return Math.max(sr.top + 60, best ? best.top : sr.top + sr.height * 0.3);
}
let surfY = null;
function onRack(x, snap) {
  const target = rackTopAt(x + bw() / 2) - bh() * 0.93;
  surfY = surfY == null || snap ? target : surfY + (target - surfY) * 0.25;
  return surfY;
}
const midX = () => innerWidth / 2 - bw() / 2;

/* ---------- Picking the route ---------- */
/* How hard a record pushes, 1 (hushed) to 5 (loud), from its style or genre. A rough ear, not a science. */
const ENERGY_G = { "Jazz": 2.4, "Folk": 2, "Classical": 1.5, "Blues": 2.3, "Funk / Soul": 3.2, "Latin": 3.6, "Reggae": 2.8, "Pop": 3, "Rock": 3.8, "Electronic": 3.2, "Hip Hop": 3.2, "Stage & Screen": 2.2 };
const ENERGY_S = {
  "Ambient": 1, "Slowcore": 1.2, "Cool Jazz": 1.6, "Bossa Nova": 1.6, "Bolero": 1.6, "Downtempo": 1.6, "Folk": 1.8, "Indie Folk": 1.8, "Vocal": 2,
  "Soft Rock": 2.1, "Dream Pop": 2.1, "Trip Hop": 2.2, "Country": 2.5, "Soul": 2.6, "Conscious": 2.6, "Indie Pop": 2.6, "Son": 3, "Synth-pop": 3,
  "Shoegaze": 3, "Hard Bop": 3, "Soul-Jazz": 3, "Rhythm & Blues": 3, "Girl Group": 3, "Boom Bap": 3.1, "Indie Rock": 3.2, "Psychedelic Rock": 3.4,
  "Post-Punk": 3.5, "New Wave": 3.5, "Swing": 3.5, "Cumbia": 3.5, "Funk": 4, "Disco": 4, "Salsa": 4, "Electro": 4, "Garage Rock": 4.1,
  "Hard Rock": 4.5, "Techno": 4.5, "Noise": 5, "Heavy Metal": 5
};
const gKey = (g) => (g && g.startsWith("Folk") ? "Folk" : g || "");
const genre = (r) => gKey((r.genres || [])[0]);
const styleOf = (r) => (r.styles || [])[0] || "";
const yearOf = (r) => { const y = parseInt(r.year, 10); return y > 1800 ? y : 0; };
function energy(r) {
  for (const s of r.styles || []) if (ENERGY_S[s] != null) return ENERGY_S[s];
  return ENERGY_G[genre(r)] != null ? ENERGY_G[genre(r)] : 3;
}
const daysSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 864e5 : Infinity);
/* The best few by score, then one of them at random, so the same crate gives a different route next time. */
function choose(pool, score) {
  const ranked = pool.map((r) => ({ r, s: score(r) + Math.random() * 1.2 })).sort((a, b) => b.s - a.s);
  return ranked.length ? pick(ranked.slice(0, Math.min(3, ranked.length))).r : null;
}
/* One stop at a time, so a swap only redoes that stop and the next ones follow from what you kept.
   `kept` is the stops already chosen; `no` holds records you swapped away from this stop. */
function pickFor(i, kept, list, no) {
  const pos = new Map(list.map((r, k) => [r, k]));
  const fresh = (r) => (st.last.has(r.id) ? -4 : 0);
  const hour = new Date().getHours(), late = hour >= 21 || hour < 5;
  const taken = (r) => kept.some((k) => k.r === r);
  let pool = list.filter((r) => r.title && !no.has(r.id) && !taken(r) && !kept.some((k) => k.r.artist === r.artist));
  if (!pool.length) pool = list.filter((r) => !no.has(r.id) && !taken(r));
  if (!pool.length) return null;
  const warm = kept[0] && kept[0].r, detour = kept[1] && kept[1].r;

  /* Warm up: something gentle you already know. */
  if (i === 0) return { r: choose(pool, (r) => fresh(r) - Math.max(0, energy(r) - 2.4) * 1.6 + ((r.plays || 0) > 0 ? 1 : 0)), role: ROLES[0] };

  /* The detour: somewhere else entirely. Another genre, another decade, ideally one that hasn't had a turn lately, and a walk away on the rack. */
  if (i === 1) return { role: ROLES[1], r: choose(pool, (r) => {
    let s = fresh(r);
    if (genre(r) !== genre(warm)) s += 3;
    const gap = yearOf(r) && yearOf(warm) ? Math.abs(yearOf(r) - yearOf(warm)) : 0;
    s += Math.min(gap, 30) / 10;
    if (!(r.plays > 0) || daysSince(r.lastPlayed) > 60) s += 1.4;
    if (Math.abs(energy(r) - energy(warm)) >= 1) s += 1;
    if (Math.abs(pos.get(r) - pos.get(warm)) >= 4) s += 1;
    return s;
  }) };

  /* The closer: a thread back to where we started (a style, a genre or a decade), settling down rather than winding up. */
  const r = choose(pool, (r) => {
    let s = fresh(r);
    if (styleOf(r) && (r.styles || []).some((x) => (warm.styles || []).includes(x))) s += 3;
    else if (genre(r) === genre(warm)) s += 2;
    if (yearOf(r) && yearOf(warm) && Math.floor(yearOf(r) / 10) === Math.floor(yearOf(warm) / 10)) s += 1.5;
    if (genre(r) === genre(detour)) s -= 1;
    s -= Math.max(0, energy(r) - energy(warm) - 0.5) * (late ? 1.4 : 0.7);
    if (Math.abs(pos.get(r) - pos.get(detour)) >= 3) s += 0.6;
    return s;
  });
  let thread = null;
  const shared = (r.styles || []).find((x) => (warm.styles || []).includes(x));
  if (shared) thread = { kind: "style", value: shared };
  else if (genre(r) && genre(r) === genre(warm)) thread = { kind: "genre", value: genre(r) };
  else if (yearOf(r) && yearOf(warm) && Math.floor(yearOf(r) / 10) === Math.floor(yearOf(warm) / 10)) thread = { kind: "decade", value: Math.floor(yearOf(warm) / 10) * 10 };
  return { r, role: ROLES[2], thread };
}

/* ---------- What he says: liner notes, in his voice ---------- */
const ROLES = [
  { key: "warm", name: "Warm up", keep: "Keep it" },
  { key: "detour", name: "The detour", keep: "Keep it" },
  { key: "closer", name: "The closer", keep: "Keep it, that's the set" }
];
const OPEN = {
  warm: ["We'll start easy.", "Start here. Nothing loud yet.", "Ease in with this one. Let the room settle.", "First, something that doesn't ask much of you."],
  detour: ["Now a left turn.", "Detour. Trust me on this one.", "Off the main road for a bit.", "This is where the route earns its name."],
  closer: ["And to close.", "Bring it home with this.", "Last stop. This is the one I'd end on.", "The closer. Every route needs a way out."]
};
/* After a swap: he doesn't sulk, but he does notice. */
const SWAPPED = ["Alright. Try this instead.", "Second opinion, then.", "Fine. This one's better anyway.", "Noted. How about this.", "Different road. Same idea."];
const SWAP_SAY = ["Fair. Let me look again.", "Not that one. Hang on.", "Your rack, your call. Back in a sec.", "Right. Plan B."];
const STYLE_NOTES = {
  "Hard Bop": "Bebop with the church left in. Keep an ear on the piano behind the solos.",
  "Cool Jazz": "Nobody in a hurry. The space between the notes is doing half the work.",
  "Soul-Jazz": "An organ, a groove and nowhere else to be. Lean back.",
  "Swing": "Built for a dance floor that isn't here. Tap a foot, that'll do.",
  "Vocal": "One voice, a small band behind it. Lean in for the phrasing.",
  "Post-Punk": "Bass up front, guitars like broken glass. That's on purpose.",
  "Psychedelic Rock": "Somebody found an echo unit and refused to give it back.",
  "Shoegaze": "A wall of guitars. Don't chase the lyrics, nobody can.",
  "Garage Rock": "Recorded fast and loose in a room too small for it. Good.",
  "Hard Rock": "Big riffs, no subtlety, no apology.",
  "Indie Rock": "Jangly, a bit awkward, means every word.",
  "Soft Rock": "Smooth enough to pass for easy listening. Listen to the bass player anyway.",
  "Dream Pop": "Everything soaked in reverb, like it's coming from the next room.",
  "Noise": "Harsh on purpose. Give it a minute and the shapes come out.",
  "Folk": "Mostly a voice and some wood. The crackle fills in the rest.",
  "Indie Folk": "Recorded in a cabin, or at least it wants you to think so.",
  "Country": "Three chords and a story. The steel guitar does the crying.",
  "Salsa": "The horns and the piano trade punches. Watch the timbales.",
  "Son": "The root of half the Latin records in here. The tres guitar carries it.",
  "Cumbia": "That shuffle comes from the river towns. It's hard to stand still to.",
  "Bolero": "Slow, romantic, slightly heartbroken. It's allowed.",
  "Synth-pop": "Drum machines and big hearts. Somebody had a new synth and a crush.",
  "Electro": "Robots, breakbeats and a lot of confidence.",
  "Techno": "Repetition as a point. Let it pile up.",
  "New Wave": "Angular haircuts, angular guitars.",
  "Boom Bap": "Dusty drums, chopped samples, head nod mandatory.",
  "Conscious": "Listen to the words on this one. They meant them.",
  "Soul": "Warm, a little worn. Sounds better with the lights low.",
  "Funk": "Everything locked to the one. The bass player is in charge.",
  "Rhythm & Blues": "Where a lot of the rest of this crate started.",
  "Girl Group": "Wall-to-wall harmonies and a drummer hitting hard.",
  "Indie Pop": "Bright and a bit shy about it.",
  "Ambient": "Barely there, which is the point. Let it fill the room.",
  "Bossa Nova": "Quiet guitar, quieter voice. Turn it down, not off."
};
const GENRE_NOTES = {
  "Jazz": "Let it play all the way through. The good bit is never where you expect.",
  "Rock": "Turn it up until the sleeve rattles. That's the correct volume.",
  "Electronic": "Somebody spent a whole winter on these sounds. You can tell.",
  "Funk / Soul": "Worn in the good way. You can hear it in the run-out.",
  "Folk": "Quiet one. Let the crackle do some of the talking.",
  "Latin": "Hard to sit still for this one. I wouldn't try.",
  "Hip Hop": "Half of this is samples from records you probably own. Fun homework.",
  "Pop": "Big chorus, no apologies. The deep cut is track five.",
  "Reggae": "Bass up, hurry down.",
  "Blues": "Twelve bars and a bad week. Classic combination.",
  "Classical": "Long sides. A commitment. Worth it."
};
const DECADES = {
  1950: "Mono-era thinking: everything right in the middle.", 1960: "Recorded live in a room, mostly in one take.",
  1970: "Peak gatefold years. Somebody spent money on that sleeve.", 1980: "Everything had reverb on it. Not a complaint.",
  1990: "Pressed when most people had moved to CD. Somebody insisted.", 2000: "A late one for vinyl. Somebody cared enough to press it.",
  2010: "New pressing, old habits."
};
const NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const words = (n) => (n < NUM.length ? NUM[n] : String(n));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function factLines(r) {
  const out = [];
  const st = (r.styles || []).find((x) => STYLE_NOTES[x]);
  out.push(st ? STYLE_NOTES[st] : GENRE_NOTES[genre(r)] || "Good record. I don't need a reason, and neither do you.");
  const f = (r.format || "").toLowerCase();
  const y = yearOf(r), plays = r.plays || 0;
  const extra = [];
  if (/gatefold/.test(f)) extra.push("Gatefold. Open it up while it plays, that's what the inside's for.");
  if (/2\s*[×x]\s*lp/.test(f)) extra.push("Two records. Side D is the reward for sticking around.");
  if (/7"/.test(f)) extra.push("A seven-inch. Over before you've sat down, so stay by the deck.");
  if (/10"/.test(f)) extra.push("A ten-inch. Odd size, odd charm. It sits short in the rack.");
  if (plays === 0) extra.push("Never been on the platter here. Today it earns its place.");
  else if (plays >= 3) extra.push("Played " + words(plays) + " times. It knows the way to the turntable.");
  if (daysSince(r.addedAt) < 14) extra.push("New to the crate. Still smells like the shop.");
  if (y && DECADES[Math.floor(y / 10) * 10]) extra.push(y + ". " + DECADES[Math.floor(y / 10) * 10]);
  if (extra.length) out.push(pick(extra));
  return out;
}
/* How we got here from the last stop: the walk, the years, the change of scene. */
function bridge(stop, prev, steps) {
  const r = stop.r;
  const far = Math.abs(steps);
  const walk = far === 0 ? "" : far === 1 ? "Right next door" : cap(words(far)) + " sleeves " + (steps > 0 ? "along" : "the other way");
  const gap = yearOf(r) && yearOf(prev.r) ? yearOf(r) - yearOf(prev.r) : 0;
  const when = !gap ? "" : Math.abs(gap) < 3 ? "same couple of years" : Math.abs(gap) + " years " + (gap > 0 ? "later" : "earlier");
  if (stop.role.key === "detour") {
    const from = styleOf(prev.r) || genre(prev.r), to = styleOf(r) || genre(r);
    const scene = from && to && from !== to ? "From " + from.toLowerCase() + " to " + to.toLowerCase() + "." : "";
    return [walk && when ? walk + ", " + when + "." : walk ? walk + "." : when ? cap(when) + "." : "", scene].filter(Boolean).join(" ");
  }
  const t = stop.thread;
  const home = !t ? "Nothing to do with the warm up. That's fine, endings don't have to rhyme."
    : t.kind === "style" ? "Back to " + t.value.toLowerCase() + ", where we started. Different hands."
    : t.kind === "genre" ? "Back to " + t.value.toLowerCase() + ". The warm up's long-lost cousin."
    : "Same decade as the warm up. Full circle, more or less.";
  return (walk ? walk + ". " : "") + home;
}

/* ---------- The card: liner notes on cream paper ---------- */
function routeDots(at) {
  return '<ol class="hs-route" aria-label="The route">' + ROLES.map((x, i) =>
    '<li class="' + (i < at ? "done" : i === at ? "on" : "") + '"><i></i>' + esc(x.name.replace(/^The /, "")) + "</li>").join("") + "</ol>";
}
function showNote(html, buttons) {
  note.innerHTML = '<button class="hs-x" type="button" data-hs="end" aria-label="End the tour">✕</button>' + html +
    (buttons ? '<div class="hs-opts">' + buttons.map((b) => '<button class="btn ' + (b.cls || "") + '" type="button" data-hs="' + b.act + '">' + esc(b.label) + "</button>").join("") + "</div>" : "");
  /* Taps count from the moment the card shows, even while he's still hopping into place */
  answered = new Promise((res) => { answer = res; });
  note.hidden = false;
  note.classList.remove("out"); note.style.animation = "none"; void note.offsetWidth; note.style.animation = "";
  const f = note.querySelector(".hs-opts .btn"); if (f) f.focus({ preventScroll: true });
}
function hideNote() {
  if (note.hidden) return Promise.resolve();
  note.classList.add("out");
  return new Promise((r) => setTimeout(() => { note.hidden = true; note.classList.remove("out"); r(); }, reduced ? 0 : 180));
}
/* Waits for a tap on one of the card's buttons. Ending the tour resolves it too. */
let answer = null, answered = null;
function ask(g) { return answered.then((v) => { alive(g); return v; }); }
note.addEventListener("click", (e) => {
  const b = e.target.closest("[data-hs]"); if (!b) return;
  if (b.dataset.hs === "end") { end(); return; }
  if (answer) { const a = answer; answer = null; a(b.dataset.hs); }
});

/* Where he stands while he talks: on the top edge of the card, by its left corner, pointing up at the record. */
function perchSpot() {
  const r = note.getBoundingClientRect();
  /* Short landscape screen: the card runs the full height on the right, so he stands beside it. */
  if (innerWidth > innerHeight && innerHeight <= 540) return { x: clamp(r.left - bw() - 4, 6, innerWidth - bw() - 6), y: clamp(r.top + 8, 6, innerHeight - bh() - 6) };
  return { x: clamp(r.left + 6, 6, innerWidth - bw() - 6), y: r.top - bh() + 4 };
}

/* ---------- The tour ---------- */
async function start() {
  if (st.on) return;
  const enough = api.count() >= 3;
  st.on = true; const g = ++st.gen;
  document.body.classList.add("hosting");
  try {
    if (!api.lightsOn()) await api.lightsDown();
    if (api.mode() !== "rack") { api.setMode("rack"); await sleep(450, g); }
    api.unfocus();
    api.pause(true);
    if (!wbody.firstChild) {
      const art = document.querySelector("#sticker svg").cloneNode(true);
      art.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
      wbody.appendChild(art);
    }
    /* Up out of the armchair */
    const chair = document.getElementById("ld-chair").getBoundingClientRect();
    walker.style.setProperty("--bw", Math.round(clamp(innerWidth * 0.19, 66, 92)) + "px");
    place(chair.left + chair.width / 2 - bw() / 2, chair.top + 6);
    walker.hidden = false;
    face(true); pose("pop"); mood("happy");
    await sleep(300, g);
    surfY = null;
    const startX = clamp(innerWidth * 0.62, 10, innerWidth - bw() - 10);
    await hop(startX, onRack(startX, true), g, 700, 110);
    pose("idle"); mood(null); face(true);

    if (!enough) {
      showNote('<p class="hs-eye">Curator\'s Route</p><h3>Not enough to work with</h3><p>A route needs three records. Scan a few more and I\'ll put my good shoes on.</p>', [{ act: "end", label: "Back to the chair", cls: "go" }]);
      await ask(g);
      return end();
    }
    const hour = new Date().getHours();
    const when = hour < 5 || hour >= 22 ? "Late one." : hour < 12 ? "Morning route." : hour < 17 ? "Afternoon route." : "Evening route.";
    showNote('<p class="hs-eye">Curator\'s Route</p><h3>Three records, in order</h3>' + routeDots(-1) +
      "<p>" + esc(when) + " I'll walk the rack and pull out a warm up, a detour and a closer. Keep the ones you like, swap the ones you don't. Then we go to my listening room and put them on.</p>",
      [{ act: "go", label: "Lead the way", cls: "go" }, { act: "end", label: "Not now" }]);
    { const p = perchSpot(); await hop(p.x, p.y, g, 520, 50); }
    pose("idle", "point"); face(false);
    if ((await ask(g)) !== "go") return end();
    await hideNote();
    await runRoute(g);
  } catch (e) {
    if (!(e instanceof Ended)) { console.error(e); end(); }
  }
}

/* Three stops. At each one you keep his pick or send him off for another. Nothing plays until the set is done. */
async function runRoute(g) {
  st.kept = [];
  const list = api.shelfList();
  for (let i = 0; i < 3; i++) {
    st.stop = i;
    const no = new Set();
    let swaps = 0;
    for (;;) {
      let stop = pickFor(i, st.kept, list, no);
      if (!stop) { no.clear(); stop = pickFor(i, st.kept, list, no); swaps = -1; }
      const target = api.shelfIndexOf(stop.r);
      const steps = target - api.index();
      await walkTo(target, g);
      await present(stop, st.kept[i - 1], steps, swaps, g);
      const act = await ask(g);
      if (act === "keep") { st.kept.push(stop); feel.sleeve(); break; }
      /* Swap it: he puts it back and goes looking again */
      no.add(stop.r.id);
      swaps = Math.max(1, swaps + 1);
      await hideNote();
      api.unfocus(); api.pause(true);
      surfY = null;
      await hop(midX(), onRack(midX(), true), g, 520, 70);
      mood("think");
      showNote('<p class="hs-eye">Stop ' + (i + 1) + " of 3 · " + esc(ROLES[i].name) + "</p><p>" + esc(pick(SWAP_SAY)) + "</p>");
      await sleep(1100, g);
      mood(null);
      await hideNote();
    }
    await hideNote();
    api.unfocus(); api.pause(true);
    await sleep(200, g);
  }
  st.kept.forEach((s) => st.last.add(s.r.id));
  if (st.last.size > 9) st.last = new Set([...st.last].slice(-9));
  return enterRoom(g);
}

/* He walks toward the next record and the rack pans under his feet, one sleeve per stride. */
async function walkTo(target, g) {
  const from = api.index();
  const n = target - from;
  /* Back up onto the rack from the card */
  surfY = null;
  await hop(midX(), onRack(midX(), true), g, 560, 70);
  if (n === 0) return;
  const dir = Math.sign(n);
  face(dir < 0);
  pose("run");
  /* He leads a little toward where he's going, then holds there while the rack slides by. */
  const lead = midX() + dir * Math.min(innerWidth * 0.22, 110);
  const per = clamp(3400 / Math.abs(n), 70, 230);
  const ms = Math.abs(n) * per + 300;
  let done = 0, last = performance.now();
  await travel(ms, g, (t) => {
    const k = t < 0.15 ? ease(t / 0.15) : t > 0.85 ? ease((1 - t) / 0.15) : 1;
    const x = midX() + (lead - midX()) * k;
    return { x, y: onRack(x) };
  }, () => {
    const now = performance.now();
    if (done < Math.abs(n) && now - last >= per) { last = now; done++; api.step(dir); }
  });
  if (api.index() !== target) api.goTo(target);
  pose("skid");
  await sleep(180, g);
  pose("idle");
}

async function present(stop, prev, steps, swaps, g) {
  const r = stop.r;
  /* Crouch, pull it out of the rack, then hop down onto the card to talk about it. */
  mood("look-down"); pose("crouch");
  await sleep(260, g);
  api.pullOut(api.shelfIndexOf(r));
  mood(null);
  const i = st.stop;
  const lines = [swaps > 0 ? pick(SWAPPED) : swaps < 0 ? "That's every one I'd put here. Round again." : pick(OPEN[stop.role.key])];
  if (prev) lines.push(bridge(stop, prev, steps));
  const facts = factLines(r);
  const by = [api.artist(r), r.year, styleOf(r) || genre(r)].filter(Boolean).map(esc).join(" · ");
  showNote(routeDots(i) +
    '<p class="hs-eye">Stop ' + (i + 1) + " of 3 · " + esc(stop.role.name) + "</p>" +
    "<h3>" + esc(r.title || "Untitled") + '</h3><p class="hs-by">' + by + "</p>" +
    '<div class="hs-liner">' + [lines.join(" "), ...facts].map((p) => "<p>" + esc(p) + "</p>").join("") + "</div>",
    [{ act: "keep", label: stop.role.keep, cls: "go" }, { act: "swap", label: "Swap it", cls: "cool" }]);
  await sleep(40, g);
  const p = perchSpot();
  await hop(p.x, p.y, g, 520, 50);
  pose("idle", "point"); face(false);
}

/* ---------- The listening room ----------
   The rack goes dark and he leads you through to his room: a stand on the wall with the three sleeves
   in order, a turntable on a low cabinet, and his armchair. Put it on plays them in order through
   Listening mode; between records he swaps the sleeve on the platter for the next one on the stand. */
function buildRoom() {
  const chairSvg = document.querySelector("#ld-chair svg");
  room.innerHTML =
    '<div class="hs-wall"><span class="hs-sign">Listening room</span></div>' +
    '<div class="hs-stand"><ol class="hs-slots">' + st.kept.map((s, k) =>
      '<li><button class="hs-slot empty" type="button" data-slot="' + k + '" aria-label="' + esc(s.role.name + ": " + api.artist(s.r) + ", " + (s.r.title || "")) + '">' +
      '<span class="hs-sleeve" style="' + api.sizeVars(s.r) + '">' + api.art(s.r) + '</span><b>' + esc(s.role.name.replace(/^The /, "")) + '</b><i class="hs-tick" aria-hidden="true">✓</i></button></li>').join("") +
    '</ol><div class="hs-ledge"></div></div>' +
    '<div class="hs-floor"></div>' +
    '<div class="hs-cabinet"><div class="hs-deck"><div class="hs-platter"><div class="hs-disc"><i></i></div></div><div class="hs-tonearm"></div></div></div>' +
    '<div class="hs-seat">' + (chairSvg ? chairSvg.outerHTML : "") + "</div>";
  api.hydrate(room);
}
const slotEl = (k) => room.querySelector('[data-slot="' + k + '"]');
function slotSpot(k) {
  const r = slotEl(k).getBoundingClientRect();
  return { x: r.left + r.width / 2 - bw() / 2, y: r.top - bh() * 0.55 };
}
function deckSpot() {
  /* On the floor, just left of the cabinet */
  const r = room.querySelector(".hs-cabinet").getBoundingClientRect();
  return { x: Math.max(6, r.left - bw() * 0.95), y: r.bottom + 10 - bh() };
}
function roomNote(k, line) {
  const s = st.kept[k];
  const by = [api.artist(s.r), s.r.year].filter(Boolean).map(esc).join(" · ");
  showNote('<p class="hs-eye">Listening room · ' + (k + 1) + " of 3 · " + esc(s.role.name) + "</p>" +
    "<h3>" + esc(s.r.title || "Untitled") + '</h3><p class="hs-by">' + by + "</p>" + (line ? "<p>" + esc(line) + "</p>" : ""),
    [{ act: "play", label: "Put it on", cls: "go" }, { act: "end", label: "Back to the rack" }]);
}
/* What he says while he loads the next record */
const NEXT_LINE = {
  1: ["Warm up's done. Now the detour. Trust me.", "Sleeve back on the stand. Detour next.", "Good start. Now somewhere else entirely."],
  2: ["Detour's done. Bring it home.", "Closer next. This is the one I'd end on.", "Back on the stand. One more."]
};
async function enterRoom(g) {
  st.inRoom = true; st.at = 0; st.done = new Set();
  /* Lights off on the rack, and through the door */
  mood("happy");
  room.hidden = false; buildRoom();
  room.classList.remove("in"); void room.offsetWidth; room.classList.add("in");
  place(-bw() - 10, innerHeight * 0.4);
  face(false); pose("run");
  await sleep(450, g);
  /* He puts the three sleeves up on the stand, one by one */
  for (let k = 0; k < 3; k++) {
    const p = slotSpot(k);
    await hop(p.x, p.y, g, k ? 420 : 600, 50);
    pose("idle", "point");
    slotEl(k).classList.remove("empty"); slotEl(k).classList.add("placed");
    feel.sleeve();
    await sleep(320, g);
  }
  mood(null);
  setCurrent(0);
  roomNote(0, pick(["That's the set. Warm up first, then we'll see.", "All three on the stand. In this order, mind.", "There they are. Same order you kept them in."]));
  await goDeck(g);
  return roomLoop(g);
}
async function goDeck(g) {
  const p = deckSpot();
  await hop(p.x, p.y, g, 480, 40);
  pose("idle"); face(false);
}
function setCurrent(k) {
  st.at = k;
  room.querySelectorAll(".hs-slot").forEach((b, i) => b.classList.toggle("on", i === k));
  const disc = room.querySelector(".hs-disc");
  if (disc) disc.style.setProperty("--hue", api.hue(st.kept[k].r));
}
async function roomLoop(g) {
  for (;;) {
    const act = await ask(g);
    if (act === "end") return end();
    if (act && act.startsWith("slot")) {
      /* Tapped a sleeve on the stand: that one's next */
      const k = Number(act.slice(4));
      setCurrent(k);
      roomNote(k, st.done.has(st.kept[k].r.id) ? "Again? Fair enough." : "Skipping ahead. Allowed.");
      continue;
    }
    if (act === "again") {
      /* Another route: back out to the rack */
      await hideNote();
      await leaveRoom();
      return runRoute(g);
    }
    if (act !== "play") continue;
    const k = st.at, r = st.kept[k].r;
    await hideNote();
    /* The sleeve comes off the stand and the record goes on the deck */
    slotEl(k).classList.add("out");
    room.classList.add("spinning");
    feel.land();
    await sleep(500, g);
    await play(r, g);
    slotEl(k).classList.remove("out"); slotEl(k).classList.add("played");
    room.classList.remove("spinning");
    st.done.add(r.id);
    const next = [0, 1, 2].find((x) => !st.done.has(st.kept[x].r.id) && x > k) ?? [0, 1, 2].find((x) => !st.done.has(st.kept[x].r.id));
    if (next == null) { await finale(g); continue; }
    setCurrent(next);
    roomNote(next, pick(NEXT_LINE[next] || ["Next one."]));
    await goDeck(g);
  }
}
/* Put it on: Listening mode takes the screen. When it closes, he carries on in the room. */
async function play(r, g) {
  st.listening = true;
  walker.hidden = true;
  api.play(r);
  await new Promise((res) => { st.resume = res; });
  st.listening = false;
  alive(g);
  walker.hidden = false;
}
async function finale(g) {
  /* All three played: he sits back down in his own chair, and the set's done. */
  const seat = room.querySelector(".hs-seat");
  const r = seat.getBoundingClientRect();
  await hop(r.left + r.width / 2 - bw() / 2, r.top, g, 560, 60);
  walker.hidden = true;
  seat.classList.add("sat");
  if (api.onRouteDone) api.onRouteDone();
  showNote('<p class="hs-eye">Curator\'s Route</p><h3>That\'s the set</h3>' + routeDots(3) +
    "<p>" + esc(pick(["Warm up, detour, closer. That's a side of a mixtape.", "Three records, start to finish. That's a proper listen.", "Same crate, different road. Good one."])) + "</p>",
    [{ act: "again", label: "Another route", cls: "go" }, { act: "end", label: "Back to the rack" }]);
}
async function leaveRoom() {
  st.inRoom = false;
  room.classList.remove("in"); room.classList.add("leave");
  walker.hidden = false;
  await new Promise((r) => setTimeout(r, reduced ? 0 : 320));
  room.hidden = true; room.classList.remove("leave", "spinning"); room.innerHTML = "";
  surfY = null;
  place(midX(), onRack(midX(), true));
}
room.addEventListener("click", (e) => {
  const b = e.target.closest("[data-slot]"); if (!b || !st.inRoom || st.listening) return;
  if (answer) { const a = answer; answer = null; a("slot" + b.dataset.slot); }
});

/* Back to the armchair */
async function end() {
  if (!st.on) return;
  const g = ++st.gen; /* stops anything mid-walk */
  st.on = false;
  if (answer) { const a = answer; answer = null; a("end"); }
  if (st.resume) { const r = st.resume; st.resume = null; r(); }
  await hideNote();
  if (st.inRoom || !room.hidden) await leaveRoom();
  api.unfocus();
  api.pause(false);
  const chair = document.getElementById("ld-chair");
  if (!walker.hidden && !reduced && api.lightsOn()) {
    document.body.classList.remove("hosting");
    const c = chair.getBoundingClientRect();
    chair.style.visibility = "hidden";
    await homeHop(c.left + c.width / 2 - bw() / 2, c.top + 4);
    chair.style.visibility = "";
  }
  document.body.classList.remove("hosting");
  walker.hidden = true; pose(); mood(null);
  if (api.lightsOn()) api.react("back");
}
/* The hop home ignores the tour's abort, since the tour is over. */
function homeHop(x, y) {
  const x0 = W.x, y0 = W.y;
  face(x < x0); pose("air");
  return new Promise((res) => {
    const t0 = performance.now();
    (function f(now) {
      const t = Math.min(1, (now - t0) / 650), e = ease(t);
      place(x0 + (x - x0) * e, y0 + (y - y0) * e - Math.sin(Math.PI * t) * 90);
      if (t < 1) requestAnimationFrame(f); else res();
    })(t0);
  });
}

addEventListener("keydown", (e) => {
  if (!st.on || st.listening) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end(); }
}, true);
addEventListener("resize", () => { if (st.on && !st.inRoom && !note.hidden && walker.classList.contains("point")) { const p = perchSpot(); place(p.x, p.y); } });

/* ---------- Hooking up ---------- */
export function initHost(a) { api = a; }
export const host = {
  start, end,
  /* Listening mode closed: carry on with the route */
  listenClosed() { if (st.resume) { const r = st.resume; st.resume = null; r(); } },
  get on() { return st.on; }
};
