/* Spindle's wardrobe: gear he finds in the crate when your collection hits a milestone.
   Every piece has its own milestone. Weather gear is earned by living through the weather, and after that
   he only ever suggests it: nothing is swapped without you. A few quiet touches follow the weather
   (fogged lenses in the rain, a Rain-Check badge on the beanie in a storm).
   Everything is kept on the phone, in the same storage as the records. */

let api = null;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DAY = 86400000;
const K = 'stroke="#0D0511" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';

/* ---------- The gear ----------
   Drawn on Spindle's own 120 x 140 grid: his record is centred at 60,58 with a radius of 52.
   layer: back (behind the record), face (moves with his eyes), front (on top). */
const SLOTS = [
  { id: "head", label: "Hats" }, { id: "eyes", label: "Eyes" }, { id: "neck", label: "Neck" },
  { id: "back", label: "Back" }, { id: "pin", label: "Pins" }
];
const lens = (cx, cy, r) => '<circle class="fog" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#FFF1D6"/>';
const ITEMS = [
  /* Starter */
  { id: "star", slot: "pin", name: "Gold star", how: "Put the first record in the crate",
    prog: (s) => [s.count, 1], line: "A gold star. Everyone gets one for the first record. It's still a gold star.",
    wear: ["Pinned. Modest, but earned."],
    art: '<path d="M92 86 l3.6 7.4 8.1 1.2 -5.9 5.7 1.4 8.1 -7.2 -3.8 -7.2 3.8 1.4 -8.1 -5.9 -5.7 8.1 -1.2z" fill="#F5B700" ' + K + '/>' },

  /* Hats */
  { id: "headphones", slot: "head", name: "Headphones", how: "Fifty records in the crate",
    prog: (s) => [s.count, 50], line: "Fifty records. That earns proper headphones. Closed-back, obviously.",
    wear: ["Better. I can hear the surface noise properly now.", "Cans on. Talk louder."],
    art: '<path d="M14 52 A47 50 0 0 1 106 52" fill="none" stroke="#0D0511" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M14 52 A47 50 0 0 1 106 52" fill="none" stroke="#F26B21" stroke-width="3.5" stroke-linecap="round"/>' +
      '<rect x="3" y="42" width="17" height="27" rx="7" fill="#F0447F" ' + K + '/><rect x="100" y="42" width="17" height="27" rx="7" fill="#F0447F" ' + K + '/>' +
      '<path d="M8 49 v13 M112 49 v13" stroke="#FFF1D6" stroke-opacity=".6" stroke-width="2.5" stroke-linecap="round"/>' },
  { id: "beret", slot: "head", name: "Beret", how: "Ten jazz records",
    prog: (s) => [s.genre("Jazz"), 10], line: "Ten jazz records. Here's a beret. I don't make the rules, Blue Note does.",
    wear: ["Very Left Bank. Put on something modal.", "Beret on. I'm only listening in mono now."],
    art: '<path d="M60 4 v-5" stroke="#0D0511" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M22 22 q8 -22 42 -20 q32 2 38 16 q2 7 -8 8 q-36 -8 -66 4 q-9 2 -6 -8z" fill="#2B1235" ' + K + '/>' +
      '<path d="M40 10 q14 -6 30 -4" fill="none" stroke="#FFF1D6" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>' },
  { id: "pith", slot: "head", name: "Explorer's hat", how: "Eight different genres on the shelf",
    prog: (s) => [s.genres, 8], line: "Eight genres. You've been places. Here's a hat for the expedition.",
    wear: ["Into the deep cuts. Mind the snakes.", "Expedition gear on. Lead the way."],
    art: '<path d="M8 26 q52 -14 104 0 q-52 13 -104 0z" fill="#C9A86A" ' + K + '/>' +
      '<path d="M26 22 q2 -26 34 -26 q32 0 34 26z" fill="#E3CDB8" ' + K + '/>' +
      '<path d="M27 16 q33 -7 66 0 l1 6 q-34 -7 -68 0z" fill="#1FB5A8" stroke="#0D0511" stroke-width="2.5" stroke-linejoin="round"/>' },
  { id: "nightcap", slot: "head", name: "Nightcap", how: "Put five records on after midnight",
    prog: (s) => [s.late, 5], line: "Five records after midnight. You've earned a nightcap. The hat kind.",
    wear: ["Very sleepy. Still listening.", "Nightcap on. One more side."],
    art: '<path d="M20 28 Q24 -2 62 -2 Q98 2 112 40 L104 42 Q94 18 74 16 Q44 14 38 30 Z" fill="#8E6CEF" ' + K + '/>' +
      '<path d="M48 4 l2 4 4 1 -4 1 -2 4 -2 -4 -4 -1 4 -1z M82 10 l1.5 3 3 1 -3 1 -1.5 3 -1.5 -3 -3 -1 3 -1z" fill="#F5B700"/>' +
      '<rect x="16" y="22" width="56" height="12" rx="6" fill="#FFF1D6" ' + K + '/>' +
      '<circle cx="109" cy="45" r="7" fill="#FFF1D6" ' + K + '/>' },
  { id: "party", slot: "head", name: "Party hat", how: "One year since your first record",
    prog: (s) => [Math.min(s.days, 365), 365], unit: "days", line: "A year since the first record went in. Happy crate-iversary.",
    wear: ["Festive. Put on something with horns.", "Party hat on. Let's not make a scene."],
    art: '<path d="M44 18 L66 -16 L86 16 Z" fill="#F0447F" ' + K + '/>' +
      '<path d="M52 6 L76 2 M58 -4 L72 -6 M48 13 L82 9" stroke="#F5B700" stroke-width="3.5" stroke-linecap="round"/>' +
      '<circle cx="66" cy="-17" r="5" fill="#1FB5A8" ' + K + '/>' +
      '<circle cx="34" cy="8" r="2" fill="#F5B700"/><circle cx="98" cy="4" r="2" fill="#1FB5A8"/><circle cx="94" cy="20" r="1.6" fill="#FFF1D6"/>' },
  { id: "crown", slot: "head", name: "Crown", how: "Five hundred records",
    prog: (s) => [s.count, 500], line: "Five hundred records. The crate would like to formally crown you. I'll wear it for now.",
    wear: ["Long may it spin.", "Crown on. Bring me side two."],
    art: '<path d="M30 24 L28 0 L44 12 L60 -6 L76 12 L92 0 L90 24 Z" fill="#F5B700" ' + K + '/>' +
      '<circle cx="60" cy="14" r="4" fill="#F0447F" stroke="#0D0511" stroke-width="2"/><circle cx="42" cy="17" r="3" fill="#1FB5A8" stroke="#0D0511" stroke-width="2"/><circle cx="78" cy="17" r="3" fill="#1FB5A8" stroke="#0D0511" stroke-width="2"/>' },
  /* Weather hats: earned by the weather, then only suggested */
  { id: "beanie", slot: "head", name: "Beanie", how: "Be around for a cold snap (or any winter day)", seasonal: "cold",
    prog: (s) => [s.cold ? 1 : 0, 1], line: "Cold out. Found the beanie at the bottom of the crate. It's yours whenever.",
    wear: ["Toasty. The records like it cool, I don't.", "Beanie on. Something warm and analogue, please."],
    art: (fx) => '<circle cx="60" cy="-4" r="8" fill="#FFF1D6" ' + K + '/>' +
      '<path d="M18 30 q2 -32 42 -32 q40 0 42 32z" fill="#F0447F" ' + K + '/>' +
      '<path d="M40 2 q-6 12 -6 24 M60 -1 v27 M80 2 q6 12 6 24" fill="none" stroke="#0D0511" stroke-opacity=".3" stroke-width="2"/>' +
      '<rect x="14" y="22" width="92" height="14" rx="7" fill="#F5B700" ' + K + '/>' +
      '<path d="M26 25 v8 M36 25 v8 M46 25 v8 M56 25 v8 M66 25 v8 M76 25 v8 M86 25 v8 M96 25 v8" stroke="#0D0511" stroke-opacity=".3" stroke-width="2"/>' +
      (fx.rainCheck ? '<g class="rain-check" transform="rotate(-12 96 18)"><rect x="84" y="10" width="26" height="15" rx="2" fill="#FFF1D6" stroke="#0D0511" stroke-width="2"/>' +
        '<path d="M89 13 q-3 4 0 5 q3 -1 0 -5z" fill="#1FB5A8" stroke="#0D0511" stroke-width="1"/>' +
        '<text x="99" y="17.6" text-anchor="middle" font-family="system-ui, sans-serif" font-size="4.6" font-weight="800" fill="#0D0511">RAIN</text>' +
        '<text x="99" y="22.4" text-anchor="middle" font-family="system-ui, sans-serif" font-size="4.6" font-weight="800" fill="#0D0511">CHECK</text></g>' : "") },
  { id: "souwester", slot: "head", name: "Sou'wester", how: "Be around for a rainy day (or any day in April)", seasonal: "rain",
    prog: (s) => [s.rain ? 1 : 0, 1], line: "Raining. There's a sou'wester by the door now. Very fisherman. Very dry.",
    wear: ["Battened down. Rain on the window, needle on the record.", "Sou'wester on. Let it pour."],
    art: (fx) => '<path d="M26 26 q2 -28 34 -28 q32 0 34 28z" fill="#F5B700" ' + K + '/>' +
      '<path d="M32 12 q28 -8 56 0" fill="none" stroke="#0D0511" stroke-opacity=".35" stroke-width="2" stroke-dasharray="3 3"/>' +
      '<path d="M4 34 q56 -20 112 0 q-2 8 -12 7 q-44 -12 -88 0 q-10 1 -12 -7z" fill="#F5B700" ' + K + '/>' +
      (fx.wet ? '<path class="drip" d="M106 42 q-3 5 0 7 q3 -2 0 -7z" fill="#1FB5A8" stroke="#0D0511" stroke-width="1.5"/>' : "") },

  { id: "deerstalker", slot: "head", name: "Deerstalker", how: "Find Spindle ten times in hide and seek",
    prog: (s) => [s.found, 10], line: "Ten times you've found me. That's detective work. The deerstalker's yours. Well, mine.",
    wear: ["Elementary. It's behind the dusty one.", "Deerstalker on. Something with a mystery in it."],
    art: '<path d="M8 30 q8 -10 24 -6 l-2 8 q-12 -2 -22 -2z M112 30 q-8 -10 -24 -6 l2 8 q12 -2 22 -2z" fill="#A9864F" ' + K + '/>' +
      '<path d="M24 26 q2 -28 36 -28 q34 0 36 28z" fill="#C9A86A" ' + K + '/>' +
      '<path d="M36 4 v21 M48 -2 v27 M60 -3 v28 M72 -2 v27 M84 4 v21 M27 12 h66 M25 20 h70" stroke="#6B4F2A" stroke-opacity=".45" stroke-width="1.8"/>' +
      '<path d="M52 -4 q8 -9 16 0 q-8 5 -16 0z" fill="#6B4F2A" ' + K + '/>' },

  /* Eyes */
  { id: "specs", slot: "eyes", name: "Reading specs", how: "Play 25 different records",
    prog: (s) => [s.distinct, 25], line: "Twenty-five different records played. You'll want these for the liner notes.",
    wear: ["Ah. The mastering credits. Finally.", "Specs on. Hand me the inner sleeve."],
    art: lens(51, 54, 8) + lens(69, 54, 8) +
      '<circle cx="51" cy="54" r="8.5" fill="none" stroke="#0D0511" stroke-width="2.6"/><circle cx="69" cy="54" r="8.5" fill="none" stroke="#0D0511" stroke-width="2.6"/>' +
      '<path d="M58.5 52 q1.5 -2 3 0 M42.6 52 L36 49 M77.4 52 L84 49" fill="none" stroke="#0D0511" stroke-width="2.6" stroke-linecap="round"/>' },
  { id: "visor", slot: "eyes", name: "Synth visor", how: "Ten electronic records",
    prog: (s) => [s.genre("Electronic"), 10], line: "Ten electronic records. Here's a visor. Very 1983. Very you.",
    wear: ["Visor down. Everything's an arpeggio.", "Running at 120 BPM now."],
    art: '<path d="M33 46 h54 q4 0 4 4 v8 q0 4 -4 4 h-54 q-4 0 -4 -4 v-8 q0 -4 4 -4z" fill="#1FB5A8" fill-opacity=".8" ' + K + '/>' +
      '<rect class="fog" x="31" y="47" width="58" height="14" rx="4" fill="#FFF1D6"/>' +
      '<path d="M36 51 h18 M62 51 h10" stroke="#FFF1D6" stroke-opacity=".7" stroke-width="2" stroke-linecap="round"/>' },
  { id: "monocle", slot: "eyes", name: "Monocle", how: "Finish three Curator's Routes",
    prog: (s) => [s.routes, 3], line: "Three routes curated. A monocle seems only right. I'll be insufferable now.",
    wear: ["Quite. Do go on.", "Monocle in. This one has an interesting matrix number."],
    art: lens(69, 54, 9) + '<circle cx="69" cy="54" r="9.5" fill="none" stroke="#F5B700" stroke-width="3"/><circle cx="69" cy="54" r="11" fill="none" stroke="#0D0511" stroke-width="1.5"/>' +
      '<path d="M78 60 q10 18 -2 34" fill="none" stroke="#F5B700" stroke-width="2" stroke-dasharray="2.5 2.5"/>' },
  { id: "shades", slot: "eyes", name: "Shades", how: "Be around for a hot, sunny day (or any summer day)", seasonal: "sun",
    prog: (s) => [s.sun ? 1 : 0, 1], line: "Bright out there. Found some shades. Summer records only, please.",
    wear: ["Shades on. Don't look directly at the label.", "Cool. Literally. Put on something breezy."],
    art: '<path d="M38 46 h44" stroke="#0D0511" stroke-width="3.5" stroke-linecap="round"/>' +
      '<path d="M40 46 h18 v6 q-1 8 -9.5 8 q-8.5 0 -8.5 -8z" fill="#1E0E26" ' + K + '/><path d="M62 46 h18 v6 q0 8 -8.5 8 q-8.5 0 -9.5 -8z" fill="#1E0E26" ' + K + '/>' +
      lens(49, 52, 7) + lens(71, 52, 7) +
      '<path class="glint" d="M44 49 l4 -2 M66 49 l4 -2" stroke="#FFF1D6" stroke-width="2" stroke-linecap="round"/>' },

  /* Neck */
  { id: "bowtie", slot: "neck", name: "Bow tie", how: "Ten nights with the lights down",
    prog: (s) => [s.ld, 10], line: "Ten nights with the lights down. That's a listening room regular. Dress accordingly.",
    wear: ["Black tie. For the records.", "Bow tie on. It's a proper listening room now."],
    art: '<path d="M60 92 L42 83 L42 101 Z M60 92 L78 83 L78 101 Z" fill="#F26B21" ' + K + '/>' +
      '<circle cx="48" cy="88" r="1.6" fill="#FFF1D6"/><circle cx="48" cy="96" r="1.6" fill="#FFF1D6"/><circle cx="72" cy="88" r="1.6" fill="#FFF1D6"/><circle cx="72" cy="96" r="1.6" fill="#FFF1D6"/>' +
      '<rect x="55" y="87" width="10" height="10" rx="3" fill="#F5B700" ' + K + '/>' },
  { id: "bandana", slot: "neck", name: "Bandana", how: "Ten rock records",
    prog: (s) => [s.genre("Rock"), 10], line: "Ten rock records. Bandana. Mandatory, I'm told.",
    wear: ["Turn it up. The bandana demands it.", "Very roadie. Where's the gaffer tape?"],
    art: '<path d="M22 84 q38 18 76 0 l2 9 q-40 20 -80 0z" fill="#B23A48" ' + K + '/>' +
      '<path d="M46 99 L60 118 L74 99 Z" fill="#B23A48" ' + K + '/>' +
      '<g fill="#FFF1D6"><circle cx="34" cy="92" r="1.6"/><circle cx="48" cy="96" r="1.6"/><circle cx="72" cy="96" r="1.6"/><circle cx="86" cy="92" r="1.6"/><circle cx="60" cy="106" r="1.6"/></g>' },
  { id: "scarf", slot: "neck", name: "Scarf", how: "A hundred plays in total",
    prog: (s) => [s.plays, 100], line: "A hundred plays. That's a lot of needle drops. Have a scarf, it's drafty by the speakers.",
    wear: ["Snug. Turntable weather.", "Scarf on. Pass the tea."],
    art: '<path d="M20 84 q40 20 80 0 l2 11 q-42 22 -84 0z" fill="#1FB5A8" ' + K + '/>' +
      '<path d="M34 92 l-6 36 l14 2 l4 -34z" fill="#1FB5A8" ' + K + '/>' +
      '<path d="M30 104 l12 2 M29 114 l12 2" stroke="#F5B700" stroke-width="3"/>' +
      '<path d="M29 130 v5 M33 131 v5 M37 131 v5 M41 132 v5" stroke="#0D0511" stroke-width="2" stroke-linecap="round"/>' },
  { id: "medal", slot: "neck", name: "Gold record", how: "Play one record ten times",
    prog: (s) => [s.top, 10], line: "Ten plays on one record. That's a gold record in this house. Wear it with pride. I will.",
    wear: ["Certified. In this house, anyway.", "Gold. Like the good pressings."],
    art: '<path d="M46 80 L58 100 L64 100 L52 80z" fill="#F0447F" ' + K + '/><path d="M74 80 L62 100 L56 100 L68 80z" fill="#1FB5A8" ' + K + '/>' +
      '<circle cx="60" cy="106" r="10" fill="#F5B700" ' + K + '/><circle cx="60" cy="106" r="6" fill="none" stroke="#0D0511" stroke-opacity=".35" stroke-width="1.5"/><circle cx="60" cy="106" r="2" fill="#0D0511"/>' },

  /* Back */
  { id: "crate", slot: "back", name: "Crate backpack", how: "A big haul: ten records added in one day",
    prog: (s) => [s.haul, 10], line: "Ten in one day. That's a haul. You'll need a crate for the next dig.",
    wear: ["Crate on. Let's go digging.", "Backpack crate. The bins won't know what hit them."],
    art: '<g transform="rotate(14 92 22)"><rect x="70" y="-6" width="46" height="44" rx="4" fill="#C98B4B" ' + K + '/>' +
      '<rect x="76" y="-18" width="16" height="18" fill="#F26B21" ' + K + '/><rect x="92" y="-14" width="16" height="14" fill="#1FB5A8" ' + K + '/>' +
      '<path d="M70 10 h46 M70 24 h46" stroke="#0D0511" stroke-width="2.5"/><rect x="84" y="2" width="18" height="5" rx="2.5" fill="#0D0511"/></g>' +
      '<path d="M26 28 q-12 26 -4 52" fill="none" stroke="#F26B21" stroke-width="5" stroke-linecap="round"/>' },
  { id: "cape", slot: "back", name: "Cape", how: "Two hundred and fifty records",
    prog: (s) => [s.count, 250], line: "Two hundred and fifty. Every crate needs a hero. Lend me the cape.",
    wear: ["Cape on. Here to save the B-sides.", "Dramatic. Appropriate."],
    art: '<path d="M24 30 Q2 86 12 130 Q60 122 108 130 Q118 86 96 30 Z" fill="#F0447F" ' + K + '/>' +
      '<path d="M18 114 Q60 106 102 114" fill="none" stroke="#0D0511" stroke-opacity=".3" stroke-width="2"/>' },

  /* Pins */
  { id: "daisy", slot: "pin", name: "Daisy", how: "Rescue a record: play one that's waited six months for a spin",
    prog: (s) => [s.rescued, 1], line: "That one waited six months. You rescued it. Have a daisy.",
    wear: ["Daisy on. For the patient ones.", "Very peaceful. Something pastoral?"],
    art: '<g transform="translate(92 96)"><g fill="#FFF1D6" stroke="#0D0511" stroke-width="2">' +
      [0, 60, 120, 180, 240, 300].map((a) => '<ellipse rx="4" ry="7" cy="-7" transform="rotate(' + a + ')"/>').join("") +
      '</g><circle r="4.5" fill="#F5B700" stroke="#0D0511" stroke-width="2"/></g>' },
  { id: "magnifier", slot: "pin", name: "Magnifying glass", how: "Find Spindle three times in hide and seek",
    prog: (s) => [s.found, 3], line: "Three finds. Here's a magnifying glass. You clearly don't need it, but it suits you.",
    wear: ["Pinned. For finding things behind other things.", "Magnifier on. I can see the dust from here."],
    art: '<g transform="translate(92 96) rotate(-35)"><rect x="-2.5" y="7" width="5" height="13" rx="2.5" fill="#C98B4B" ' + K + '/>' +
      '<circle r="8" fill="#FFF1D6" fill-opacity=".9" stroke="#F5B700" stroke-width="3.5"/><circle r="9.8" fill="none" stroke="#0D0511" stroke-width="1.8"/>' +
      '<path d="M-4 -3 q2 -3 5 -3" fill="none" stroke="#1FB5A8" stroke-width="2" stroke-linecap="round"/></g>' }
];
const byId = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
const artOf = (it, fx = {}) => (typeof it.art === "function" ? it.art(fx) : it.art);

