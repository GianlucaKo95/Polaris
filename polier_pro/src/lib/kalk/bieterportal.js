// Bieterportal: Nachunternehmer und Lieferanten geben ihr Angebot ohne Konto
// über einen Link ab (?bieter=<token>, views/BieterPortalScreen.jsx).
//
// - Büro: Bieter einladen (Token am Bieter: bieter.portal = { token, eingeladen_am }),
//   Link per Mail oder Zwischenablage, Abgaben abrufen und übernehmen.
// - Bieter: sieht Positionen ohne Budget, trägt EP ein oder lädt GAEB X84/D84,
//   gibt Nachlass, Skonto und Vorbehalte an, sieht vor dem Absenden fehlende
//   Preise, kann bis zur Frist ändern oder absagen.
// Server: Funktionen kalk_bieterportal_daten / _abgeben (supabase-kalkulation-v2.sql).
// Demo-Modus: dieselben Daten im localStorage dieses Browsers.

import { rundeCent, neueId } from "./lvBaum.js";
import { gaebX84Schreiben } from "../gaebX84.js";
import { preiseZuordnen, d84ZuPositionen, preisspiegel, bieterSumme, SPEKULATION } from "./vergabe.js";

export const PORTAL_PARAM = "bieter";

export function neuesPortalToken() {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function portalLink(token, basis = (typeof location !== "undefined" ? `${location.origin}${location.pathname}` : "")) {
  return `${basis}?${PORTAL_PARAM}=${encodeURIComponent(token)}`;
}

// Bieter einladen: Token anlegen (einmal), Status "angefragt"
export function einladen(v, bieterId, { jetzt = new Date().toISOString() } = {}) {
  let token = null;
  const bieter = (v.bieter || []).map(b => {
    if (b.id !== bieterId) return b;
    token = b.portal?.token || neuesPortalToken();
    return { ...b, portal: { eingeladen_am: jetzt, ...(b.portal || {}), token }, status: b.status === "offen" ? "angefragt" : b.status };
  });
  if (!token) throw new Error("Bieter nicht gefunden");
  return { v: { ...v, bieter, status: v.status === "entwurf" ? "angefragt" : v.status }, token };
}

// Einladungstext: Anfrage mit Link, Frist und Hinweis auf GAEB
export function einladungText(v, b, link, { projekt = {}, firma = {} } = {}) {
  const frist = v.frist ? new Date(`${v.frist}T12:00:00`).toLocaleDateString("de-DE") : null;
  const betreff = `Angebotsanfrage ${projekt.name ? `${projekt.name} – ` : ""}${v.titel}`;
  const text = [
    `Guten Tag${b.name ? ` ${b.name}` : ""},`,
    "",
    `wir bitten um Ihr Angebot für „${v.titel}“${projekt.name ? ` im Bauvorhaben ${projekt.name}${projekt.ort ? `, ${projekt.ort}` : ""}` : ""}.`,
    `Das Leistungsverzeichnis (${(v.zeilen || []).length} Positionen) finden Sie unter diesem Link. Dort können Sie die Preise direkt eintragen oder eine GAEB-Datei (X84/D84) hochladen; das LV gibt es dort auch als GAEB X83:`,
    "",
    link,
    "",
    frist ? `Angebotsfrist: ${frist}. Bis dahin können Sie Ihr Angebot jederzeit ändern.` : "Bis zur Vergabe können Sie Ihr Angebot jederzeit ändern.",
    "",
    "Mit freundlichen Grüßen",
    firma.name || "",
  ].join("\n");
  return { betreff, text };
}

// ── Bieterseite ─────────────────────────────────────────────────────────────

export const leereAbgabe = () => ({ preise: {}, hinweise: {}, nachlass: 0, skonto: 0, vorbehalte: "", bemerkung: "", ansprechpartner: "", telefon: "", absage: false });

// Prüfung vor dem Absenden: Summen und Lücken aus Sicht des Bieters
export function abgabePruefen(zeilen, a) {
  const b = { preise: a?.preise || {}, nachlass: Number(a?.nachlass) || 0, skonto: Number(a?.skonto) || 0 };
  const s = bieterSumme(zeilen, b);
  const null_ = (zeilen || []).filter(z => b.preise[z.key] === 0).map(z => z.oz || z.kurztext);
  const fehlend = (zeilen || []).filter(z => s.fehlend.includes(z.key)).map(z => z.oz || z.kurztext);
  const warnungen = [];
  if (!a?.absage) {
    if (fehlend.length) warnungen.push(`${pos(fehlend.length)} ohne Preis (${fehlend.slice(0, 8).join(", ")}${fehlend.length > 8 ? " …" : ""}). Werden sie nicht angeboten, bitte einen Hinweis eintragen.`);
    if (null_.length) warnungen.push(`${pos(null_.length)} mit 0,00 € (${null_.slice(0, 8).join(", ")}). Ist die Leistung in anderen Positionen enthalten? Bitte als Hinweis vermerken.`);
    if (b.nachlass > 20) warnungen.push(`Nachlass ${b.nachlass} % ist ungewöhnlich hoch. Bitte prüfen.`);
  }
  return { ...s, fehlend, nullPreise: null_, warnungen, leer: !Object.keys(b.preise).length };
}

// GAEB X84/D84 des Bieters → Preise für die Zeilen
export async function gaebPreiseLesen(datei, zeilen) {
  const name = datei.name || "";
  if (/\.x8[46]$/i.test(name)) {
    const { parseGaebXml, gaebXmlDateiLesen } = await import("../gaebXml.js");
    const { gaeb90ZuPositionen } = await import("../gaeb90.js");
    return preiseZuordnen(zeilen, gaeb90ZuPositionen(parseGaebXml(await gaebXmlDateiLesen(datei))));
  }
  if (/\.[dp]8[46]$/i.test(name)) {
    const { gaeb90DateiLesen, parseGaeb90Preise } = await import("../gaeb90.js");
    return preiseZuordnen(zeilen, d84ZuPositionen(parseGaeb90Preise(await gaeb90DateiLesen(datei))));
  }
  throw new Error("Bitte eine GAEB-Datei mit Preisen hochladen (X84, X86, D84, D86).");
}

// LV als GAEB X83 für die Kalkulation beim Bieter
export function portalX83(daten) {
  const pos = (daten.zeilen || []).map(z => ({ oz: z.oz, bez: z.kurztext, langtext: z.langtext || "", menge: Number(z.menge) || 0, einheit: z.einheit || "", ep: 0 }));
  return gaebX84Schreiben(pos, { projektTitel: [daten.projekt?.name, daten.vergabe?.titel].filter(Boolean).join(" – "), phase: 83 }).text;
}

// Abgabe säubern (nur bekannte Positionen, Zahlen ≥ 0, Texte gekürzt)
export function abgabeBereinigen(zeilen, a) {
  const keys = new Set((zeilen || []).map(z => z.key));
  const preise = {}, hinweise = {};
  for (const [k, p] of Object.entries(a?.preise || {})) if (keys.has(k) && Number.isFinite(Number(p)) && Number(p) >= 0 && p !== "" && p !== null) preise[k] = rundeCent(Number(p));
  for (const [k, t] of Object.entries(a?.hinweise || {})) if (keys.has(k) && String(t).trim()) hinweise[k] = String(t).trim().slice(0, 500);
  const prozent = x => Math.min(100, Math.max(0, Number(String(x ?? 0).replace(",", ".")) || 0));
  const t = (x, n) => String(x || "").trim().slice(0, n);
  return { preise: a?.absage ? {} : preise, hinweise, nachlass: prozent(a?.nachlass), skonto: prozent(a?.skonto), vorbehalte: t(a?.vorbehalte, 4000),
    bemerkung: t(a?.bemerkung, 4000), ansprechpartner: t(a?.ansprechpartner, 120), telefon: t(a?.telefon, 60), absage: !!a?.absage };
}

// ── Büroseite ─────────────────────────────────────────────────────────────

// Abgaben aus dem Portal in die Bieter übernehmen (nur neuere als die zuletzt übernommene)
// abgaben: [{ bieter_id, abgabe, abgegeben_am }]
export function abgabenUebernehmen(v, abgaben) {
  let neu = 0;
  const namen = [];
  const bieter = (v.bieter || []).map(b => {
    const a = (abgaben || []).find(x => x.bieter_id === b.id);
    if (!a || (b.portal?.stand && b.portal.stand >= a.abgegeben_am)) return b;
    neu++; namen.push(b.name || "Bieter");
    const x = a.abgabe || {};
    const vorbehalte = String(x.vorbehalte || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
    if (x.absage) return { ...b, status: "abgesagt", eingang: a.abgegeben_am.slice(0, 10), portal: { ...b.portal, stand: a.abgegeben_am }, absageGrund: x.bemerkung || "" };
    return { ...b, preise: { ...(x.preise || {}) }, hinweise: { ...(x.hinweise || {}) }, nachlass: Number(x.nachlass) || 0, skonto: Number(x.skonto) || 0,
      vorbehalte, bemerkung: x.bemerkung || "", ansprechpartner: x.ansprechpartner || b.ansprechpartner || "", telefon: x.telefon || b.telefon || "",
      status: "abgegeben", eingang: a.abgegeben_am.slice(0, 10), quelle: "portal", portal: { ...b.portal, stand: a.abgegeben_am } };
  });
  if (!neu) return { v, neu: 0, namen };
  const hatPreise = bieter.some(b => b.status === "abgegeben");
  return { v: { ...v, bieter, status: hatPreise && ["entwurf", "angefragt"].includes(v.status) ? "ausgewertet" : v.status }, neu, namen };
}

// Aufklärung beim Bieter: fehlende Preise, Spekulationspreise (unter der Hälfte
// des Medians oder, bei weniger als drei Angeboten, des Budgets), 0-€-Preise
export function aufklaerungsBedarf(v, bieterId) {
  const ps = preisspiegel(v);
  const i = ps.bieter.findIndex(b => b.id === bieterId);
  const b = (v.bieter || []).find(x => x.id === bieterId);
  if (i < 0 || !b) return { punkte: [], fehlend: [], spekulation: [], nullPreise: [] };
  const fehlend = [], spekulation = [], nullPreise = [];
  for (const z of ps.zeilen) {
    const p = z.preise[i];
    if (p == null) { if (z.inSumme !== false) fehlend.push(z); continue; }
    if (p === 0 && z.inSumme !== false) { nullPreise.push(z); continue; }
    const gueltig = z.preise.filter(x => x != null);
    const bezug = gueltig.length >= 3 ? z.median : z.budgetEp;
    if (bezug > 0 && p < bezug * SPEKULATION) spekulation.push({ ...z, preis: p, bezug, art: gueltig.length >= 3 ? "Median" : "Budget" });
  }
  const punkte = [];
  if (fehlend.length) punkte.push(`Für ${pos(fehlend.length)} fehlt ein Preis: ${fehlend.map(z => z.oz || z.kurztext).join(", ")}. Sind die Leistungen angeboten, und wenn ja, in welcher Position?`);
  if (nullPreise.length) punkte.push(`${pos(nullPreise.length)} mit 0,00 € angeboten: ${nullPreise.map(z => z.oz || z.kurztext).join(", ")}. Bitte bestätigen Sie, dass diese Leistungen vollständig enthalten sind.`);
  if (spekulation.length) punkte.push(`Bei ${pos(spekulation.length)} liegt der Einheitspreis deutlich unter dem üblichen Niveau: ${spekulation.map(z => `${z.oz || z.kurztext} (${eur(z.preis)})`).join(", ")}. Bitte erläutern Sie die Kalkulation dieser Preise.`);
  if ((b.vorbehalte || []).length) punkte.push(`Ihr Angebot enthält Vorbehalte (${b.vorbehalte.join("; ")}). Bitte teilen Sie mit, ob Sie diese zurücknehmen.`);
  return { punkte, fehlend, spekulation, nullPreise };
}

export function aufklaerungText(v, b, punkte, { projekt = {}, firma = {}, link = null } = {}) {
  return {
    betreff: `Aufklärung zu Ihrem Angebot ${v.titel}${projekt.name ? ` – ${projekt.name}` : ""}`,
    text: [`Guten Tag${b.name ? ` ${b.name}` : ""},`, "", "vielen Dank für Ihr Angebot. Vor der Vergabe bitten wir um Aufklärung zu folgenden Punkten:", "",
      ...punkte.map((p, i) => `${i + 1}. ${p}`), "",
      link ? `Sie können Ihr Angebot bis zur Frist über diesen Link ergänzen: ${link}` : "", "", "Mit freundlichen Grüßen", firma.name || ""].filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n"),
  };
}

const pos = n => `${n} ${n === 1 ? "Position" : "Positionen"}`;
const eur = x => `${(Number(x) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

// ── Demo-Modus (ohne Server): dieselbe Logik wie die SQL-Funktionen ────────
const DEMO_DATEN = "polaris-kalkulation-demo";
const DEMO_ABGABEN = "polaris-bieterportal-demo";
const lesen = (k, f) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? f; } catch { return f; } };

function demoFinden(token) {
  const d = lesen(DEMO_DATEN, {});
  for (const v of d.vergaben || []) {
    const b = (v.bieter || []).find(x => x.portal?.token === token);
    if (b) return { v, b, p: (d.projekte || []).find(p => p.id === v.kalk_projekt_id) || {} };
  }
  return null;
}
export const portalOffen = (v, b, heute = new Date().toLocaleDateString("sv-SE")) =>
  ["entwurf", "angefragt", "ausgewertet"].includes(v.status) && b.status !== "abgesagt" && (!v.frist || v.frist >= heute);

export function demoPortalDaten(token) {
  const f = demoFinden(token);
  if (!f) return null;
  const a = lesen(DEMO_ABGABEN, []).find(x => x.vergabe_id === f.v.id && x.bieter_id === f.b.id);
  return {
    firma: { name: "Demo GmbH" }, projekt: { name: f.p.name, ort: f.p.ort, nummer: f.p.nummer },
    vergabe: { titel: f.v.titel, nummer: f.v.nummer, art: f.v.art, frist: f.v.frist, status: f.v.status },
    bieter: { name: f.b.name, status: f.b.status },
    zeilen: (f.v.zeilen || []).map(z => ({ key: z.key, oz: z.oz, kurztext: z.kurztext, langtext: z.langtext, menge: z.menge, einheit: z.einheit, inSumme: z.inSumme !== false })),
    abgabe: a?.abgabe || null, abgegeben_am: a?.abgegeben_am || null, offen: portalOffen(f.v, f.b),
  };
}
export function demoPortalAbgeben(token, abgabe) {
  const f = demoFinden(token);
  if (!f) throw new Error("Link nicht gültig");
  if (!portalOffen(f.v, f.b)) throw new Error("Die Anfrage ist abgeschlossen oder die Frist ist abgelaufen");
  const alle = lesen(DEMO_ABGABEN, []).filter(x => !(x.vergabe_id === f.v.id && x.bieter_id === f.b.id));
  const am = new Date().toISOString();
  alle.push({ id: neueId(), vergabe_id: f.v.id, bieter_id: f.b.id, abgabe, abgegeben_am: am });
  localStorage.setItem(DEMO_ABGABEN, JSON.stringify(alle));
  return am;
}
export const demoAbgabenLaden = vergabeId => lesen(DEMO_ABGABEN, []).filter(x => x.vergabe_id === vergabeId);
