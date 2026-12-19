/* Offline support. The app itself is cached so it opens with no signal.
   Bump VERSION whenever app files change so phones pick up the update. */
const VERSION = "crate-digger-v2.19.0";
const SHELL = [
  "./", "index.html", "css/app.css", "css/buddy.css", "css/lightsdown.css", "css/listen.css", "css/host.css", "css/lighting.css", "css/wardrobe.css", "css/sparks.css", "js/app.js", "js/buddy.js", "js/lightsdown.js", "js/listen.js", "js/host.js", "js/lighting.js", "js/wardrobe.js", "js/dust.js", "js/nowplaying.js", "js/feel.js", "js/weather.js", "js/moment.js", "js/facts.js", "js/notice.js", "js/backup.js", "js/db.js", "js/discogs.js", "js/scanner.js", "js/shelf.js",
  "vendor/barcode-detector-ponyfill.js", "vendor/zxing_reader.wasm", "manifest.webmanifest",
  "icons/icon-192.png", "icons/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== "covers").map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  /* Discogs API calls always go to the network. */
  if (url.hostname === "api.discogs.com") return;
  /* Cover art: keep a copy so the crate looks right offline. */
  if (url.hostname.endsWith("discogs.com")) {
    e.respondWith(caches.open("covers").then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") c.put(req, res.clone());
        return res;
      } catch (err) { return Response.error(); }
    }));
    return;
  }
  /* App files and fonts: serve from cache, refresh in the background. */
  if (url.origin === location.origin || url.hostname.endsWith("gstatic.com") || url.hostname.endsWith("googleapis.com")) {
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: url.origin === location.origin });
      const net = fetch(req).then((res) => { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});
