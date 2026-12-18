/* "Something for right now": Spindle matches the weather and the hour to genres and styles,
   then picks from your crate, favouring records you haven't played lately. Pure functions, no DOM. */

const pick = (a) => a[Math.floor(Math.random() * a.length)];

/* The part of the day, by the clock on the phone */
export function slotOf(hour) {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "late";
}

/* Weather a step further: a clear or partly cloudy day splits into hot and mild; very cold adds "cold". */
function feel(w) {
  if (!w) return [];
  const hot = w.unit === "F" ? w.temp >= 80 : w.temp >= 27;
  const cold = w.unit === "F" ? w.temp <= 40 : w.temp <= 4;
  const out = [];
  if (w.kind === "clear" || w.kind === "partly") out.push(hot ? "hot" : "mild");
  else out.push(w.kind);
  if (cold) out.push("cold");
  return out;
}

/* What suits each moment. Genres are Discogs genres; styles are Discogs styles. Numbers are how strongly. */
const SUITS = {
  morning: { g: { "Jazz": 2, "Folk": 2, "Classical": 2, "Funk / Soul": 1 }, s: { "Bossa Nova": 3, "Ambient": 2, "Soft Rock": 2, "Acoustic": 2, "Cool Jazz": 2, "Folk": 1 } },
  afternoon: { g: { "Pop": 2, "Rock": 2, "Funk / Soul": 2, "Latin": 2, "Reggae": 2 }, s: { "Disco": 2, "Indie Rock": 1, "Power Pop": 2 } },
  evening: { g: { "Jazz": 2, "Funk / Soul": 2, "Hip Hop": 2, "Rock": 1, "Electronic": 1 }, s: { "Soul": 2, "Swing": 1, "Funk": 2 } },
  late: { g: { "Jazz": 2, "Blues": 2, "Electronic": 1 }, s: { "Ambient": 3, "Downtempo": 3, "Trip Hop": 3, "Shoegaze": 2, "Dream Pop": 2, "Cool Jazz": 2, "Slowcore": 2 } },
  rain: { g: { "Blues": 3, "Jazz": 2, "Folk": 1, "Funk / Soul": 1 }, s: { "Shoegaze": 3, "Slowcore": 3, "Dream Pop": 2, "Ambient": 2, "Trip Hop": 2 } },
  storm: { g: { "Rock": 2 }, s: { "Hard Rock": 3, "Heavy Metal": 3, "Doom Metal": 3, "Stoner Rock": 3, "Prog Rock": 2, "Industrial": 2 } },
  snow: { g: { "Classical": 3, "Jazz": 2, "Folk": 2 }, s: { "Ambient": 2, "Chamber Music": 2, "Modern Classical": 2 } },
  fog: { g: { "Electronic": 1 }, s: { "Ambient": 3, "Post Rock": 3, "Shoegaze": 2, "Dream Pop": 2 } },
  cloudy: { g: { "Rock": 1 }, s: { "Indie Rock": 2, "Shoegaze": 2, "Post-Punk": 2, "Folk Rock": 1, "New Wave": 1 } },
  hot: { g: { "Latin": 3, "Reggae": 3, "Funk / Soul": 2, "Pop": 1 }, s: { "Salsa": 2, "Disco": 2, "Surf": 3, "Bossa Nova": 2, "Cumbia": 2 } },
  mild: { g: { "Pop": 2, "Rock": 1, "Folk": 1 }, s: { "Soft Rock": 2, "Power Pop": 2, "Indie Pop": 2, "Folk Rock": 1 } },
  cold: { g: { "Funk / Soul": 2, "Jazz": 1 }, s: { "Soul": 2 } }
};

/* Why he picked it, said after the record's name */
const WHY = {
  morning: ["Something gentle while the coffee kicks in.", "Easy start. The loud stuff can wait till noon."],
  afternoon: ["Afternoon wants a bit of bounce.", "Middle of the day. Something with a pulse."],
  evening: ["Evening. Prime listening hours. This earns them.", "Lights down a notch, this on."],
  late: ["Late enough for something low and slow.", "This is a late-night record. Headphones optional."],
  rain: ["Rain wants something slow and a bit moody.", "Wet out. This is a wet-window record."],
  storm: ["Thunder outside. Match it.", "Storm's going. Drown it out properly."],
  snow: ["Snow outside. Something quiet and warm.", "Nobody's going anywhere. Side B, then side A again."],
  fog: ["Foggy out. Something that drifts.", "Can't see the end of the street. Good. Neither can this record."],
  cloudy: ["Grey sky. Grey-sky record.", "Overcast. Suits a guitar with some fuzz on it."],
  hot: ["Hot out. Windows open, this on.", "Too warm to sit still. Don't."],
  mild: ["Nice out. Something easy and bright.", "Good weather, good record. Not complicated."],
  cold: ["Cold out. Something warm to compensate.", "Chilly. This one heats the room."]
};
const NOTHING = ["Nothing in the crate is a perfect fit, so I went with my gut.", "No obvious match, so here's an underplayed one."];

