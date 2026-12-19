/* "Tell me something": Spindle digs one fact out of what the app already knows about a record
   (year, label, pressing, styles, track list, plays) and, where it's interesting, how it sits in the rest
   of the crate. No network calls. Pure functions, no DOM. */

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DECADES = { 1950: "fifties", 1960: "sixties", 1970: "seventies", 1980: "eighties", 1990: "nineties", 2000: "noughties", 2010: "twenty-tens", 2020: "twenty-twenties" };
const DAY = 864e5;

/* "9:12" -> 552 seconds, or 0 */
function secs(d) {
  const p = String(d || "").split(":").map(Number);
  if (p.some((x) => Number.isNaN(x)) || !p.length || !d) return 0;
  return p.reduce((a, x) => a * 60 + x, 0);
}
const yearOf = (r) => Number(r.year) || 0;
const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");

/* Every fact this record supports, as short lines in Spindle's voice. */
export function factsAbout(r, all = []) {
  const out = [];
  const others = all.filter((x) => x !== r && x.id !== r.id);
  const y = yearOf(r);

  /* When it's from, and where that sits in the crate */
  if (y) {
    const years = all.map(yearOf).filter(Boolean);
    const age = new Date().getFullYear() - y;
    if (years.length > 3 && y === Math.min(...years)) out.push("Oldest record in your crate. " + y + ". It's seen things.");
    else if (years.length > 3 && y === Math.max(...years)) out.push("Newest pressing you've got, from " + y + ". Still learning the shelf.");
    else if (age >= 40) out.push("Came out in " + y + ". That's " + age + " years of people putting it on.");
    const sameYear = others.filter((x) => yearOf(x) === y);
    if (sameYear.length) { const o = pick(sameYear); out.push("Same year as " + o.title + " by " + o.artist + ". " + y + " was busy in your crate."); }
    const dec = Math.floor(y / 10) * 10, inDec = all.filter((x) => Math.floor(yearOf(x) / 10) * 10 === dec).length;
    if (DECADES[dec] && inDec > 2) out.push("One of " + inDec + " records from the " + DECADES[dec] + " in your crate. You have a type.");
    else if (DECADES[dec] && inDec === 1) out.push("Your only record from the " + DECADES[dec] + ". Lonely decade.");
  }

  /* Label and catalogue number */
  if (r.label) {
    const same = others.filter((x) => x.label && x.label === r.label).length;
    if (same) {
      out.push("On " + r.label + ". You've got " + plural(same, "other") + " on that label. Loyal.");
      if (r.catno) out.push("Catalogue number " + r.catno + ". Useful if you ever go hunting for another pressing.");
    } else out.push("Released on " + r.label + (r.catno ? ", catalogue number " + r.catno : "") + ". Only one from them on your shelf.");
  }

  /* Where it was released */
  if (r.country) out.push(r.country === "Unknown" ? "Discogs doesn't know where it was pressed. A mystery copy." : "This pressing came out in " + (/^(US|UK|USA|Netherlands|UK & Europe)$/.test(r.country) ? "the " : "") + r.country + ".");

  /* The vinyl itself */
  if (r.vinylText && /colou?r|clear|splatter|marble|swirl|transparent|red|blue|green|yellow|white|pink|orange|purple|gold|silver/i.test(r.vinylText)) {
    out.push("It's pressed on " + r.vinylText.toLowerCase() + " vinyl. Hold it up to the light sometime.");
  }
  if (/2×|3×|4×/.test(r.format || "")) out.push("More than one disc in there. Pace yourself.");
  else if (/gatefold/i.test(r.format || "")) out.push("Gatefold sleeve. Open it up, there's usually something inside worth reading.");

  /* Styles, and how many share them */
  const styles = r.styles || [];
  if (styles.length) {
    const s = pick(styles), n = others.filter((x) => (x.styles || []).includes(s)).length;
    out.push("Discogs files it under " + styles.slice(0, 3).join(", ") + "." + (n ? " " + plural(n, "other record") + " of yours " + (n === 1 ? "is" : "are") + " " + s + " too." : " Nothing else of yours is " + s + "."));
  }

  /* The track list */
  const tl = (r.tracklist || []).filter((t) => t.title);
  if (tl.length) {
    const timed = tl.filter((t) => secs(t.dur));
    const total = timed.reduce((a, t) => a + secs(t.dur), 0);
    if (timed.length) {
      const long = timed.reduce((a, t) => (secs(t.dur) > secs(a.dur) ? t : a));
      if (secs(long.dur) >= 360) out.push("Longest track is \u201c" + long.title + "\u201d at " + long.dur + ". Don't put the kettle on, you'll miss half of it.");
      const short = timed.reduce((a, t) => (secs(t.dur) < secs(a.dur) ? t : a));
      if (secs(short.dur) && secs(short.dur) < 120) out.push("\u201c" + short.title + "\u201d is only " + short.dur + ". Blink and the needle's moved on.");
    }
    if (total > 600) out.push(plural(tl.length, "track") + ", about " + Math.round(total / 60) + " minutes all in.");
    else out.push(plural(tl.length, "track") + " on it." + (tl.length >= 14 ? " They didn't leave much room in the run-out." : ""));
    const sides = new Set(tl.map((t) => (t.pos || "").match(/^[A-Z]/)).filter(Boolean).map((m) => m[0]));
    if (sides.size > 2) out.push(plural(sides.size, "side") + " to get through. Side " + [...sides].pop() + " is where they hide the odd one.");
    const opener = tl[0];
    if (opener && opener.title) out.push("Opens with \u201c" + opener.title + "\u201d. First track sets the terms.");
  }

  /* Its life on your shelf */
  const byArtist = others.filter((x) => x.artist && x.artist === r.artist).length;
  if (byArtist) out.push("You've got " + plural(byArtist, "other record") + " by " + r.artist + ". Getting serious.");
  if (r.plays) out.push("You've put it on " + (r.plays === 1 ? "once" : r.plays === 2 ? "twice" : r.plays + " times") + ". " + (r.plays >= 5 ? "Proper favourite." : "Still getting acquainted."));
  else out.push("Never played. Not once. Just saying.");
  if (r.addedAt) {
    const d = new Date(r.addedAt), days = (Date.now() - d) / DAY;
    out.push(days < 7 ? "Joined the crate this week. Still has that new-sleeve smell." : "Joined the crate in " + MONTHS[d.getMonth()] + " " + d.getFullYear() + ".");
  }
  return out;
}

/* One fact, avoiding the ones already said this session. */
const said = new Set();
export function factFor(r, all) {
  const f = factsAbout(r, all);
  if (!f.length) return "Not much on the sleeve about this one. Discogs might know more.";
  let fresh = f.filter((x) => !said.has(x));
  if (!fresh.length) { f.forEach((x) => said.delete(x)); fresh = f; }
  const line = pick(fresh);
  said.add(line);
  return line;
}