/* ---------- What's kept ---------- */
const st = {
  owned: {},            /* id -> when it was found */
  worn: {},             /* slot -> id */
  n: { late: 0, rescued: 0, ld: 0, routes: 0, cold: 0, rain: 0, sun: 0, found: 0 },
  pending: [],          /* found, not yet shown to you */
  told: "",             /* the day a weather suggestion was last made */
  seen: false
};
let wx = null;          /* { kind, temp, unit } */
function save() { if (api) api.setMeta("wardrobe", { owned: st.owned, worn: st.worn, n: st.n, pending: st.pending, told: st.told, seen: st.seen }); }

/* ---------- Milestones ---------- */
function stats() {
  const rs = api.records();
  const genre = {}, days = {};
  let plays = 0, distinct = 0, top = 0, first = Infinity;
  for (const r of rs) {
    (r.genres || []).forEach((g) => { genre[g] = (genre[g] || 0) + 1; });
    plays += r.plays || 0; if (r.plays) distinct++; top = Math.max(top, r.plays || 0);
    if (r.addedAt) {
      const t = new Date(r.addedAt);
      first = Math.min(first, t.getTime());
      const d = t.getFullYear() + "-" + t.getMonth() + "-" + t.getDate();
      days[d] = (days[d] || 0) + 1;
    }
  }
  return {
    count: rs.length, genre: (g) => genre[g] || 0, genres: Object.keys(genre).length,
    haul: Math.max(0, ...Object.values(days)), plays, distinct, top,
    days: first === Infinity ? 0 : Math.floor((Date.now() - first) / DAY),
    ...st.n
  };
}
const done = (it, s) => { const [h, n] = it.prog(s); return h >= n; };

