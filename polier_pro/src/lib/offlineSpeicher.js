// IndexedDB-Speicher für die Offline-Schicht (siehe offlineKern.js):
// Ausgangskorb, Lesestand je Nutzer, Zuordnung vorläufiger IDs, Fehler.
const NAME = "polaris-offline";
const VERSION = 2;
const CACHE_MAX = 600;

let dbVersprechen = null;
function db() {
  if (!dbVersprechen) {
    dbVersprechen = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = ev => {
        const d = req.result;
        if (ev.oldVersion < 1) {
          d.createObjectStore("korb", { keyPath: "seq", autoIncrement: true });
          const c = d.createObjectStore("cache", { keyPath: "key" });
          c.createIndex("nutzer", "nutzer");
          c.createIndex("ts", "ts");
          d.createObjectStore("ids", { keyPath: "temp" });
          d.createObjectStore("fehler", { keyPath: "nr", autoIncrement: true });
          d.createObjectStore("meta", { keyPath: "k" });
        }
        // 2.47: Plandateien für die Baustelle
        if (ev.oldVersion < 2) d.createObjectStore("dateien", { keyPath: "key" }).createIndex("nutzer", "nutzer");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbVersprechen = null; reject(req.error); };
    });
  }
  return dbVersprechen;
}

function anfrage(store, modus, f) {
  return db().then(d => new Promise((resolve, reject) => {
    const tx = d.transaction(store, modus);
    const r = f(tx.objectStore(store));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

let schreibZaehler = 0;
async function cacheKuerzen() {
  const d = await db();
  await new Promise(resolve => {
    const tx = d.transaction("cache", "readwrite");
    const store = tx.objectStore("cache");
    const zaehlen = store.count();
    zaehlen.onsuccess = () => {
      let zuViel = zaehlen.result - CACHE_MAX;
      if (zuViel <= 0) return;
      store.index("ts").openCursor().onsuccess = ev => {
        const c = ev.target.result;
        if (!c || zuViel-- <= 0) return;
        c.delete();
        c.continue();
      };
    };
    tx.oncomplete = resolve;
    tx.onerror = resolve;
  });
}

export function idbSpeicher() {
  return {
    korbAlle: () => anfrage("korb", "readonly", s => s.getAll()).then(l => (l || []).sort((a, b) => a.seq - b.seq)),
    korbHinzu: op => anfrage("korb", "readwrite", s => s.add(op)),
    korbEntfernen: seq => anfrage("korb", "readwrite", s => s.delete(seq)),
    cacheHolen: key => anfrage("cache", "readonly", s => s.get(key)).then(e => e || null),
    cacheSetzen: async e => {
      await anfrage("cache", "readwrite", s => s.put(e));
      if (++schreibZaehler % 50 === 0) cacheKuerzen().catch(() => {});
    },
    cacheAlle: nutzer => anfrage("cache", "readonly", s => s.index("nutzer").getAll(nutzer)).then(l => l || []),
    cacheLeeren: nutzer => db().then(d => new Promise(resolve => {
      const tx = d.transaction("cache", "readwrite");
      const s = tx.objectStore("cache");
      if (!nutzer) s.clear();
      else s.index("nutzer").openCursor(IDBKeyRange.only(nutzer)).onsuccess = ev => {
        const c = ev.target.result;
        if (c) { c.delete(); c.continue(); }
      };
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    })),
    idsAlle: () => anfrage("ids", "readonly", s => s.getAll()).then(l => l || []),
    idSetzen: (temp, echt) => anfrage("ids", "readwrite", s => s.put({ temp, echt })),
    fehlerAlle: () => anfrage("fehler", "readonly", s => s.getAll()).then(l => l || []),
    fehlerHinzu: e => anfrage("fehler", "readwrite", s => s.add(e)),
    fehlerEntfernen: nr => anfrage("fehler", "readwrite", s => s.delete(nr)),
    metaHolen: k => anfrage("meta", "readonly", s => s.get(k)).then(e => e?.v),
    metaSetzen: (k, v) => anfrage("meta", "readwrite", s => s.put({ k, v })),
  };
}

// Dateien (Pläne) je Nutzer: { key, nutzer, blob, ts }
export const dateiSpeicher = {
  holen: key => anfrage("dateien", "readonly", s => s.get(key)).then(e => e || null),
  setzen: e => anfrage("dateien", "readwrite", s => s.put(e)),
  entfernen: key => anfrage("dateien", "readwrite", s => s.delete(key)),
  schluessel: nutzer => anfrage("dateien", "readonly", s => s.index("nutzer").getAllKeys(nutzer)).then(l => l || []),
}
