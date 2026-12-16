/* On-device storage. Everything lives in this browser's IndexedDB: nothing is sent anywhere. */

const DB_NAME = "crate-digger";
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("records")) db.createObjectStore("records", { keyPath: "id" });
      if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  all(store) { return tx(store, "readonly", (s) => reqP(s.getAll())); },
  get(store, key) { return tx(store, "readonly", (s) => reqP(s.get(key))); },
  put(store, value) { return tx(store, "readwrite", (s) => { s.put(value); }); },
  putMany(store, values) { return tx(store, "readwrite", (s) => { values.forEach((v) => s.put(v)); }); },
  del(store, key) { return tx(store, "readwrite", (s) => { s.delete(key); }); },
  clear(store) { return tx(store, "readwrite", (s) => { s.clear(); }); },
  async getMeta(key, fallback) {
    const row = await this.get("meta", key);
    return row ? row.value : fallback;
  },
  setMeta(key, value) { return this.put("meta", { key, value }); }
};

/* Ask the browser not to clear our data when space runs low. On iPhone this is granted
   automatically once the app is added to the Home Screen. */
export async function askPersistent() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (e) { return null; }
}

export async function storageInfo() {
  const out = { persisted: null, usage: null, quota: null };
  try {
    if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      out.usage = e.usage; out.quota = e.quota;
    }
  } catch (e) { /* not supported */ }
  return out;
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