/* The weather (or the calendar, when no town is set) can earn the weather gear */
function weatherFlags() {
  const m = new Date().getMonth(), F = wx && wx.unit === "F";
  const t = wx ? wx.temp : null;
  const cold = (wx && (wx.kind === "snow" || t <= (F ? 40 : 4))) || m === 11 || m <= 1;
  const rain = (wx && (wx.kind === "rain" || wx.kind === "storm")) || m === 3;
  const sun = (wx && (wx.kind === "clear" || wx.kind === "partly") && t >= (F ? 80 : 27)) || (m >= 5 && m <= 7);
  return { cold, rain, sun };
}

/* Looks for anything newly earned. Returns the pieces just found. */
function check() {
  if (!api) return [];
  const f = weatherFlags();
  ["cold", "rain", "sun"].forEach((k) => { if (f[k]) st.n[k] = 1; });
  const s = stats();
  const found = ITEMS.filter((it) => !st.owned[it.id] && done(it, s));
  if (!found.length) return [];
  const now = new Date().toISOString();
  found.forEach((it) => { st.owned[it.id] = now; st.pending.push(it.id); });
  save();
  flag();
  /* In Lights Down he stays in his chair: it waits until the lights are up. */
  if (!api.lightsOn()) api.say(found.length === 1 ? "Found something in the crate. Tap me." : "Found a few things in the crate. Tap me.");
  return found;
}
function flag() { const s = $("spindle"); if (s) s.classList.toggle("gift", st.pending.length > 0); }

