/* Spindle notices your listening. He keeps a short diary of what went on the platter (the play log)
   and, now and then, says something about it: a run of one genre, an old favourite coming back,
   the same record three times in a week, a corner of the shelf going dusty.
   - onPlay(): one line for the moment the needle drops, or "" when nothing stands out.
   - standing(): things that are true of your listening lately, for when the app opens or
     "Tell me something". Each has a key, so the same remark isn't made twice in a fortnight.
   Pure functions, no DOM. The log is [{ id, at }] oldest first, capped at LOG_MAX entries. */
import { idleDays } from "./dust.js";

const DAY = 864e5;
export const LOG_MAX = 400;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const ORD = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
const num = (n) => (n < NUM.length ? NUM[n] : String(n));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const t = (iso) => { const v = iso ? new Date(iso).getTime() : 0; return isNaN(v) ? 0 : v; };

/* The broad genre, as he'd say it out loud */
export function genreOf(r) {
  const g = (r && r.genres && r.genres[0]) || "";
  return g.startsWith("Folk") ? "Folk" : g;
}
const SPOKEN = { "Funk / Soul": "soul", "Hip Hop": "hip hop", "Stage & Screen": "soundtrack", "Folk": "folk", "Non-Music": "spoken word", "Children's": "kids'", "Brass & Military": "brass band" };
const spoken = (g) => SPOKEN[g] || g.toLowerCase();

/* "since August", "since last August", "since March 2024" */
function since(ms, now) {
  const d = new Date(ms), n = new Date(now);
  const m = MONTHS[d.getMonth()];
  if (d.getFullYear() === n.getFullYear()) return "since " + m;
  if (d.getFullYear() === n.getFullYear() - 1 && d.getMonth() > n.getMonth()) return "since last " + m;
  return "since " + m + " " + d.getFullYear();
}
function ageWords(days) {
  if (days < 60) return Math.round(days / 7) + " weeks";
  if (days < 365) return num(Math.round(days / 30)) + " months";
  const y = Math.round(days / 365);
  return y === 1 ? "a year" : num(y) + " years";
}

/* ---------- The log ---------- */
export function addPlay(log, id, at = new Date().toISOString()) {
  const out = (log || []).concat({ id, at });
  return out.length > LOG_MAX ? out.slice(out.length - LOG_MAX) : out;
}
/* A first log, from what the records already know: one entry for each record's last play. */
export function seedLog(records) {
  return records.filter((r) => r.lastPlayed).map((r) => ({ id: r.id, at: r.lastPlayed }))
    .sort((a, b) => t(a.at) - t(b.at)).slice(-LOG_MAX);
}
/* Two logs together (a restore), without doubles */
export function mergeLogs(a, b) {
  const seen = new Set(), out = [];
  for (const e of (a || []).concat(b || [])) {
    if (!e || !e.id || !e.at) continue;
    const k = e.id + "|" + e.at;
    if (!seen.has(k)) { seen.add(k); out.push(e); }
  }
  return out.sort((x, y) => t(x.at) - t(y.at)).slice(-LOG_MAX);
}

/* The latest run of plays: newest first, with no gap over a day and a half between them */
function session(log, byId) {
  const out = [];
  for (let i = log.length - 1; i >= 0; i--) {
    const r = byId.get(log[i].id);
    if (!r) continue;
    if (out.length && t(out[out.length - 1].at) - t(log[i].at) > 1.5 * DAY) break;
    out.push({ r, at: log[i].at });
  }
  return out;
}

/* ---------- Not saying the same thing twice ----------
   The last few dozen lines he's said, so a line isn't repeated until most of the others have had a turn.
   The app loads and saves this list (remember / recall). */
let recent = [];
export function recall(list) { recent = Array.isArray(list) ? list.slice(-40) : []; }
export function remember() { return recent.slice(); }
function choose(lines) {
  const fresh = lines.filter((l) => !recent.includes(l));
  const line = pick(fresh.length ? fresh : lines);
  recent = recent.filter((l) => l !== line).concat(line).slice(-40);
  return line;
}

