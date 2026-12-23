// Pläne der Baustelle in der App: freigegebene Stände aus dem Planregister
// (supabase-baustelle-plaene.sql) und die Dateien dazu, auf dem Handy
// vorgehalten, damit sie auch ohne Netz da sind.
import { sbClientMitToken } from "./supabase.js";
import { dateiSpeicher } from "./offlineSpeicher.js";

const BUCKET = "kalk-plaene";
const schluessel = (projektId, pfad) => `${projektId}|${pfad}`;

export async function baustellePlaeneLaden(projektId, session) {
  const { data, error } = await sbClientMitToken(session).rpc("baustelle_plaene", { p_baustelle: Number(projektId) });
  if (error) {
    if (/baustelle_plaene|schema cache|does not exist/i.test(error.message || "")) {
      const e = new Error("Die Planansicht ist noch nicht eingerichtet: supabase-baustelle-plaene.sql im SQL-Editor ausführen.");
      e.nutzerText = e.message;
      throw e;
    }
    throw new Error(/fetch|offline|Netz/i.test(error.message || "") ? "Ohne Netz und noch nicht auf diesem Handy gespeichert." : error.message);
  }
  return Array.isArray(data) ? data : [];
}

const idbDa = () => typeof indexedDB !== "undefined";

export async function planDateiGespeichert(projektId, stand) {
  if (!idbDa() || !stand?.datei_pfad) return null;
  return (await dateiSpeicher.holen(schluessel(projektId, stand.datei_pfad)).catch(() => null))?.blob || null;
}

// Datei vom Handy oder, wenn noch nicht da, vom Server holen und ablegen
export async function planDateiHolen(projektId, stand, session) {
  const da = await planDateiGespeichert(projektId, stand);
  if (da) return da;
  const { data, error } = await sbClientMitToken(session).storage.from(BUCKET).download(stand.datei_pfad);
  if (error || !data) throw new Error(typeof navigator !== "undefined" && navigator.onLine === false
    ? "Dieser Plan ist noch nicht auf dem Handy gespeichert. Bitte einmal mit Netz öffnen."
    : "Plandatei konnte nicht geladen werden.");
  if (idbDa()) {
    await dateiSpeicher.setzen({ key: schluessel(projektId, stand.datei_pfad), nutzer: session?.user?.id || "", blob: data, ts: Date.now() }).catch(() => {});
  }
  return data;
}

// Alle aktuellen Stände ablegen, überholte Dateien dieser Baustelle entfernen.
// onStand(pfad, "ok" | "fehler") meldet den Fortschritt.
export async function plaeneVorhalten(projektId, plaene, session, onStand = () => {}) {
  if (!idbDa()) return;
  const aktuell = new Set(plaene.map(p => schluessel(projektId, p.datei_pfad)));
  const vorhanden = await dateiSpeicher.schluessel(session?.user?.id || "").catch(() => []);
  for (const k of vorhanden) {
    if (String(k).startsWith(`${projektId}|`) && !aktuell.has(k)) await dateiSpeicher.entfernen(k).catch(() => {});
  }
  for (const p of plaene) {
    try { await planDateiHolen(projektId, p, session); onStand(p.datei_pfad, "ok"); }
    catch { onStand(p.datei_pfad, "fehler"); }
  }
}

export async function planDateienLeeren(nutzer) {
  if (!idbDa()) return;
  for (const k of await dateiSpeicher.schluessel(nutzer).catch(() => [])) await dateiSpeicher.entfernen(k).catch(() => {});
}

export const istPdf = stand => /pdf/i.test(stand?.datei_typ || "") || /\.pdf$/i.test(stand?.datei_name || "");

// Alle freigegebenen und überholten Stände eines Plans (älteste zuerst), für den Vergleich
export async function planStaendeLaden(projektId, planId, session) {
  const { data, error } = await sbClientMitToken(session).rpc("baustelle_plan_staende", { p_baustelle: Number(projektId), p_plan: planId });
  if (error) return [];
  return Array.isArray(data) ? data : [];
}
