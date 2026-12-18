/* Barcode scanning.
   iPhone Safari has no built-in barcode reader, so we use ZXing-C++ compiled to WebAssembly
   (vendor/), which is far faster and more forgiving than the old JavaScript ZXing.
   It is bundled with the app, so scanning works offline once the app is installed. */

/* Records use UPC-A or EAN-13. The short formats (EAN-8, UPC-E) are left out on purpose:
   the reader would sometimes "find" one in half of a real barcode, giving a made-up number
   that Discogs doesn't know, which showed up as an Unknown artist record on every scan. */
const FORMATS = ["ean_13", "upc_a"];
let detectorPromise = null;
let engineName = "";

export function digits(s) { return String(s || "").replace(/\D/g, ""); }

export function mod10Valid(code) {
  if (!/^\d+$/.test(code) || code.length < 8) return false;
  let sum = 0;
  for (let i = code.length - 2, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(code[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

export function upcEtoA(e) {
  if (!/^[01]\d{7}$/.test(e)) return null;
  const ns = e[0], d = e.slice(1, 7), c = e[7], last = d[5];
  let body;
  if (last <= "2") body = d[0] + d[1] + last + "0000" + d[2] + d[3] + d[4];
  else if (last === "3") body = d[0] + d[1] + d[2] + "00000" + d[3] + d[4];
  else if (last === "4") body = d[0] + d[1] + d[2] + d[3] + "00000" + d[4];
  else body = d[0] + d[1] + d[2] + d[3] + d[4] + "0000" + last;
  return ns + body + c;
}

/* UPC-A stays 12 digits; an EAN-13 starting with 0 is the same code, so shorten it. UPC-E expands. */
export function canonical(raw) {
  let c = digits(raw);
  if (c.length === 13 && c[0] === "0") c = c.slice(1);
  if (c.length === 8 && !mod10Valid(c)) { const a = upcEtoA(c); if (a && mod10Valid(a)) c = a; }
  return c;
}

export function barcodeValid(code) {
  if (code.length === 12 || code.length === 13 || code.length === 8) return mod10Valid(code);
  return false;
}

function wasmUrl() { return new URL("../vendor/zxing_reader.wasm", import.meta.url).href; }

export function getDetector() {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    if ("BarcodeDetector" in window) {
      try {
        const fmts = await window.BarcodeDetector.getSupportedFormats();
        if (fmts.includes("ean_13") && fmts.includes("upc_a")) {
          engineName = "built-in reader";
          return new window.BarcodeDetector({ formats: FORMATS.filter((f) => fmts.includes(f)) });
        }
      } catch (e) { /* fall through */ }
    }
    const api = window.BarcodeDetectionAPI;
    if (!api) throw new Error("The barcode reader didn't load. Reload the app.");
    api.prepareZXingModule({
      overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? wasmUrl() : prefix + path) },
      fireImmediately: true
    });
    engineName = "ZXing-C++ reader";
    return new api.BarcodeDetector({ formats: FORMATS });
  })();
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}
export function engine() { return engineName; }

/* ---------- Live camera ---------- */
const s = { on: false, stream: null, track: null, video: null, onCode: null, busy: false, pass: 0, canvas: null, pending: new Map(), recent: new Map(), raf: 0 };

export function isOn() { return s.on; }

export async function start(video, onCode) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("This browser can't open the camera. Open the app over https in Safari.");
  }
  const detector = await getDetector();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
    });
  } catch (err) {
    if (err && err.name === "NotAllowedError") throw new Error("Camera access is blocked. On iPhone go to Settings › Safari › Camera (or the app's settings) and allow it, then try again.");
    throw new Error("The camera couldn't start (" + ((err && err.name) || "unknown") + "). Close other apps using it and try again.");
  }
  s.stream = stream;
  s.track = stream.getVideoTracks()[0];
  s.video = video;
  s.onCode = onCode;
  s.detector = detector;
  s.canvas = s.canvas || document.createElement("canvas");
  s.pending.clear();
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  video.muted = true;
  try { await video.play(); } catch (e) { /* autoplay will start on next frame */ }
  try { await s.track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) { /* not supported */ }
  s.on = true;
  tick();
  return capabilities();
}

export function stop() {
  s.on = false;
  cancelAnimationFrame(s.raf);
  if (s.stream) s.stream.getTracks().forEach((t) => t.stop());
  s.stream = null; s.track = null;
  if (s.video) s.video.srcObject = null;
}

export function capabilities() {
  try {
    const c = s.track && s.track.getCapabilities ? s.track.getCapabilities() : {};
    return { torch: !!c.torch, zoom: c.zoom ? { min: c.zoom.min, max: Math.min(c.zoom.max, 4), step: c.zoom.step || 0.1 } : null };
  } catch (e) { return { torch: false, zoom: null }; }
}

export async function setTorch(on) {
  if (!s.track) return false;
  try { await s.track.applyConstraints({ advanced: [{ torch: on }] }); return true; } catch (e) { return false; }
}
export async function setZoom(z) {
  if (!s.track) return;
  try { await s.track.applyConstraints({ advanced: [{ zoom: z }] }); } catch (e) { /* ignore */ }
}

function tick() {
  if (!s.on) return;
  s.raf = requestAnimationFrame(async () => {
    if (!s.on) return;
    if (!s.busy && s.video.readyState >= 2 && s.video.videoWidth) {
      s.busy = true;
      try { await readFrame(); } catch (e) { /* no code in this frame */ }
      s.busy = false;
    }
    tick();
  });
}

/* Alternates between a sharp crop of the guide band and the whole frame,
   so a barcode is found whether it's centred or not. */
async function readFrame() {
  const v = s.video, vw = v.videoWidth, vh = v.videoHeight;
  s.pass++;
  let sx = 0, sy = 0, sw = vw, sh = vh, scale = Math.min(1, 1280 / vw);
  if (s.pass % 3 !== 0) {
    sw = Math.round(vw * 0.9); sh = Math.round(vh * 0.55);
    sx = Math.round((vw - sw) / 2); sy = Math.round((vh - sh) / 2);
    scale = Math.min(1, 1600 / sw);
  }
  const cw = Math.round(sw * scale), ch = Math.round(sh * scale);
  const c = s.canvas;
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch);
  const found = await s.detector.detect(c);
  for (const b of found) handle(b.rawValue);
}

function handle(raw) {
  if (digits(raw).length < 12) return; /* only full-length UPC-A / EAN-13 from the live camera */
  const code = canonical(raw);
  if (!barcodeValid(code)) return;
  const now = performance.now();
  const last = s.recent.get(code);
  if (last && now - last < 3500) { s.recent.set(code, now); return; } /* same jacket still in front of the camera */
  /* Wait for two matching reads before taking a code. A shaky or glary frame can produce a
     wrong number that still passes the check digit, which used to add a stray record. */
  const need = 2;
  if (s.pending.size > 40) s.pending.clear();
  const p = s.pending.get(code);
  if (!p || now - p.t > 1500) { s.pending.set(code, { t: now, n: 1 }); return; }
  p.t = now;
  if (++p.n < need) return;
  s.pending.clear();
  s.recent.set(code, now);
  s.onCode(code);
}

export function forget(code) { s.recent.delete(code); }

/* ---------- Still photo (most reliable for shrink-wrap glare or tiny barcodes) ---------- */
export async function decodeImage(file) {
  const detector = await getDetector();
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  const sizes = [2000, 1200, 3000];
  for (const max of sizes) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const found = await detector.detect(c);
    for (const b of found) {
      const code = canonical(b.rawValue);
      if (barcodeValid(code)) return code;
    }
  }
  return null;
}