/* ---------- Lines for a genre run ---------- */
const RUN = {
  Jazz: ["{N} jazz record in a row. Good run.", "Jazz again. That's {n} in a row. The room's starting to feel like a late-night club.", "{N} jazz record tonight. Horns all evening, then."],
  Rock: ["{N} rock record in a row. Guitars are winning tonight.", "Rock again. That's {n} straight. Volume's earned it."],
  Electronic: ["{N} electronic record in a row. The drum machine's doing overtime.", "Electronic again. {n} in a row. Nice steady pulse to the evening."],
  Classical: ["{N} classical record in a row. Very civilised.", "Classical again. {n} in a row. I've started saying \u201cmovement\u201d instead of \u201cside\u201d."],
  "Hip Hop": ["{N} hip hop record in a row. The low end is earning its keep.", "Hip hop again. {n} in a row. Good beats tonight."],
  "Funk / Soul": ["{N} soul record in a row. Can't fault the taste.", "Soul again. {n} in a row. Nobody in here is sitting still."],
  Folk: ["{N} folk record in a row. Quiet, thoughtful sort of evening.", "Folk again. {n} in a row. Somebody light a candle."],
  Blues: ["{N} blues record in a row. Good blues night.", "Blues again. {n} in a row. I'll put the kettle on."],
  Pop: ["{N} pop record in a row. Nothing wrong with a good hook.", "Pop again. {n} in a row. Choruses all the way down."],
  Latin: ["{N} Latin record in a row. The rug's getting a workout.", "Latin again. {n} in a row. Somebody move the coffee table."],
  Reggae: ["{N} reggae record in a row. Unhurried. I approve.", "Reggae again. {n} in a row. Nobody's rushing anywhere."]
};
const RUN_ANY = ["{N} {g} record in a row. You've found a lane.", "{G} again. {n} in a row. It suits the day."];
const RUN_LONG = ["That's {n} {g} records straight. Practically a residency.", "{n} {g} records on the bounce. This is a proper deep dive."];

/* ---------- On the needle drop ---------- */
/* r: the record just put on (already counted). before: { last, plays } from before this play.
   log: the play log, including this play. Returns { key, line } or null. */