/* ---------- Dressing him ----------
   Every copy of Spindle (the sticker, the one who peels off, the one in the chair, the host) has the
   sticker's record group; each gets the same gear. */
function fx() {
  const k = wx && wx.kind;
  return {
    wet: k === "rain" || k === "storm",
    rainCheck: k === "rain" || k === "storm" || k === "snow",
    fog: k === "rain" || k === "storm" || k === "fog" || k === "snow",
    sun: k === "clear" || k === "partly"
  };
}
function layers(worn, f) {
  const out = { back: "", face: "", front: "" };
  for (const sl of ["back", "neck", "pin", "head", "eyes"]) {
    const it = byId[worn[sl]]; if (!it) continue;
    const g = '<g class="gear gear-' + it.id + '">' + artOf(it, f) + "</g>";
    if (sl === "back") out.back += g; else if (sl === "eyes") out.face += g; else out.front += g;
  }
  return out;
}
const NS = "http://www.w3.org/2000/svg";
function put(parent, cls, html, first) {
  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", "outfit " + cls);
  g.innerHTML = html;
  if (first) parent.insertBefore(g, parent.firstChild); else parent.appendChild(g);
}
function dress(bodyG, worn = st.worn) {
  bodyG.querySelectorAll(":scope > .outfit, :scope > .face > .outfit").forEach((g) => g.remove());
  const L = layers(worn, fx());
  if (L.back) put(bodyG, "o-back", L.back, true);
  const face = bodyG.querySelector(":scope > .face");
  if (L.face) put(face || bodyG, "o-face", L.face);
  if (L.front) put(bodyG, "o-front", L.front);
}
function dressAll() {
  document.querySelectorAll("svg g.body").forEach((g) => { if (!g.closest(".wd-tile")) dress(g); });
  const f = fx();
  document.documentElement.dataset.wx = wx ? wx.kind : "";
  document.documentElement.classList.toggle("wx-fog", f.fog);
}

