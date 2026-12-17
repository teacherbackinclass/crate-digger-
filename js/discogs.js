/* Discogs lookups. Discogs allows about 60 requests a minute with a personal token,
   so every call goes through one queue. User-started lookups jump ahead of background work. */

const API = "https://api.discogs.com";
let token = "";
let lastCall = 0;
const queue = [];
let running = false;
const listeners = new Set();

export class ApiError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}

export function setToken(t) { token = (t || "").trim(); }
export function hasToken() { return !!token; }
export function onQueueChange(fn) { listeners.add(fn); }
export function queueSize() { return queue.length + (running ? 1 : 0); }
function notify() { listeners.forEach((fn) => { try { fn(queueSize()); } catch (e) { /* ignore */ } }); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Adds a job. priority: 0 = now (user is waiting), 1 = scan lookups, 2 = background details. */
export function enqueue(path, { method = "GET", priority = 1 } = {}) {
  return new Promise((resolve, reject) => {
    const job = { path, method, priority, resolve, reject };
    let i = queue.findIndex((j) => j.priority > priority);
    if (i < 0) i = queue.length;
    queue.splice(i, 0, job);
    notify();
    pump();
  });
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift();
    try { job.resolve(await call(job.path, job.method)); }
    catch (e) { job.reject(e); }
    notify();
  }
  running = false;
  notify();
}

async function call(path, method, tries = 0) {
  if (!token) throw new ApiError("auth", "Add your free Discogs token in Settings to look records up.");
  const gap = 1050 - (Date.now() - lastCall);
  if (gap > 0) await sleep(gap);
  lastCall = Date.now();
  const url = API + path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token);
  let res;
  try {
    res = await fetch(url, { method, cache: "no-store", credentials: "omit" });
  } catch (e) {
    throw new ApiError("network", "Couldn't reach Discogs. Check your connection.");
  }
  if (res.status === 429) {
    if (tries > 3) throw new ApiError("rate", "Discogs is busy. Try again in a minute.", 429);
    await sleep(15000 * (tries + 1));
    return call(path, method, tries + 1);
  }
  if (res.status === 401 || res.status === 403) throw new ApiError("auth", "Discogs didn't accept the token. Paste a fresh one in Settings.", res.status);
  let body = null;
  try { body = await res.json(); } catch (e) { body = null; }
  if (!res.ok) throw new ApiError("http", (body && body.message) || ("Discogs error " + res.status), res.status);
  const left = res.headers.get("X-Discogs-Ratelimit-Remaining");
  if (left !== null && Number(left) <= 2) await sleep(8000);
  return body;
}

/* ---------- Shaping results ---------- */
/* Turns a pressing's format text ("Red Translucent", "Clear w/ Black Splatter") into a disc colour. */
const COLORS = [
  [/clear|transparent/, "rgba(255,241,214,.35)"], [/white|cream/, "#F4EEE2"], [/red|oxblood|blood/, "#D7263D"],
  [/orange|tangerine/, "#F26B21"], [/yellow|mustard|gold/, "#F5B700"], [/green|olive|mint|seafoam/, "#2E9E5B"],
  [/teal|turquoise|aqua|cyan/, "#1FB5A8"], [/blue|navy|cobalt/, "#2F5DD9"], [/purple|violet|lilac|lavender|grape/, "#7A3FD1"],
  [/pink|magenta|rose/, "#F0447F"], [/silver|grey|gray|smoke/, "#9A94A3"], [/brown|coke|bottle|tan|beer/, "#7A4A28"]
];
/* The pressing's own words for its colour, e.g. "Red Translucent". */
export function vinylText(formats) {
  return (formats || []).filter((f) => !f.name || f.name === "Vinyl").map((f) => f.text || "").filter(Boolean).join(", ");
}
export function vinylColor(formats) {
  const text = (formats || []).filter((f) => !f.name || f.name === "Vinyl").map((f) => [f.text, ...(f.descriptions || [])].join(" ")).join(" ").toLowerCase();
  if (!text.trim()) return "";
  for (const [re, c] of COLORS) if (re.test(text)) return c;
  return "";
}

export function cleanArtist(name) { return String(name || "").replace(/\s\(\d+\)$/, "").replace(/\*$/, ""); }

export function splitTitle(t) {
  const s = String(t || ""), i = s.indexOf(" - ");
  return i > -1 ? { artist: cleanArtist(s.slice(0, i)), title: s.slice(i + 3) } : { artist: "", title: s };
}

export function fromSearch(r) {
  const st = splitTitle(r.title);
  const formats = r.format || [];
  return {
    discogsId: r.id,
    artist: st.artist, title: st.title,
    year: r.year ? Number(r.year) || "" : "",
    country: r.country || "",
    label: (r.label || [])[0] || "",
    catno: r.catno || "",
    format: formats.join(", "),
    vinyl: formats.includes("Vinyl"),
    genres: r.genre || [],
    styles: r.style || [],
    cover: r.cover_image && !/spacer\.gif/.test(r.cover_image) ? r.cover_image : "",
    thumb: r.thumb || "",
    url: r.uri ? "https://www.discogs.com" + r.uri : "https://www.discogs.com/release/" + r.id
  };
}