function genreKey(g) { return g && g.startsWith("Folk") ? "Folk" : g; }

/* How well a record suits the moment, and which part of the moment it suits most */
function scoreFor(r, factors) {
  let total = 0, best = null, bestPts = 0;
  for (const f of factors) {
    const t = SUITS[f]; if (!t) continue;
    let pts = 0;
    for (const g of r.genres || []) pts = Math.max(pts, t.g[genreKey(g)] || 0);
    for (const st of r.styles || []) pts = Math.max(pts, t.s[st] || 0);
    /* The weather counts a bit more than the clock */
    if (f !== "morning" && f !== "afternoon" && f !== "evening" && f !== "late") pts *= 1.25;
    total += pts;
    if (pts > bestPts) { bestPts = pts; best = f; }
  }
  return { total, best };
}

/* A short line on the moment itself: "Raining, 54° this evening." */
export function describe(w, hour) {
  const slot = slotOf(hour);
  const when = { morning: "this morning", afternoon: "this afternoon", evening: "this evening", late: "late tonight" }[slot];
  if (!w) return "";
  const word = { clear: "Clear", partly: "Bit of cloud", cloudy: "Grey out", rain: "Raining", storm: "Thunder about", snow: "Snowing", fog: "Foggy" }[w.kind] || "Out there";
  return word + ", " + w.temp + "° " + when + ".";
}

/* Picks a record for right now. records: the crate. skip: ids not to pick (already said no, last pick).
   Returns { record, why } or null for an empty crate. */
export function recommend(records, w, hour, skip = new Set()) {
  const pool = records.filter((r) => r.title && !skip.has(r.id));
  const list = pool.length ? pool : records.filter((r) => r.title);
  if (!list.length) return null;
  const factors = [slotOf(hour), ...feel(w)];
  const now = Date.now(), DAY = 86400000;
  const scored = list.map((r) => {
    const s = scoreFor(r, factors);
    let fresh = 0;
    if (!r.plays) fresh = 1;
    else if (r.lastPlayed && now - new Date(r.lastPlayed).getTime() > 30 * DAY) fresh = 1;
    else if (r.lastPlayed && now - new Date(r.lastPlayed).getTime() < 2 * DAY) fresh = -3;
    return { r, s, score: s.total + fresh + Math.random() * 0.8 };
  }).sort((a, b) => b.score - a.score);
  /* A little variety: one of the top few, not always the very top */
  const top = scored.slice(0, Math.min(4, scored.length)).filter((x) => x.score >= scored[0].score - 1.5);
  const chosen = pick(top);
  const why = chosen.s.best && chosen.s.total > 0 ? pick(WHY[chosen.s.best]) : pick(NOTHING);
  return { record: chosen.r, why };
}

/* Greeting for any weather at all, for when the app opens */
export function weatherGreeting(w, hour, town = "") {
  if (!w) return "";
  const slot = slotOf(hour);
  const f = feel(w)[0];
  const lines = {
    rain: ["Raining out. Perfect excuse to stay in and flip records.", "Rain on the window. Something slow and moody suits it."],
    storm: ["Thunder outside. Match it or drown it out. Your call.", "Storm's going. Good night for something with a lot of drums."],
    snow: ["Snowing. Nobody's expecting you anywhere. Side B, then.", "Snow outside. Warm record, warm drink. That's the plan."],
    fog: ["Foggy out. Good weather for records that drift."],
    cloudy: ["Grey out. Good light for reading liner notes.", "Overcast. Guitar-with-fuzz weather."],
    hot: ["Hot one. Windows open, something with a groove.", "Too warm to do much. Except put a record on."],
    mild: slot === "late" || slot === "evening"
      ? ["Clear night. Something warm and unhurried.", "Nice evening out. Leave the window open a crack."]
      : ["Nice out. Something easy and bright.", "Good weather. Good excuse."]
  }[f] || [];
  if (!lines.length) return "";
  return w.temp + "°" + (town ? " in " + town : "") + ". " + pick(lines);
}