/* ---------- Suggestions (never swaps, only says) ---------- */
function deg() { return wx ? Math.round(wx.temp) + "°" : ""; }
function suggestion() {
  const m = new Date().getMonth(), F = wx && wx.unit === "F", t = wx ? wx.temp : null, k = wx && wx.kind;
  const tries = [];
  /* A beanie in the rain already has its Rain-Check, so he leaves it be */
  if ((k === "rain" || k === "storm") && st.worn.head !== "beanie") tries.push(["souwester", k === "storm" ? "Storm out there. The sou'wester's by the door, if you want it." : "Raining. The sou'wester's by the door, if you want it."]);
  if (k === "snow" || (t != null && t <= (F ? 45 : 7))) tries.push(["beanie", (k === "snow" ? "Snowing." : "It's " + deg() + " out.") + " Beanie's on the hook if you want it."]);
  else if (!wx && (m === 11 || m <= 1)) tries.push(["beanie", "Proper winter now. Beanie's on the hook if you want it."]);
  if ((k === "clear" || k === "partly") && t != null && t >= (F ? 75 : 24)) tries.push(["shades", "Bright and " + deg() + ". Shades are on the shelf."]);
  else if (!wx && m >= 5 && m <= 7) tries.push(["shades", "Summer. Shades are on the shelf."]);
  for (const [id, line] of tries) {
    const it = byId[id];
    if (st.owned[id] && st.worn[it.slot] !== id) return { id, name: it.name, line };
  }
  return null;
}
/* Once a day at most, his menu mentions it. The wardrobe marks it whenever it applies. */
function menuAside() {
  const sg = suggestion(); if (!sg) return "";
  const today = new Date().toDateString();
  if (st.told === today) return "";
  st.told = today; save();
  return sg.line;
}

