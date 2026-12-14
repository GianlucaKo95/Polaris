// Änderungsprotokoll lesbar machen und exportieren (Projekt- und Firmenprotokoll).
// Einträge aus kalk_protokoll: { folge, zeit, tabelle, aktion, aenderung, user_id, hash, … }
// aenderung: bei "aendern" { feld: [alt, neu], anlass? }, sonst { kurz } oder die Zeile.

export const TABELLE_LABEL = {
  kalk_projekte: "Projekt", kalk_staende: "Stand", lv_knoten: "LV-Zeile", kalk_ansaetze: "Ansatz", kalk_vergaben: "Vergabe",
  kalk_nachtraege: "Nachtrag", kalk_rechnungen: "Rechnung", kalk_nu_rechnungen: "NU-Rechnung", kalk_leistungsmeldungen: "Leistungsmeldung",
  kalk_aufmass: "Aufmaß", kalk_rechte: "Recht", gesellschaften: "Gesellschaft", firmen_sso: "SSO-Domain", kalk_freigabegrenzen: "Freigabegrenze",
};
export const AKTION_LABEL = { anlegen: "angelegt", aendern: "geändert", loeschen: "gelöscht" };
export const FELD_LABEL = {
  kurztext: "Kurztext", langtext: "Langtext", menge: "Menge", ep: "EP", einheit: "ME", oz: "OZ", art: "Art", rabatt: "Rabatt", sort: "Reihenfolge",
  parent_id: "Gliederung", gesperrt: "Gesperrt", nachlass: "Nachlass", mwst: "MwSt", status: "Status", name: "Name", stlk: "STLK", aktueller_stand: "Aktueller Stand",
  titel: "Titel", bieter: "Bieter", vergeben_an: "Vergeben an", vergabe_summe: "Vergabesumme", frist: "Frist", stufe: "Stufe", bis: "Grenze",
  domain: "Domain", standard_rolle: "Rolle", vertraulich: "Vertraulich", freigabe_status: "Freigabe", preis: "Preis", menge_je_me: "Menge je ME",
  gesellschaft_id: "Gesellschaft", kalk_projekt_id: "Projekt", profil_id: "Nutzer", aktiv: "Aktiv", geprueft: "Geprüft", gefordert: "Gefordert",
};
const STUFE = { 1: "Lesen", 2: "Kalkulieren", 3: "Freigeben", 4: "Verwalten" };

const kurzWert = (v, feld) => {
  if (v == null) return "leer";
  if (feld === "stufe" && STUFE[v]) return STUFE[v];
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v === "object") return "…";
  const s = String(v);
  return s.length > 40 ? `${s.slice(0, 40)} …` : s;
};

// Eine Zeile Text für die Änderung
export function aenderungText(e, { namen = {} } = {}) {
  const a = e.aenderung || {};
  if (a.kurz != null) return String(a.kurz);
  const teile = [];
  for (const [f, w] of Object.entries(a)) {
    if (f === "anlass" || f === "firma_id" || f === "id") continue;
    const wert = x => (f === "profil_id" ? namen[x] || "ein Nutzer" : kurzWert(x, f));
    if (e.aktion === "aendern" && Array.isArray(w) && w.length === 2) teile.push(`${FELD_LABEL[f] || f}: ${wert(w[0])} → ${wert(w[1])}`);
    else if (e.aktion !== "aendern") teile.push(`${FELD_LABEL[f] || f}: ${wert(w)}`);
  }
  if (a.anlass) teile.push(`(${a.anlass})`);
  return teile.join(" · ");
}

export const wasText = e => `${TABELLE_LABEL[e.tabelle] || e.tabelle} ${AKTION_LABEL[e.aktion] || e.aktion}`;

// CSV für Prüfer (Semikolon, UTF-8 mit BOM für Excel)
export function protokollCsv(eintraege, { namen = {}, projekte = {} } = {}) {
  const feld = v => { const s = String(v ?? ""); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const kopf = ["Folge", "Zeit (UTC)", "Nutzer", "Projekt", "Was", "Änderung", "Datensatz", "Hash", "Vorheriger Hash"];
  const zeilen = eintraege.map(e => [e.folge ?? "", e.zeit, namen[e.user_id] || e.user_id || "System", projekte[e.kalk_projekt_id] || "",
    wasText(e), aenderungText(e, { namen }), e.datensatz_id, e.hash || "", e.vorher || ""].map(feld).join(";"));
  return "﻿" + [kopf.join(";"), ...zeilen].join("\r\n");
}
