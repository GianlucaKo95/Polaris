// Anbindung an Großhandels-Shops: IDS-Connect (ITEK, Handwerk) und OCI
// (Open Catalog Interface). Polaris öffnet den Shop des Händlers mit
// automatischer Anmeldung; der Händler schickt den Warenkorb an die
// Rücksprungadresse (Hook-URL) zurück. Den Empfang übernimmt der Dienst im
// Add-on-Container (server/dwg-dienst.mjs, /api/grosshandel/…).
//
// IDS-Aktionen: WKE = Warenkorb vom Shop empfangen, WKS = Warenkorb an den
// Shop senden (er kommt nach Bearbeitung mit Preisen zurück).

import { xmlLesen } from "./eRechnungLesen.js";

export const IDS_NS = "http://www.itek.de/Shop-Anbindung/Warenkorb/";

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const zahl = s => { const t = String(s ?? "").trim().replace(/\s/g, ""); if (!t) return null; const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(n) ? n : null; };

export const neuesToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
export const hookUrl = (basis, token) => `${String(basis).replace(/\/$/, "")}/api/grosshandel/rueckgabe/${token}`;

// Warenkorb für WKS: nur Artikelnummer und Menge (ganzzahlig aufgerundet)
export function idsWarenkorbXml(positionen, { datum = new Date() } = {}) {
  const d = datum.toISOString();
  const items = positionen.filter(p => p.artikelnummer && Number(p.menge) > 0)
    .map(p => `<OrderItem><ArtNo>${esc(p.artikelnummer)}</ArtNo><Qty>${Math.ceil(Number(p.menge) - 1e-9)}</Qty></OrderItem>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Warenkorb xmlns="${IDS_NS}"><WarenkorbInfo><Date>${d.slice(0, 10)}</Date><Time>${d.slice(11, 19)}</Time><Version>2.5</Version></WarenkorbInfo><Order>${items}</Order></Warenkorb>`;
}

// Felder für den Shop-Aufruf (als Formular per POST, damit das Passwort nicht in der Adresszeile steht)
export function idsAufruf(zugang, { aktion = "WKE", hook, warenkorb = null } = {}) {
  const felder = { action: aktion, hookurl: hook, version: zugang.version || "2.5" };
  if (zugang.kundennummer) felder.kndnr = zugang.kundennummer;
  if (zugang.benutzer) felder.name_kunde = zugang.benutzer;
  if (zugang.passwort) felder.pw_kunde = zugang.passwort;
  if (warenkorb) felder.warenkorb = warenkorb;
  return { url: zugang.url, felder };
}
export function ociAufruf(zugang, { hook }) {
  const felder = { HOOK_URL: hook, "~OkCode": "ADDI", "~TARGET": "_top", "~CALLER": "CTLG" };
  if (zugang.benutzer) felder.USERNAME = zugang.benutzer;
  if (zugang.passwort) felder.PASSWORD = zugang.passwort;
  if (zugang.kundennummer) felder.CUSTOMER = zugang.kundennummer;
  return { url: zugang.url, felder };
}

const kind = (k, n) => k?.kinder.find(c => c.name === n) || null;
const txt = (k, n) => (kind(k, n)?.text || "").trim();

// IDS-Warenkorb (WKE-Rückgabe) lesen
export function idsWarenkorbLesen(xml) {
  const w = xmlLesen(String(xml || "").replace(/^﻿/, ""));
  if (!w || w.name !== "Warenkorb") throw new Error("Kein IDS-Warenkorb.");
  const order = kind(w, "Order");
  const lieferant = txt(kind(kind(order, "SupplierInfo"), "Address"), "Name1");
  const waehrung = txt(kind(order, "OrderInfo"), "Cur") || "EUR";
  const positionen = (order?.kinder || []).filter(k => k.name === "OrderItem").map(i => {
    const menge = zahl(txt(i, "Qty")) || 0;
    const netto = zahl(txt(i, "NetPrice")), angebot = zahl(txt(i, "OfferPrice"));
    const basis = zahl(txt(i, "PriceBasis")) || 1;
    // NetPrice/OfferPrice gelten für die Bestellmenge; Einzelpreis daraus ableiten
    const je = (p) => p == null ? null : menge > 0 ? Math.round(p / menge * 10000) / 10000 : Math.round(p / basis * 10000) / 10000;
    return { artikelnummer: txt(i, "ArtNo"), ean: txt(i, "EAN"), bezeichnung: txt(i, "Kurztext") || txt(i, "Langtext").slice(0, 80), langtext: txt(i, "Langtext"),
      menge, einheit: einheitAusIso(txt(i, "QU")), preisNetto: je(netto), preisListe: je(angebot), mwst: zahl(txt(i, "VAT")) };
  });
  return { lieferant, waehrung, positionen };
}

// OCI-Rückgabe: Formularfelder NEW_ITEM-…[n]
export function ociWarenkorbLesen(felder) {
  const je = new Map();
  for (const [k, v] of Object.entries(felder || {})) {
    const m = k.match(/^NEW_ITEM-([A-Z_0-9]+(?::\d+)?)\[(\d*)\]$/i);
    if (!m) continue;
    const n = m[2] || "1";
    if (!je.has(n)) je.set(n, {});
    je.get(n)[m[1].toUpperCase()] = Array.isArray(v) ? v[0] : v;
  }
  const positionen = [...je.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([, f]) => {
    const pe = zahl(f.PRICEUNIT) || 1;
    const preis = zahl(f.PRICE);
    return { artikelnummer: f.VENDORMAT || f.MATNR || "", ean: f.EXT_PRODUCT_ID || "", bezeichnung: f.DESCRIPTION || "", langtext: f["LONGTEXT_1:132"] || f.LONGTEXT || "",
      menge: zahl(f.QUANTITY) || 0, einheit: einheitAusIso(f.UNIT), preisNetto: preis == null ? null : Math.round(preis / pe * 10000) / 10000, preisListe: null, mwst: null, lieferant: f.VENDOR || "" };
  }).filter(p => p.artikelnummer || p.bezeichnung);
  return { lieferant: positionen[0]?.lieferant || "", waehrung: felder["NEW_ITEM-CURRENCY[1]"] || "EUR", positionen };
}

const ISO = { PCE: "Stk", EA: "Stk", ST: "Stk", C62: "Stk", H87: "Stk", MTR: "m", MTK: "m²", MTQ: "m³", KGM: "kg", TNE: "t", LTR: "l", RO: "Rolle", XRO: "Rolle", PK: "Pak", XPK: "Pak", SA: "Sack", XSA: "Sack", PR: "Paar", SET: "Set", HUR: "h" };
export const einheitAusIso = c => ISO[String(c || "").toUpperCase()] || c || "Stk";

// Rückgabe des Dienstes auswerten (art: "ids" mit warenkorb-XML oder "oci" mit Feldern)
export function rueckgabeLesen(r) {
  if (!r) return null;
  if (r.warenkorb) return { ...idsWarenkorbLesen(r.warenkorb), format: "IDS" };
  return { ...ociWarenkorbLesen(r.felder || {}), format: "OCI" };
}

// Zugänge nur auf diesem Gerät speichern (Passwörter gehören nicht in die Datenbank)
const SCHLUESSEL = "polaris-grosshandel-zugaenge";
export function zugaengeLaden(speicher = typeof localStorage !== "undefined" ? localStorage : null) {
  try { return JSON.parse(speicher?.getItem(SCHLUESSEL) || "[]"); } catch { return []; }
}
export function zugaengeSpeichern(liste, speicher = typeof localStorage !== "undefined" ? localStorage : null) {
  try { speicher?.setItem(SCHLUESSEL, JSON.stringify(liste)); } catch { /* voll oder gesperrt */ }
}

// Shop in neuem Fenster per POST öffnen
export function shopOeffnen({ url, felder }) {
  const name = `shop-${Date.now()}`;
  const fenster = window.open("about:blank", name);
  const f = document.createElement("form");
  f.method = "POST"; f.action = url; f.target = name; f.acceptCharset = "UTF-8"; f.style.display = "none";
  for (const [k, v] of Object.entries(felder)) { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f); f.submit(); f.remove();
  return fenster;
}

// Auf die Rückgabe warten (der Dienst hält sie bis zu 30 Minuten)
export async function rueckgabeAbholen(token, { signal, intervall = 2000 } = {}) {
  for (;;) {
    if (signal?.aborted) throw new Error("abgebrochen");
    const r = await fetch(`/api/grosshandel/korb/${token}`, { signal, cache: "no-store" }).catch(() => null);
    if (r?.status === 200) return r.json();
    if (r && r.status !== 204) throw new Error("Der Großhandelsdienst antwortet nicht. Die Shop-Anbindung gibt es nur in der Web-Version von Polaris.");
    await new Promise(ok => setTimeout(ok, intervall));
  }
}