export function onPlay(r, before, records, log, now = Date.now()) {
  const byId = new Map(records.map((x) => [x.id, x]));
  const lastMs = t(before.last), gapDays = lastMs ? (now - lastMs) / DAY : 0;
  const addedDays = r.addedAt ? (now - t(r.addedAt)) / DAY : 0;
  const when = lastMs ? since(lastMs, now) : "";

  /* An old favourite back after a long while */
  if (before.plays >= 3 && gapDays > 90) {
    return { key: "back", line: choose([
      "Haven't heard this " + when + ". Welcome back, old friend.",
      "This one, " + when.replace("since", "not since") + ". Good to have it back.",
      cap(ageWords(gapDays)) + " off the platter and it still sounds like home.",
      "An old favourite. Been a while. Let's hear it properly."
    ]) };
  }
  /* Something played before, but not for ages: the dust coming off */
  if (before.plays >= 1 && gapDays > 120) {
    return { key: "dusted", line: choose([
      "Last on " + ageWords(gapDays) + " ago. Nice to give it some air.",
      "Not played " + when + ". It's been waiting patiently.",
      "Back off the shelf after " + ageWords(gapDays) + ". Good call."
    ]) };
  }
  /* A first spin after a long wait */
  if (!before.plays && addedDays > 90) {
    return { key: "wait", line: choose([
      cap(ageWords(addedDays)) + " on the shelf before its first spin. Patient record.",
      "Took " + ageWords(addedDays) + " to get round to this one. Let's see if it was worth the wait.",
      "First spin, finally. It's been on the shelf " + ageWords(addedDays) + "."
    ]) };
  }

  /* The same record, again and again */
  const week = log.filter((e) => e.id === r.id && now - t(e.at) < 7 * DAY).length;
  if (week === 3) return { key: "again", line: choose(["Third time this week. This one's got its hooks in you.", "Three spins in seven days. The grooves are getting to know you.", "Again? Fair enough. Third time this week."]) };
  if (week === 5) return { key: "again", line: choose(["Five times this week. Proper favourite now.", "Fifth spin this week. I'm starting to know the words."]) };

  const run = session(log, byId);
  const n = run.length;

  /* Same artist, back to back */
  let a = 0;
  while (a < n && run[a].r.artist && run[a].r.artist === r.artist) a++;
  if (a === 3) return { key: "artist", line: choose(["Three by " + r.artist + " back to back. A proper retrospective.", "That's three " + r.artist + " in a row. Going deep.", r.artist + " again. Three in a row. Fine company."]) };

  /* A run of one genre: said on the 3rd, 5th and 8th */
  const g = genreOf(r);
  let k = 0;
  if (g) while (k < n && genreOf(run[k].r) === g) k++;
  if (g && (k === 3 || k === 5)) {
    const line = choose(RUN[g] || RUN_ANY).replace("{N}", ORD[k]).replace("{n}", num(k)).replace("{G}", cap(spoken(g))).replace("{g}", spoken(g));
    return { key: "run", line };
  }
  if (g && k === 8) return { key: "run", line: choose(RUN_LONG).replace("{n}", cap(num(k))).replace("{g}", spoken(g)) };

  /* Five plays, five genres */
  if (n === 5) {
    const gs = new Set(run.map((x) => genreOf(x.r)).filter(Boolean));
    if (gs.size === 5) return { key: "mix", line: choose(["Five records, five genres. Well-rounded evening.", "Five different genres in five records. Nice tour of the shelf."]) };
  }

  /* A long day of it */
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const todayN = log.filter((e) => t(e.at) >= today.getTime()).length;
  const h = new Date(now).getHours();
  if (h < 5) {
    const late = log.filter((e) => t(e.at) >= today.getTime() && new Date(t(e.at)).getHours() < 5).length;
    if (late === 3) return { key: "late", line: choose(["Third one past midnight. Best hours for listening, honestly.", "Three after midnight. Keep it low for the neighbours."]) };
  }
  if (todayN === 5) return { key: "day", line: choose(["Fifth record today. Good day for it.", "Five today. Proper listening day."]) };
  if (todayN === 8) return { key: "day", line: choose(["Eight today. That's a full day at the turntable.", "Record number eight today. Glad of the company."]) };
  return null;
}

