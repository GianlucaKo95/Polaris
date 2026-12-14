// Schnittstellen zu ERP und Buchhaltung:
//   - DATEV Buchungsstapel für Ausgangsrechnungen (kalk_rechnungen) und
//     freigegebene NU-Rechnungen (Kreditoren), Kostenstelle = Projektnummer
//   - CSV/JSON für SAP und andere ERP (Projekt-Controlling je Periode und
//     Kostenart, Rechnungen), UTF-8 mit BOM und Semikolon wie in Excel/SAP üblich
// Vor dem ersten echten Import mit Steuerberater bzw. ERP-Team abstimmen.

import { datevStapel, STANDARD_DATEV } from "../datev.js";
import { RECHNUNG_ART_LABEL } from "./abrechnung.js";
import { KOSTENART_CO_LABEL } from "./controlling.js";


export function datevAusgang(rechnungen, projekte, einstellungen = {}, { von = null, bis = null } = {}) {
  const e = { ...STANDARD_DATEV, ...einstellungen };
  const nachId = new Map((projekte || []).map(p => [p.id, p]));
  const liste = (rechnungen || []).filter(r => ["gestellt", "bezahlt"].includes(r.status) && (!von || r.datum >= von) && (!bis || r.datum <= bis));
  return datevStapel(liste.map(r => {
    const p = nachId.get(r.kalk_projekt_id) || {};
    return { betrag: Number(r.brutto) || 0, sh: Number(r.brutto) < 0 ? "H" : "S", konto: e.debitorenkonto, gegenkonto: r.steuerschuld_umkehr ? e.erloeskonto13b || e.erloeskonto : e.erloeskonto,
      datum: r.datum, beleg: r.nummer, text: `${RECHNUNG_ART_LABEL[r.art] || "Rechnung"} ${p.name || ""}`.slice(0, 60), kost1: p.nummer || "" };
  }).map(b => ({ ...b, betrag: Math.abs(b.betrag) })), e, { bezeichnung: "Ausgangsrechnungen Kalkulation" });
}

// NU-Rechnungen: Aufwand an Kreditor, netto (Bauleistungen unter Bauunternehmern: § 13b,
// die Steuer bucht DATEV über den BU-Schlüssel des Aufwandskontos — mit dem Steuerberater festlegen)
export function datevEingangNu(nuRechnungen, vergaben, projekte, einstellungen = {}, { von = null, bis = null } = {}) {
  const e = { ...STANDARD_DATEV, ...einstellungen };
  const vNachId = new Map((vergaben || []).map(v => [v.id, v]));
  const pNachId = new Map((projekte || []).map(p => [p.id, p]));
  const liste = (nuRechnungen || []).filter(r => ["freigegeben", "bezahlt"].includes(r.status) && (!von || (r.datum || r.eingang) >= von) && (!bis || (r.datum || r.eingang) <= bis));
  return datevStapel(liste.map(r => {
    const v = vNachId.get(r.vergabe_id) || {};
    const b = (v.bieter || []).find(x => x.id === v.vergeben_an) || {};
    const p = pNachId.get(r.kalk_projekt_id) || {};
    return { betrag: Number(r.geprueft) || 0, sh: "S", konto: e.nuAufwandskonto, gegenkonto: e.kreditorenkonto, datum: r.datum || r.eingang, beleg: r.nummer || "",
      text: `NU ${b.name || ""} ${v.titel || ""}`.trim().slice(0, 60), kost1: p.nummer || "" };
  }), e, { bezeichnung: "NU-Rechnungen Kalkulation" });
}

