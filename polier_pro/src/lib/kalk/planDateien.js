// Plandateien im Demo-Modus: IndexedDB dieses Browsers (localStorage ist für
// PDFs zu klein). Mit Supabase liegen sie im Storage-Bucket „kalk-plaene“.
const DB = "polaris-plaene", STORE = "dateien";

function oeffnen() {
  return new Promise((ok, fehler) => {
    if (typeof indexedDB === "undefined") return fehler(new Error("Kein Dateispeicher im Browser"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fehler(r.error);
  });
}
async function vorgang(modus, fn) {
  const db = await oeffnen();
  return new Promise((ok, fehler) => {
    const t = db.transaction(STORE, modus);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(r?.result);
    t.onerror = () => fehler(t.error);
  });
}
export const demoDateiSpeichern = (pfad, blob) => vorgang("readwrite", s => s.put(blob, pfad));
export const demoDateiLaden = pfad => vorgang("readonly", s => s.get(pfad));
export const demoDateiLoeschen = pfad => vorgang("readwrite", s => s.delete(pfad));