export function fromRelease(r) {
  const images = r.images || [];
  const front = images.find((i) => i.type === "primary") || images[0];
  const back = images.find((i) => i !== front);
  const formats = (r.formats || []).map((f) => [f.qty && f.qty !== "1" ? f.qty + "×" : "", f.name, ...(f.descriptions || [])].filter(Boolean).join(" "));
  return {
    discogsId: r.id,
    artist: (r.artists || []).map((a) => cleanArtist(a.anv || a.name) + (a.join ? " " + a.join : "")).join(" ").replace(/\s+,/g, ",").trim() || r.artists_sort || "",
    title: r.title || "",
    year: r.year || "",
    country: r.country || "",
    label: ((r.labels || [])[0] || {}).name || "",
    catno: ((r.labels || [])[0] || {}).catno || "",
    format: formats.join(", "),
    vinyl: (r.formats || []).some((f) => f.name === "Vinyl"),
    genres: r.genres || [],
    styles: r.styles || [],
    cover: front ? front.uri : "",
    back: back ? back.uri : "",
    images: images.map((i) => i.uri).filter(Boolean).slice(0, 8),
    vinylColor: vinylColor(r.formats),
    vinylText: vinylText(r.formats),
    tracklist: (r.tracklist || []).filter((t) => t.type_ !== "heading").map((t) => ({ pos: t.position || "", title: t.title || "", dur: t.duration || "" })),
    url: r.uri || "https://www.discogs.com/release/" + r.id,
    detailed: true
  };
}

/* ---------- Calls ---------- */
export function barcodeVariants(code) {
  const out = [code];
  if (code.length === 12) out.push("0" + code);
  if (code.length === 13 && code[0] === "0") out.push(code.slice(1));
  return [...new Set(out)];
}

/* Returns candidates (vinyl first) for a barcode, catalog number or free text. */
export async function search({ barcode, catno, q }, priority = 1) {
  const tries = [];
  if (barcode) barcodeVariants(barcode).forEach((v) => tries.push("barcode=" + encodeURIComponent(v)));
  if (catno) tries.push("catno=" + encodeURIComponent(catno));
  if (q) tries.push("q=" + encodeURIComponent(q));
  const seen = new Set(), found = [];
  for (const t of tries) {
    const body = await enqueue("/database/search?type=release&per_page=40&" + t, { priority });
    (body.results || []).forEach((r) => { if (!seen.has(r.id)) { seen.add(r.id); found.push(fromSearch(r)); } });
    if (found.length) break;
  }
  /* Vinyl pressings first, keep the rest after so a CD-only match still shows up. */
  return found.filter((c) => c.vinyl).concat(found.filter((c) => !c.vinyl));
}

export async function release(id, priority = 2) {
  return fromRelease(await enqueue("/releases/" + id, { priority }));
}

export async function identity() {
  return enqueue("/oauth/identity", { priority: 0 });
}

export async function collectionPage(user, page) {
  return enqueue("/users/" + encodeURIComponent(user) + "/collection/folders/0/releases?per_page=100&sort=added&sort_order=desc&page=" + page, { priority: 0 });
}

export function fromCollection(row) {
  const b = row.basic_information || {};
  const formats = (b.formats || []).map((f) => [f.name, ...(f.descriptions || [])].join(" "));
  return {
    discogsId: b.id || row.id,
    artist: (b.artists || []).map((a) => cleanArtist(a.anv || a.name)).join(", "),
    title: b.title || "",
    year: b.year || "",
    label: ((b.labels || [])[0] || {}).name || "",
    catno: ((b.labels || [])[0] || {}).catno || "",
    format: formats.join(", "),
    vinyl: (b.formats || []).some((f) => f.name === "Vinyl"),
    genres: b.genres || [],
    styles: b.styles || [],
    cover: b.cover_image && !/spacer\.gif/.test(b.cover_image) ? b.cover_image : "",
    thumb: b.thumb || "",
    vinylColor: vinylColor(b.formats),
    vinylText: vinylText(b.formats),
    url: "https://www.discogs.com/release/" + (b.id || row.id),
    addedAt: row.date_added || ""
  };
}

export async function inCollection(user, id) {
  try {
    const body = await enqueue("/users/" + encodeURIComponent(user) + "/collection/releases/" + id, { priority: 1 });
    return (body.releases || []).length;
  } catch (e) {
    if (e.status === 404) return 0;
    throw e;
  }
}

export function addToCollection(user, id) {
  return enqueue("/users/" + encodeURIComponent(user) + "/collection/folders/1/releases/" + id, { method: "POST", priority: 1 });
}