const csvWert = v => {
  if (v == null) return "";
  if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
  const s = String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (kopf, zeilen) => "﻿" + [kopf.join(";"), ...zeilen.map(z => z.map(csvWert).join(";"))].join("\r\n") + "\r\n";

// Projekt-Controlling je Periode und Kostenart (z. B. SAP CO/PS: PSP-Element = Projektnummer)
export function controllingCsv(projekte, meldungen) {
  const nachId = new Map((projekte || []).map(p => [p.id, p]));
  const zeilen = [];
  for (const m of (meldungen || []).filter(x => x.status === "gemeldet").sort((a, b) => String(a.monat).localeCompare(String(b.monat)))) {
    const p = nachId.get(m.kalk_projekt_id) || {};
    const periode = String(m.monat).slice(0, 7);
    for (const k of m.werte?.kostenarten || []) zeilen.push([p.nummer || "", p.name || "", periode, k.kostenart, KOSTENART_CO_LABEL[k.kostenart] || k.kostenart, k.sollKum, k.istKum, k.prognose]);
    const w = m.werte || {};
    zeilen.push([p.nummer || "", p.name || "", periode, "erloes", "Leistung (Erlös)", w.erloes?.kum, w.erloes?.kum, w.erloes?.prognose]);
    zeilen.push([p.nummer || "", p.name || "", periode, "ergebnis", "Ergebnis", w.ergebnis?.kalkuliert, null, w.ergebnis?.prognose]);
  }
  return csv(["Projektnummer", "Projekt", "Periode", "Kostenart", "Bezeichnung", "Soll kumuliert", "Ist kumuliert", "Prognose"], zeilen);
}

export function rechnungenCsv(projekte, rechnungen) {
  const nachId = new Map((projekte || []).map(p => [p.id, p]));
  return csv(["Projektnummer", "Projekt", "Rechnungsnummer", "Art", "Datum", "Leistung bis", "Status", "Netto", "Brutto", "§ 13b", "Bezahlt am", "Bezahlt"],
    (rechnungen || []).filter(r => r.status !== "entwurf").map(r => {
      const p = nachId.get(r.kalk_projekt_id) || {};
      return [p.nummer || "", p.name || "", r.nummer, RECHNUNG_ART_LABEL[r.art] || r.art, r.datum, r.leistung_bis, r.status, Number(r.netto) || 0, Number(r.brutto) || 0, r.steuerschuld_umkehr ? "ja" : "nein", r.bezahlt_am, r.bezahlt_betrag != null ? Number(r.bezahlt_betrag) : null];
    }));
}

// Ein JSON für ERP-Integrationen (stabile Feldnamen, Version im Kopf)
export function erpJson({ projekte, meldungen, rechnungen, nuRechnungen, erstellt = new Date().toISOString() }) {
  return JSON.stringify({ format: "polaris-kalkulation-export", version: 1, erstellt,
    projekte: (projekte || []).map(p => ({ id: p.id, nummer: p.nummer, name: p.name, status: p.status, auftraggeber: p.auftraggeber, gesellschaft_id: p.gesellschaft_id, arge: p.arge?.aktiv ? p.arge.partner : null })),
    leistungsmeldungen: (meldungen || []).filter(m => m.status === "gemeldet").map(m => ({ projekt_id: m.kalk_projekt_id, periode: String(m.monat).slice(0, 7), werte: m.werte })),
    rechnungen: (rechnungen || []).filter(r => r.status !== "entwurf").map(({ positionen, ...r }) => ({ ...r, positionen: positionen?.length || 0 })),
    nu_rechnungen: (nuRechnungen || []).filter(r => r.status !== "eingegangen").map(({ positionen, ...r }) => r),
  }, null, 2);
}

// ── SAP S/4HANA: Buchungsjournal für „Upload General Journal Entries“ (F2548) ──
// Spalten mit den technischen SAP-Feldnamen; das ERP-Team ordnet sie der
// Vorlage seines Systems zu (Vorlage dort herunterladen, gleiche Feldnamen).
// Je Beleg: Kopf (BUKRS, BLART, BLDAT, BUDAT, WAERS, XBLNR, BKTXT), je Zeile
// Konto oder Debitor/Kreditor, Betrag mit Vorzeichen (+ Soll, − Haben),
// Steuerkennzeichen und PSP-Element = Projektnummer. Jeder Beleg ist ausgeglichen.
export const STANDARD_SAP = {
  buchungskreis: "1000", waehrung: "EUR", belegartAusgang: "DR", belegartEingang: "KR",
  debitor: "", kreditor: "", erloeskonto: "", erloeskonto13b: "", aufwandskonto: "", steuerkonto: "",
  steuerAusgang: "A1", steuerAusgang13b: "A0", steuerEingang13b: "V0", pspPraefix: "",
};
export const SAP_SPALTEN = ["BELEG", "BUKRS", "BLART", "BLDAT", "BUDAT", "WAERS", "XBLNR", "BKTXT", "ZEILE", "HKONT", "KUNNR", "LIFNR", "WRBTR", "SHKZG", "MWSKZ", "PS_POSID", "SGTXT"];

export function sapJournal({ rechnungen = [], nuRechnungen = [], vergaben = [], projekte = [] }, einstellungen = {}, { von = null, bis = null } = {}) {
  const e = { ...STANDARD_SAP, ...einstellungen };
  const fehler = [];
  for (const [k, l] of [["buchungskreis", "Buchungskreis"], ["debitor", "Debitor"], ["erloeskonto", "Erlöskonto"], ["steuerkonto", "Steuerkonto"]])
    if (!String(e[k] || "").trim() && rechnungen.length) fehler.push(`${l} fehlt.`);
  if (nuRechnungen.length) for (const [k, l] of [["kreditor", "Kreditor"], ["aufwandskonto", "Aufwandskonto"]]) if (!String(e[k] || "").trim()) fehler.push(`${l} fehlt.`);
  const pNachId = new Map(projekte.map(p => [p.id, p]));
  const vNachId = new Map(vergaben.map(v => [v.id, v]));
  const datum = d => String(d || "").slice(0, 10);
  const imZeitraum = d => (!von || datum(d) >= von) && (!bis || datum(d) <= bis);
  const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
  const zeilen = [];
  let beleg = 0;
  const kopf = (art, d, ref, text) => ({ BELEG: ++beleg, BUKRS: e.buchungskreis, BLART: art, BLDAT: datum(d), BUDAT: datum(d), WAERS: e.waehrung, XBLNR: String(ref || "").slice(0, 16), BKTXT: String(text || "").slice(0, 25) });
  const psp = p => (p?.nummer ? `${e.pspPraefix || ""}${p.nummer}` : "");
  const zeile = (k, nr, f) => zeilen.push(SAP_SPALTEN.map(s => (s in f ? f[s] : s === "ZEILE" ? nr : k[s] ?? "")));

  for (const r of rechnungen.filter(x => ["gestellt", "bezahlt"].includes(x.status) && imZeitraum(x.datum))) {
    const p = pNachId.get(r.kalk_projekt_id) || {};
    const netto = r2(r.netto), brutto = r2(r.brutto), steuer = r2(brutto - netto), umkehr = !!r.steuerschuld_umkehr;
    if (!brutto) continue;
    const k = kopf(e.belegartAusgang, r.datum, r.nummer, `Rechnung ${p.nummer || ""}`);
    const text = `${p.name || ""}`.slice(0, 50);
    zeile(k, 1, { KUNNR: e.debitor, WRBTR: brutto, SHKZG: brutto >= 0 ? "S" : "H", SGTXT: text });
    zeile(k, 2, { HKONT: umkehr ? e.erloeskonto13b || e.erloeskonto : e.erloeskonto, WRBTR: -netto, SHKZG: netto >= 0 ? "H" : "S", MWSKZ: umkehr ? e.steuerAusgang13b : e.steuerAusgang, PS_POSID: psp(p), SGTXT: text });
    if (!umkehr && steuer) zeile(k, 3, { HKONT: e.steuerkonto, WRBTR: -steuer, SHKZG: steuer >= 0 ? "H" : "S", MWSKZ: e.steuerAusgang, SGTXT: "Umsatzsteuer" });
  }
  // NU-Rechnungen: Bauleistung unter Bauunternehmern (§ 13b), netto an Kreditor
  for (const r of nuRechnungen.filter(x => ["freigegeben", "bezahlt"].includes(x.status) && imZeitraum(x.datum || x.eingang))) {
    const v = vNachId.get(r.vergabe_id) || {};
    const b = (v.bieter || []).find(x => x.id === v.vergeben_an) || {};
    const p = pNachId.get(r.kalk_projekt_id) || {};
    const netto = r2(r.geprueft ?? r.gefordert);
    if (!netto) continue;
    const k = kopf(e.belegartEingang, r.datum || r.eingang, r.nummer, `NU ${p.nummer || ""}`);
    const text = `NU ${b.name || ""} ${v.titel || ""}`.trim().slice(0, 50);
    zeile(k, 1, { HKONT: e.aufwandskonto, WRBTR: netto, SHKZG: "S", MWSKZ: e.steuerEingang13b, PS_POSID: psp(p), SGTXT: text });
    zeile(k, 2, { LIFNR: b.sapKreditor || e.kreditor, WRBTR: -netto, SHKZG: "H", SGTXT: text });
  }
  return { fehler, belege: beleg, text: csv(SAP_SPALTEN, zeilen), dateiname: `SAP_Journal_${von || ""}_${bis || ""}.csv`.replace("__", "_") };
}