/* ---------- Gifts: shown when you next tap him ---------- */
function nextGift() {
  if (!st.pending.length) return null;
  const items = st.pending.map((id) => byId[id]).filter(Boolean);
  return {
    items,
    art: items.slice(0, 4).map((it) => mini(it, true)).join(""),
    line: items.length === 1 ? items[0].line : items.length + " things turned up: " + items.map((i) => i.name).join(", ").replace(/, ([^,]*)$/, " and $1") + ".",
    title: items.length === 1 ? items[0].name : "New gear"
  };
}
function ack(wear) {
  const items = st.pending.map((id) => byId[id]).filter(Boolean);
  st.pending = [];
  if (wear && items.length === 1) st.worn[items[0].slot] = items[0].id;
  save(); flag(); dressAll();
  return wear && items.length === 1 ? pick(items[0].wear) : "";
}

/* ---------- Little pictures of one piece on a ghost of him ---------- */
function mini(it, earned, f = {}) {
  const g = '<g class="' + (earned ? "" : "sil") + '">' + artOf(it, f) + "</g>";
  const ghost = '<circle cx="60" cy="58" r="50" fill="#45205A" stroke="#0D0511" stroke-width="3"/><circle cx="60" cy="58" r="23" fill="#331640" stroke="#0D0511" stroke-width="2"/>' +
    '<circle cx="51" cy="54" r="4" fill="#5c3a6e"/><circle cx="69" cy="54" r="4" fill="#5c3a6e"/>';
  return '<svg class="wd-mini" viewBox="-6 -22 132 162" aria-hidden="true">' + (it.slot === "back" ? g + ghost : ghost + g) + "</svg>";
}

