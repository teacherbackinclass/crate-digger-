/* The backup reminder. The records only live on this phone, so now and then Spindle suggests saving a copy.
   He never pops up for it: a little tag sits on his sticker while one is due, and he brings it up when you
   tap him, at most once a day. "Next week" snoozes it for seven days. */

let api = null;
const DAY = 86400000;
const $ = (id) => document.getElementById(id);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const BACKUP_EVERY = 30;   /* days between backups, once something has changed */
export const BIG_HAUL = 15;       /* new records since the last backup that are worth one sooner */
export const FIRST_AFTER = 3;     /* days after the first record before the very first nudge */
export const FIRST_HAUL = 10;     /* or this many records, whichever comes first */
export const SNOOZE = 7;          /* days for "Next week" */

const st = { last: null, snooze: 0, asked: "" };
const today = () => new Date(api.now()).toDateString();
const t = (iso) => (iso ? new Date(iso).getTime() : 0);

/* Why a backup is due right now, or null. { kind: "first" | "haul" | "time", days, fresh } */
export function dueReason() {
  if (!api) return null;
  const now = api.now();
  const recs = api.records();
  if (!recs.length || now < st.snooze) return null;
  if (!st.last) {
    const first = Math.min(...recs.map((r) => t(r.addedAt) || now));
    return recs.length >= FIRST_HAUL || now - first >= FIRST_AFTER * DAY ? { kind: "first", days: 0, fresh: recs.length } : null;
  }
  const last = t(st.last);
  const days = Math.floor((now - last) / DAY);
  const fresh = recs.filter((r) => t(r.addedAt) > last).length;
  const played = recs.some((r) => t(r.lastPlayed) > last || t(r.dustedAt) > last);
  if (fresh >= BIG_HAUL && days >= 1) return { kind: "haul", days, fresh };
  if (days >= BACKUP_EVERY && (fresh || played)) return { kind: "time", days, fresh };
  return null;
}

/* What he says about it, in his own dry way. */
function lineFor(why) {
  const n = why.fresh, recs = n === 1 ? "1 new record" : n + " new records";
  if (why.kind === "first") return pick([
    "Everything you've scanned lives on this phone and nowhere else. One backup and a dropped phone is just a bad day.",
    "No backup yet. The crate's only on this phone. I'd rather it wasn't."
  ]);
  if (why.kind === "haul") return pick([
    recs + " since the last backup. A haul like that deserves a copy somewhere that isn't this phone.",
    recs + " since you last saved a copy. Nice digging. Let's not lose it."
  ]);
  return pick([
    "Last backup was " + why.days + " days ago." + (n ? " " + recs + " since then." : "") + " Nothing urgent. Just good habits.",
    why.days + " days since the last backup. Records keep. Phones don't always."
  ]);
}

/* For his menu: once a day, if one is due, { title, line }. Asking counts as today's ask. */
function ask() {
  const why = dueReason();
  if (!why || st.asked === today()) return null;
  st.asked = today();
  api.setMeta("backupAsked", st.asked);
  return { title: why.kind === "first" ? "Back up the crate?" : "Time for a backup?", line: lineFor(why) };
}
function snooze() {
  st.snooze = api.now() + SNOOZE * DAY;
  api.setMeta("backupSnooze", st.snooze);
  flag();
  return pick(["Next week, then. I'll make a note on the sleeve.", "Fine. Seven days. I'm counting."]);
}
/* Saves one through the app's own Save a backup. Resolves with what he says after. */
async function save() {
  const how = await api.save();
  if (how === "cancelled") return pick(["No rush. It'll keep until tomorrow.", "Changed your mind. Fair. I'll ask another day."]);
  return pick(["Done. That's the crate in two places now.", "Saved. Put it somewhere that isn't this phone and we're square."]);
}
/* Called by the app after any backup, from Settings or from him. */
function saved(iso) { st.last = iso; st.snooze = 0; api.setMeta("backupSnooze", 0); flag(); }

/* The little tag on his sticker while one is due */
function flag() { const s = $("spindle"); if (s) s.classList.toggle("backup-due", !!dueReason()); }

export async function initBackup(a) {
  api = { now: () => Date.now(), ...a };
  st.last = await api.getMeta("lastBackup", null);
  st.snooze = Number(await api.getMeta("backupSnooze", 0)) || 0;
  st.asked = await api.getMeta("backupAsked", "");
  flag();
}

export const backup = { ask, snooze, save, saved, flag, dueReason };
