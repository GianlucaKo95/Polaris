// Verdrahtung der Offline-Schicht: ein Kern für die ganze App, IndexedDB als
// Speicher, Abgleich bei Netzrückkehr, beim Zurückkehren in die App und alle
// 30 Sekunden, solange etwas wartet. Ohne Browser (Tests, Server) reicht
// offlineFetch einfach an fetch durch.
import { offlineKern, speicherImSpeicher } from "./offlineKern.js";
import { idbSpeicher } from "./offlineSpeicher.js";

const BASIS_URL = import.meta.env?.VITE_SUPABASE_URL || "";

let kern = null;

function sitzungsToken() {
  try { return JSON.parse(localStorage.getItem("polaris-session") || "null")?.access_token || null; } catch { return null; }
}

export function offlineAktiv() {
  return typeof window !== "undefined" && typeof Response !== "undefined" && !!BASIS_URL;
}

export function offline() {
  if (kern) return kern;
  const speicher = typeof indexedDB !== "undefined" ? idbSpeicher() : speicherImSpeicher();
  kern = offlineKern({
    speicher,
    basisFetch: (...a) => globalThis.fetch(...a),
    basisUrl: BASIS_URL,
    istOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
    token: sitzungsToken,
  });
  const anstossen = () => kern.abgleichen().then(n => {
    if (n > 0) window.dispatchEvent(new CustomEvent("polaris-offline-uebertragen", { detail: n }));
  }).catch(() => {});
  window.addEventListener("online", () => { kern.melden(); anstossen(); });
  window.addEventListener("offline", () => kern.melden());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") anstossen(); });
  setInterval(() => { if (kern.status().wartend > 0) anstossen(); }, 30000);
  setTimeout(() => { kern.melden(); anstossen(); }, 1500);
  // Alter Speicher vor 2.46 (wurde nie befüllt, siehe Git-Historie)
  try { indexedDB.deleteDatabase("polier-pro-offline"); } catch { /* egal */ }
  return kern;
}

export function offlineFetch(input, init) {
  return offlineAktiv() ? offline().fetch(input, init) : globalThis.fetch(input, init);
}

export function offlineAbgleichen() {
  if (!offlineAktiv()) return Promise.resolve(0);
  return offline().abgleichen().then(n => {
    if (n > 0) window.dispatchEvent(new CustomEvent("polaris-offline-uebertragen", { detail: n }));
    return n;
  });
}

// Zeile mit Änderungen, die noch nicht beim Server sind
export function istWartend(id) {
  return offlineAktiv() && !!kern && kern.istWartend(id);
}
