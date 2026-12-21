// Datanorm 4 und 5: Artikel- und Preisdateien des Baustoff- und
// Dachfachhandels. Gelesen werden
//   V  Vorlaufsatz (Lieferant, Datum)
//   A  Artikel (Kurztexte, Preiskennzeichen, Preiseinheit, Mengeneinheit, Preis, Rabattgruppe)
//   B  Zusatz (Matchcode, EAN) – nur EAN
//   P  Preisänderung (bis zu drei Artikel je Satz)
//   R  Rabattgruppe mit Rabattsatz (nur in Rabattdateien)
// Andere Sätze (Texte, Warengruppen, Sets) werden übersprungen.
// Preise werden je Mengeneinheit umgerechnet (Preiseinheit 0–3 = je 1/10/100/1000).

const PE = { 0: 1, 1: 10, 2: 100, 3: 1000 };

// Datanorm 4 ist meist in Codepage 850 (DOS), Datanorm 5 in Windows-1252 oder UTF-8.
const CP850 = { 0x81: "ü", 0x84: "ä", 0x94: "ö", 0x8e: "Ä", 0x99: "Ö", 0x9a: "Ü", 0xe1: "ß", 0x82: "é", 0x85: "à", 0x8a: "è", 0xf8: "°", 0xfd: "²", 0xfc: "³", 0xe6: "µ", 0x9c: "£", 0xd5: "€" };
export function datanormDekodieren(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(u8).replace(/^﻿/, ""); } catch { /* kein UTF-8 */ }
  let dos = 0, win = 0;
  for (const b of u8) { if (b === 0x81 || b === 0x84 || b === 0x94 || b === 0xe1) dos++; if (b === 0xe4 || b === 0xf6 || b === 0xfc || b === 0xdf) win++; }
  if (dos > win) return Array.from(u8, b => (b < 0x80 ? String.fromCharCode(b) : CP850[b] || "?")).join("");
  return new TextDecoder("windows-1252").decode(u8);
}

const zahl = (s, impliziteNk = 2) => {
  const t = String(s ?? "").trim();
  if (!t) return null;
  if (/[.,]/.test(t)) { const n = Number(t.replace(/\./g, t.includes(",") ? "" : ".").replace(",", ".")); return Number.isFinite(n) ? n : null; }
  const n = Number(t);
  return Number.isFinite(n) ? n / 10 ** impliziteNk : null;
};
const einheitLesbar = e => {
  const t = String(e || "").trim().toUpperCase();
  return ({ STK: "Stk", ST: "Stk", STCK: "Stk", M: "m", LFM: "m", M2: "m²", QM: "m²", M3: "m³", CBM: "m³", KG: "kg", T: "t", L: "l", LTR: "l",
    RO: "Rolle", ROL: "Rolle", PAK: "Pak", PCK: "Pak", SA: "Sack", SCK: "Sack", EIM: "Eimer", KAR: "Karton", PAL: "Pal", DS: "Dose", TB: "Tube", KRT: "Kartusche", SET: "Set" })[t] || (t ? t.charAt(0) + t.slice(1).toLowerCase() : "Stk");
};