/* ---------- Things true of your listening lately ---------- */
/* Returns [{ key, lines }]. The app picks one that hasn't been said lately. */
export function standing(records, log, now = Date.now()) {
  const out = [];
  const byId = new Map(records.map((x) => [x.id, x]));
  const month = log.filter((e) => now - t(e.at) < 30 * DAY && byId.has(e.id));
  const played = (r) => t(r.lastPlayed);

  /* One record on repeat this month */
  const counts = new Map();
  for (const e of month) counts.set(e.id, (counts.get(e.id) || 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 4) {
    const r = byId.get(top[0]), c = num(top[1]);
    out.push({ key: "repeat:" + r.id, lines: ([r.title + ", " + c + " times this month. The needle could find its own way by now.", "You've put on " + r.title + " " + c + " times this month. Record of the month, I'd say."]) });
  }

  /* One genre most of the month */
  if (month.length >= 6) {
    const gc = new Map();
    for (const e of month) { const g = genreOf(byId.get(e.id)); if (g) gc.set(g, (gc.get(g) || 0) + 1); }
    const [g, c] = [...gc].sort((a, b) => b[1] - a[1])[0] || [];
    if (g && c / month.length >= 0.6) out.push({ key: "lane:" + g, lines: (["Mostly " + spoken(g) + " this month. " + cap(num(c)) + " of your last " + num(month.length) + ". You know what you like.", "It's been a " + spoken(g) + " month. " + cap(num(c)) + " of " + num(month.length) + " plays."]) });
  }

  /* Your most-played record, gone quiet */
  const fav = records.filter((r) => r.plays >= 5).sort((a, b) => b.plays - a.plays)[0];
  if (fav && now - played(fav) > 90 * DAY) {
    const w = since(played(fav), now);
    out.push({ key: "favquiet:" + fav.id, lines: (["Your most played record, " + fav.title + ", hasn't been on " + w + ". Might be time.", fav.title + " is still your most played, but it hasn't been on " + w + ". Miss it?"]) });
  }

  /* A corner of the shelf gone dusty: every record in a genre idle 4 months, while others get played */
  if (month.length >= 3) {
    const groups = new Map();
    for (const r of records) { const g = genreOf(r); if (g) (groups.get(g) || groups.set(g, []).get(g)).push(r); }
    const dusty = [...groups].filter(([, rs]) => rs.length >= 3 && rs.every((r) => idleDays(r) > 120))
      .sort((a, b) => b[1].length - a[1].length)[0];
    if (dusty) {
      const [g, rs] = dusty, lastMs = Math.max(...rs.map(played));
      out.push({ key: "dustcorner:" + g, lines: lastMs
        ? (["Your " + spoken(g) + " records haven't moved " + since(lastMs, now) + ". That corner's getting dusty.", "Nothing " + spoken(g) + " has been on " + since(lastMs, now) + ". Worth a visit sometime."])
        : ["None of your " + num(rs.length) + " " + spoken(g) + " records has been played yet. That corner's gathering dust."] });
    }
  }

  /* An artist you collect, gone quiet */
  const artists = new Map();
  for (const r of records) if (r.artist && !/^various/i.test(r.artist)) (artists.get(r.artist) || artists.set(r.artist, []).get(r.artist)).push(r);
  const quiet = [...artists].filter(([, rs]) => rs.length >= 3 && rs.every((r) => idleDays(r) > 120) && rs.some((r) => r.plays))
    .sort((a, b) => b[1].length - a[1].length)[0];
  if (quiet) {
    const [name, rs] = quiet, w = since(Math.max(...rs.map(played)), now);
    out.push({ key: "artistquiet:" + name, lines: (["You've got " + num(rs.length) + " " + name + " records and none has been on " + w + ".", "No " + name + " " + w + ", and you own " + num(rs.length) + ". Could be a good night for one."]) });
  }

  /* Never played, a while on the shelf */
  const never = records.filter((r) => !r.plays && r.title && (now - t(r.addedAt)) / DAY > 30);
  if (never.length >= 5) out.push({ key: "never", lines: ([cap(num(never.length)) + " records on the shelf you haven't played yet. Plenty to discover.", "Still " + num(never.length) + " records waiting for their first spin. No rush."]) });

  /* How much of the shelf gets used */
  if (records.length >= 12) {
    const used = records.filter((r) => now - played(r) < 90 * DAY).length;
    if (used && used / records.length < 0.4) out.push({ key: "coverage", lines: (["You've played " + num(used) + " of your " + num(records.length) + " records in the last three months. Lots of shelf left to explore.", num(used).replace(/^./, (c) => c.toUpperCase()) + " of " + num(records.length) + " records have been on lately. The rest are ready when you are."]) });
  }
  return out;
}

/* A remark not made in the last fortnight. memory: { key: iso, __lastKind }. */
export function fresh(list, memory = {}, now = Date.now()) {
  const ok = list.filter((x) => !memory[x.key] || now - t(memory[x.key]) > 14 * DAY);
  /* A different kind of remark from last time, where there's a choice, then any of them at random */
  const kind = (x) => x.key.split(":")[0];
  const other = ok.filter((x) => kind(x) !== memory.__lastKind);
  const pickFrom = other.length ? other : ok;
  const x = pickFrom.length ? pick(pickFrom) : null;
  return x && { key: x.key, line: choose(x.lines) };
}