/* ---------- The wardrobe ---------- */
document.body.insertAdjacentHTML("beforeend",
  '<div class="wd" id="wd" hidden><div class="wd-card" role="dialog" aria-modal="true" aria-labelledby="wd-h">' +
  '<div class="wd-top"><h2 id="wd-h">Spindle\'s wardrobe</h2><button class="btn small go" id="wd-done" type="button">Done</button></div>' +
  '<div class="wd-stage"><div class="wd-mirror" id="wd-mirror"></div><div class="wd-says"><p class="wd-tally" id="wd-tally"></p><p class="wd-note" id="wd-note" aria-live="polite"></p>' +
  '<button class="btn small" id="wd-bare" type="button">Take it all off</button></div></div>' +
  '<div class="wd-slots" id="wd-slots" role="tablist" aria-label="Kinds of gear"></div>' +
  '<div class="wd-grid" id="wd-grid"></div></div></div>');
const ui = { slot: "all", sugg: null, wornAtOpen: "" };
const wd = $("wd");

function open(note) {
  check();
  const art = document.querySelector("#sticker svg").cloneNode(true);
  art.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  $("wd-mirror").innerHTML = ""; $("wd-mirror").appendChild(art);
  ui.sugg = suggestion();
  ui.wornAtOpen = JSON.stringify(st.worn);
  if (st.pending.length) { st.pending = []; save(); flag(); }
  st.seen = true;
  renderSlots(); render();
  $("wd-note").textContent = note || (ui.sugg ? ui.sugg.line : pick(["Pick something. I'll wear it, within reason.", "Go on, dress me. I've seen worse.", "Everything here was earned. Some of it twice."]));
  wd.hidden = false;
  requestAnimationFrame(() => wd.classList.add("in"));
  $("wd-done").focus({ preventScroll: true });
  document.body.classList.add("wd-open");
}
function close() {
  if (wd.hidden) return;
  wd.classList.remove("in");
  document.body.classList.remove("wd-open");
  setTimeout(() => { wd.hidden = true; }, 220);
  const changed = JSON.stringify(st.worn) !== ui.wornAtOpen;
  if (changed) {
    const last = Object.values(st.worn).map((id) => byId[id]).filter(Boolean).pop();
    api.say(last ? pick(last.wear) : pick(["Back to basics. Just the record.", "Plain and simple. Like a white label."]));
  }
}
function renderSlots() {
  const tabs = [{ id: "all", label: "All" }, ...SLOTS];
  $("wd-slots").innerHTML = tabs.map((t) =>
    '<button type="button" role="tab" class="chip" data-slot="' + t.id + '" aria-selected="' + (ui.slot === t.id) + '">' + esc(t.label) + "</button>").join("");
}
function render() {
  const s = stats();
  const list = ITEMS.filter((it) => ui.slot === "all" || it.slot === ui.slot);
  const f = fx();
  $("wd-grid").innerHTML = list.map((it) => {
    const have = !!st.owned[it.id], on = st.worn[it.slot] === it.id;
    const [h, n] = it.prog(s);
    const sugg = ui.sugg && ui.sugg.id === it.id;
    const pct = Math.max(4, Math.round(Math.min(1, h / n) * 100));
    const bar = have ? "" : n > 1
      ? '<span class="wd-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span><em>' + Math.min(h, n) + " / " + n + (it.unit ? " " + it.unit : "") + "</em>"
      : "<em>Not yet</em>";
    return '<button type="button" class="wd-tile' + (have ? "" : " locked") + (on ? " on" : "") + (sugg ? " sugg" : "") + (it.seasonal ? " wx" : "") + '" data-id="' + it.id + '"' +
      ' aria-pressed="' + on + '"' + (have ? "" : ' aria-disabled="true"') + ' aria-label="' + esc(it.name + (have ? (on ? ", wearing" : ", tap to wear") : ", locked: " + it.how)) + '">' +
      (sugg ? '<span class="wd-flag">Suggested</span>' : on ? '<span class="wd-flag on">Wearing</span>' : "") +
      mini(it, have, f) + "<b>" + esc(it.name) + "</b><small>" + esc(it.how) + "</small>" + bar + "</button>";
  }).join("");
  const n = Object.keys(st.owned).length;
  $("wd-tally").textContent = n + " of " + ITEMS.length + " found";
  $("wd-bare").hidden = !Object.keys(st.worn).length;
  const m = $("wd-mirror").querySelector("g.body"); if (m) dress(m);
}
$("wd-slots").addEventListener("click", (e) => {
  const b = e.target.closest("[data-slot]"); if (!b) return;
  ui.slot = b.dataset.slot; renderSlots(); render();
});
$("wd-grid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-id]"); if (!b) return;
  const it = byId[b.dataset.id];
  if (!st.owned[it.id]) {
    const [h, n] = it.prog(stats());
    $("wd-note").textContent = it.how + ". " + (n > 1 ? (n - Math.min(h, n)) + " to go." : pick(["It'll turn up.", "Not yet. Soon, maybe."]));
    return;
  }
  if (st.worn[it.slot] === it.id) { delete st.worn[it.slot]; $("wd-note").textContent = it.name + " off."; }
  else { st.worn[it.slot] = it.id; $("wd-note").textContent = pick(it.wear); }
  if (api.feel) api.feel();
  save(); render(); dressAll();
});
$("wd-bare").addEventListener("click", () => { st.worn = {}; save(); render(); dressAll(); $("wd-note").textContent = "Just the record. Classic."; });
$("wd-done").addEventListener("click", close);
wd.addEventListener("click", (e) => { if (e.target === wd) close(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !wd.hidden) close(); });