export function datanormLesen(text) {
  const artikel = new Map();
  const rabatte = new Map();
  const kopf = { lieferant: "", datum: "", version: "" };
  let preisSaetze = 0, unbekannt = 0;
  for (const roh of String(text || "").split(/\r?\n/)) {
    const zeile = roh.replace(/\s+$/, "");
    if (!zeile) continue;
    const f = zeile.split(";");
    const art = f[0].trim().toUpperCase();
    if (art === "V" || /^V\s/.test(zeile)) {
      const texte = f.slice(1).map(x => x.trim()).filter(x => x && !/^\d+$/.test(x));
      kopf.lieferant = kopf.lieferant || texte.sort((a, b) => b.length - a.length)[0] || "";
      kopf.datum = kopf.datum || (f.find(x => /^\d{6,8}$/.test(x.trim())) || "").trim();
      kopf.version = kopf.version || (f.find(x => /^0?[45]\d{0,2}$/.test(x.trim())) || "").trim();
      continue;
    }
    if (art === "A") {
      const nr = (f[2] || "").trim();
      if (!nr) continue;
      if ((f[1] || "").trim().toUpperCase() === "L") { artikel.delete(nr); continue; }
      const pe = PE[Number((f[7] || "0").trim())] || 1;
      const preis = zahl(f[9]);
      artikel.set(nr, {
        artikelnummer: nr,
        bezeichnung: [f[4], f[5]].map(x => (x || "").trim()).filter(Boolean).join(" "),
        preisart: (f[6] || "").trim() === "2" ? "netto" : "brutto",
        einheit: einheitLesbar(f[8]),
        preis: preis == null ? null : Math.round(preis / pe * 10000) / 10000,
        rabattgruppe: (f[10] || "").trim(),
        warengruppe: (f[11] || "").trim(),
        ean: artikel.get(nr)?.ean || "",
      });
      continue;
    }
    if (art === "B") {
      const nr = (f[2] || "").trim();
      const ean = f.map(x => x.trim()).find(x => /^\d{8}$|^\d{13}$/.test(x));
      if (nr && ean && artikel.has(nr)) artikel.get(nr).ean = ean;
      continue;
    }
    if (art === "P") {
      preisSaetze++;
      // P;A; danach bis zu drei Blöcke: Artikelnummer;Preiskennzeichen;Preis;Rabattkennzeichen;Rabatt1;Rabatt2;Rabatt3
      for (let i = 2; i + 2 < f.length; i += 7) {
        const nr = (f[i] || "").trim();
        const p = zahl(f[i + 2]);
        if (!nr || p == null) continue;
        const a = artikel.get(nr);
        if (a) { a.preis = p; a.preisart = (f[i + 1] || "").trim() === "2" ? "netto" : "brutto"; a.preisNeu = true; }
        else artikel.set(nr, { artikelnummer: nr, bezeichnung: "", preisart: (f[i + 1] || "").trim() === "2" ? "netto" : "brutto", einheit: "Stk", preis: p, rabattgruppe: "", warengruppe: "", ean: "", nurPreis: true });
      }
      continue;
    }
    if (art === "R") {
      // R;N;Rabattgruppe;Rabattkennzeichen;Rabatt (in Prozent mit 2 NK);Bezeichnung
      const g = (f[2] || "").trim();
      const r = zahl(f[4]);
      if (g && r != null) rabatte.set(g, { gruppe: g, prozent: r, bezeichnung: (f[5] || "").trim() });
      continue;
    }
    unbekannt++;
  }
  return { kopf, artikel: [...artikel.values()], rabatte: [...rabatte.values()], preisSaetze, unbekannt };
}

// Einkaufspreis je Einheit: Netto bleibt, Brutto (Listenpreis) abzüglich Rabattgruppe bzw. Pauschalrabatt.
export function einkaufspreis(a, { rabatte = [], pauschalRabatt = 0 } = {}) {
  if (a.preis == null) return null;
  if (a.preisart === "netto") return Math.round(a.preis * 100) / 100;
  const r = rabatte.find(x => x.gruppe && x.gruppe === a.rabattgruppe)?.prozent ?? (Number(pauschalRabatt) || 0);
  return Math.round(a.preis * (1 - r / 100) * 100) / 100;
}

export function artikelSuchen(artikel, suche, max = 200) {
  const w = String(suche || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length) return artikel.slice(0, max);
  const out = [];
  for (const a of artikel) {
    const t = `${a.artikelnummer} ${a.bezeichnung} ${a.ean}`.toLowerCase();
    if (w.every(x => t.includes(x))) { out.push(a); if (out.length >= max) break; }
  }
  return out;
}

// Übernahme in die Kalkulationspreise (Kategorie Material). Bestehende Preise
// desselben Lieferanten und derselben Artikelnummer werden aktualisiert.
export function inKalkulationspreise(bestehend, auswahl, { lieferant = "", rabatte = [], pauschalRabatt = 0, datum = new Date().toLocaleDateString("sv-SE"), neueId = () => Date.now() + Math.random(), quelle = "datanorm" } = {}) {
  const liste = [...(bestehend || [])];
  let neu = 0, aktualisiert = 0;
  for (const a of auswahl) {
    const preis = einkaufspreis(a, { rabatte, pauschalRabatt });
    if (preis == null) continue;
    const i = liste.findIndex(p => p.artikelnummer === a.artikelnummer && (p.lieferant || "") === lieferant);
    const eintrag = { kategorie: "material", bezeichnung: a.bezeichnung || liste[i]?.bezeichnung || a.artikelnummer, einheit: a.einheit, preis,
      artikelnummer: a.artikelnummer, lieferant, quelle, preisstand: datum, ...(a.ean ? { ean: a.ean } : {}) };
    if (i >= 0) { liste[i] = { ...liste[i], ...eintrag, bezeichnung: liste[i].bezeichnung || eintrag.bezeichnung }; aktualisiert++; }
    else { liste.push({ id: neueId(), ...eintrag }); neu++; }
  }
  return { liste, neu, aktualisiert };
}

// Preispflege: alle bereits übernommenen Artikel dieses Lieferanten mit der neuen Datei abgleichen.
export function preiseAktualisieren(bestehend, artikel, optionen = {}) {
  const lieferant = optionen.lieferant || "";
  const nachNr = new Map(artikel.map(a => [a.artikelnummer, a]));
  const treffer = (bestehend || []).filter(p => p.quelle === "datanorm" && (p.lieferant || "") === lieferant && nachNr.has(p.artikelnummer)).map(p => nachNr.get(p.artikelnummer));
  return { ...inKalkulationspreise(bestehend, treffer, optionen), geprueft: treffer.length };
}