/* ---------- Hooking up ---------- */
export async function initWardrobe(a) {
  api = a;
  const saved = await api.getMeta("wardrobe", null);
  if (saved) Object.assign(st, saved, { n: { ...st.n, ...(saved.n || {}) } });
  check();
  dressAll();
}
export const wardrobe = {
  open, close, check, nextGift, ack, menuAside, suggestion, dressAll,
  get count() { return Object.keys(st.owned).length; }, total: ITEMS.length,
  get isOpen() { return !wd.hidden; },
  hasGift: () => st.pending.length > 0,
  /* Things the milestones need that the records alone don't show */
  played(r, beforeLast, beforePlays, addedAt) {
    const h = new Date().getHours();
    if (h < 4) st.n.late++;
    const since = beforeLast ? Date.now() - new Date(beforeLast).getTime() : (!beforePlays && addedAt ? Date.now() - new Date(addedAt).getTime() : 0);
    if (since > 182 * DAY) st.n.rescued++;
    save(); check();
  },
  lightsDown() { st.n.ld++; save(); check(); },
  routeDone() { st.n.routes++; save(); check(); },
  /* Hide and seek: returns how many times he's been found */
  found() { st.n.found = (st.n.found || 0) + 1; save(); check(); return st.n.found; },
  setWeather(w) { wx = w || null; check(); dressAll(); },
  /* For a backup file, and to put it back from one */
  dump: () => ({ owned: st.owned, worn: st.worn, n: st.n }),
  restore(d) { if (!d) return; Object.assign(st, { owned: d.owned || {}, worn: d.worn || {}, n: { ...st.n, ...(d.n || {}) }, pending: [] }); save(); dressAll(); },
  /* Preview only */
  _st: st, _items: ITEMS,
  _grant(ids) {
    const now = new Date().toISOString();
    ids.forEach((id) => { if (!st.owned[id]) { st.owned[id] = now; st.pending.push(id); } });
    save(); flag();
    if (st.pending.length) api.say(st.pending.length === 1 ? "Found something in the crate. Tap me." : "Found a few things in the crate. Tap me.");
  },
  _reset() { Object.assign(st, { owned: {}, worn: {}, pending: [], told: "", n: { late: 0, rescued: 0, ld: 0, routes: 0, cold: 0, rain: 0, sun: 0, found: 0 } }); save(); check(); dressAll(); }
};
