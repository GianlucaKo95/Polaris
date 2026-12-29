// Stammpositionen aus anderen Programmen übernehmen.
//
// Quellen
//   GAEB DA XML (X81–X86, X31) und GAEB 90/2000 (D81–D86, P81–P86): Texte, Einheit, EP und,
//     wenn das Programm sie mitgibt, die Preisanteile (UPComp1–6: Lohn, Stoffe, Geräte …).
//   Excel (.xlsx) und CSV: freie Spalten; die Kopfzeile wird gesucht, die Spalten werden an
//     ihren Überschriften erkannt und lassen sich im Dialog ändern. Zeilen ohne Einheit und
//     Preis gelten als Gruppenüberschrift (→ Gewerk der folgenden Zeilen).
//
// Aus jedem Eintrag wird eine Stammposition mit Rezeptur je Einheit (lib/stammpositionen.js):
//   Lohn         → Stunden je Einheit × Mittellohn-Kalkulationspreis (Stunden direkt oder Lohnkosten ÷ Mittellohn)
//   Stoffe       → „Stoffkosten pauschal“ (1 € je €), Geräte → „Gerätekosten pauschal“, Sonstiges → „Sonstige Kosten pauschal“
//   Nachunternehmer → fremdleistungJeEinheit
//   nur ein EP   → Stoffkosten pauschal, so dass mit den eigenen Zuschlägen derselbe EP herauskommt
// Preisanteile (mit Zuschlägen, z. B. aus GAEB) werden mit den eigenen Zuschlägen auf Kosten zurückgerechnet.

import { unzipSync, strFromU8 } from "fflate";
import { stammpositionEp } from "./stammpositionen.js";

export const FELDER = [
  ["nummer", "Nummer"], ["kurztext", "Kurztext"], ["langtext", "Langtext"], ["einheit", "Einheit"], ["gewerk", "Gewerk / Gruppe"],
  ["ep", "Einheitspreis"], ["stunden", "Lohnstunden je Einheit"], ["minuten", "Lohnminuten je Einheit"], ["lohn", "Lohn €"],
  ["stoffe", "Stoffe €"], ["geraete", "Geräte €"], ["sonstiges", "Sonstiges €"], ["nu", "Nachunternehmer €"],
];
export const FELD_LABEL = Object.fromEntries(FELDER);
const ERKENNUNG = [
  ["nummer", /^(nr\.?|nummer|pos(ition)?s?\.?\s*nr\.?|oz|ordnungszahl|artikel(nr|nummer)?|kurzbez|leistungsnr|lv-?nr|id|schl(ü|ue)ssel)$/i],
  ["kurztext", /^(kurztext|bezeichnung|leistung|benennung|text|position|beschreibung kurz|titel)$/i],
  ["langtext", /^(langtext|beschreibung|leistungsbeschreibung|text lang|ausf(ü|ue)hrung)$/i],
  ["einheit", /^(einheit|me|mengeneinheit|eh|dim)$/i],
  ["gewerk", /^(gewerk|gruppe|kategorie|hauptgruppe|warengruppe|kapitel|leistungsbereich|lb)$/i],
  ["ep", /^(ep|e\.?p\.?|einheitspreis|preis|vk|vk-?preis|verkaufspreis|ep netto|preis je einheit)$/i],
  ["stunden", /^(stunden|std\.?|zeitansatz|zeit|lohnstunden|h je einheit|std\/einheit|aw|arbeitszeit)$/i],
  ["minuten", /^(min\.?|minuten|lohnminuten|zeit min|min\/einheit)$/i],
  ["lohn", /^(lohn|lohnkosten|lohnanteil|ep lohn|lohn €|lohn eur)$/i],
  ["stoffe", /^(stoffe?|material|materialkosten|stoffkosten|ep stoffe|ep material|materialanteil|stoffanteil)$/i],
  ["geraete", /^(ger(ä|ae)te?|ger(ä|ae)tekosten|ep ger(ä|ae)te?|ger(ä|ae)teanteil|maschinen)$/i],
  ["sonstiges", /^(sonstige?s?|sonstige kosten|ep sonstiges|sonst\.?)$/i],
  ["nu", /^(nu|nachunternehmer|fremdleistung|subunternehmer|fremd|nu-?leistung|ep nu)$/i],
];

// ── Tabellen lesen ────────────────────────────────────────────────────────
export function csvLesen(text) {
  const t = String(text || "").replace(/^﻿/, "");
  const ersteZeilen = t.split(/\r?\n/).slice(0, 10).join("\n");
  const trenner = [";", "\t", ","].map(z => [z, (ersteZeilen.match(new RegExp(z === "\t" ? "\\t" : z, "g")) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
  const zeilen = []; let zeile = [], feld = "", inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) { if (c === '"') { if (t[i + 1] === '"') { feld += '"'; i++; } else inQ = false; } else feld += c; continue; }
    if (c === '"') inQ = true;
    else if (c === trenner) { zeile.push(feld); feld = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; zeile.push(feld); zeilen.push(zeile); zeile = []; feld = ""; }
    else feld += c;
  }
  if (feld || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen.filter(z => z.some(x => String(x).trim()));
}

// Zeichenreferenzen (&#228; &#xE4;) schreiben manche Programme statt UTF-8 (z. B. openpyxl)
const xmlText = s => String(s).replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, "&");
const spalteIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
// Erstes Tabellenblatt einer .xlsx (Office Open XML) als Zeilen mit Texten
export function xlsxLesen(bytes) {
  const z = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const datei = n => (z[n] ? strFromU8(z[n]) : null);
  const strings = [];
  const ss = datei("xl/sharedStrings.xml");
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) strings.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlText(x[1])).join(""));
  let blatt = "xl/worksheets/sheet1.xml";
  const wb = datei("xl/workbook.xml"), rels = datei("xl/_rels/workbook.xml.rels");
  const rid = wb?.match(/<sheet\b[^>]*r:id="([^"]+)"/)?.[1];
  const ziel = rid && rels ? rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${rid}"`)) : null;
  if (ziel) blatt = `xl/${(ziel[1] || ziel[2]).replace(/^\/?xl\//, "")}`;
  const xml = datei(blatt) || datei("xl/worksheets/sheet1.xml");
  if (!xml) throw new Error("Kein Tabellenblatt gefunden");
  const zeilen = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const z2 = [];
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attr = c[1], inhalt = c[2] || "";
      const ref = attr.match(/r="([A-Z]+\d+)"/)?.[1];
      const typ = attr.match(/t="([^"]+)"/)?.[1];
      let w = "";
      if (typ === "inlineStr") w = [...inhalt.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlText(x[1])).join("");
      else { const v = inhalt.match(/<v>([\s\S]*?)<\/v>/)?.[1]; if (v != null) w = typ === "s" ? strings[Number(v)] ?? "" : xmlText(v); }
      z2[ref ? spalteIndex(ref) : z2.length] = w;
    }
    zeilen.push(Array.from(z2, x => x ?? ""));
  }
  return zeilen.filter(z => z.some(x => String(x).trim()));
}

// Zahl aus deutscher oder englischer Schreibweise („1.234,50“, „1234.5“, „12,5 €“)
export function zahlLesen(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = String(v ?? "").replace(/[€\s]|EUR/gi, "").trim();
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// Kopfzeile suchen und Spalten zuordnen
export function spaltenErkennen(zeilen) {
  let best = { kopf: 0, zuordnung: {}, treffer: 0 };
  zeilen.slice(0, 20).forEach((z, i) => {
    const zuordnung = {};
    z.forEach((zelle, s) => {
      const t = String(zelle).trim().replace(/\s+/g, " ").replace(/[:*]$/, "");
      const f = ERKENNUNG.find(([feld, re]) => re.test(t) && zuordnung[feld] == null);
      if (f) zuordnung[f[0]] = s;
    });
    const treffer = Object.keys(zuordnung).length;
    if (treffer > best.treffer) best = { kopf: i, zuordnung, treffer };
  });
  return best;
}

export function tabelleZuEintraegen(zeilen, zuordnung, kopf) {
  const wert = (z, f) => (zuordnung[f] == null ? "" : String(z[zuordnung[f]] ?? "").trim());
  const eintraege = [];
  let gruppe = "";
  for (const z of zeilen.slice(kopf + 1)) {
    const kurz = wert(z, "kurztext") || wert(z, "langtext").split("\n")[0];
    if (!kurz) continue;
    const einheit = wert(z, "einheit");
    const zahlen = Object.fromEntries(["ep", "stunden", "minuten", "lohn", "stoffe", "geraete", "sonstiges", "nu"].map(f => [f, zahlLesen(wert(z, f))]));
    const hatPreis = Object.values(zahlen).some(n => n != null && n !== 0);
    // Gruppenzeile: Text ohne Einheit und ohne Preis
    if (!einheit && !hatPreis) { gruppe = kurz.replace(/^[─\-=\s]+|[─\-=\s]+$/g, ""); continue; }
    const stunden = zahlen.stunden ?? (zahlen.minuten != null ? zahlen.minuten / 60 : null);
    const anteile = {};
    for (const f of ["lohn", "stoffe", "geraete", "sonstiges", "nu"]) if (zahlen[f]) anteile[f] = zahlen[f];
    eintraege.push({ nummer: wert(z, "nummer"), kurztext: kurz, langtext: wert(z, "langtext"), einheit, gewerk: wert(z, "gewerk") || gruppe,
      ep: zahlen.ep, stunden, anteile });
  }
  return eintraege;
}

// ── GAEB ──────────────────────────────────────────────────────────────────
const ANTEIL_NACH_LABEL = [["lohn", /lohn|arbeit/i], ["stoffe", /stoff|material/i], ["geraete", /ger(ä|ae)t|maschin/i], ["nu", /nach|fremd|sub|nu\b/i], ["sonstiges", /sonst/i]];
const ANTEIL_STANDARD = { 1: "lohn", 2: "stoffe", 3: "geraete", 4: "sonstiges", 5: "nu", 6: "sonstiges" };
export function gaebZuEintraegen({ positionen = [], anteilLabels = {} }) {
  const art = {};
  for (const n of ["1", "2", "3", "4", "5", "6"]) {
    const l = anteilLabels[n];
    art[n] = (l && ANTEIL_NACH_LABEL.find(([, re]) => re.test(l))?.[0]) || ANTEIL_STANDARD[n];
  }
  return positionen.filter(p => p.typ === "position" && (p.kurztext || p.bez)).map(p => {
    const text = String(p.bez || "").replace(/^\[[^\]]+\]\s*/, "");
    const kurz = p.kurztext || text.split("\n")[0].trim();
    const anteile = {};
    for (const [n, v] of Object.entries(p.anteile || {})) if (v) anteile[art[n]] = (anteile[art[n]] || 0) + v;
    const titel = String(p.titelPfad || "").split(" / ")[0].replace(/^T[\d.]*:\s*/, "");
    return { nummer: p.oz || "", kurztext: kurz.slice(0, 300), langtext: text === kurz ? "" : text, einheit: p.einheit || "", gewerk: titel, ep: p.ep || null, stunden: null, anteile, preisanteile: true };
  });
}

export async function dateiLesen(file) {
  const name = file.name.toLowerCase();
  if (/\.(x8[0-9]|x3[0-9]|xml)$/.test(name)) {
    const { parseGaebXml } = await import("./gaebXml.js");
    const g = parseGaebXml(await file.text());
    if (!g.positionen.length) throw new Error(g.warnungen[0] || "Keine Positionen gefunden");
    return { art: "gaeb", eintraege: gaebZuEintraegen(g), hinweise: g.warnungen.slice(0, 5) };
  }
  if (/\.(d8[0-9]|p8[0-9])$/.test(name)) {
    const { parseGaeb90, gaeb90DateiLesen } = await import("./gaeb90.js");
    const g = parseGaeb90(await gaeb90DateiLesen(file));
    return { art: "gaeb", eintraege: gaebZuEintraegen({ positionen: g.positionen || [] }), hinweise: (g.warnungen || []).slice(0, 5) };
  }
  if (/\.xlsx$/.test(name)) return { art: "tabelle", zeilen: xlsxLesen(new Uint8Array(await file.arrayBuffer())) };
  if (/\.xls$/.test(name)) throw new Error("Alte Excel-Dateien (.xls) bitte in Excel als .xlsx oder .csv speichern.");
  if (/\.(csv|txt|tsv)$/.test(name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }
    return { art: "tabelle", zeilen: csvLesen(text) };
  }
  throw new Error("Unbekanntes Format. Möglich sind GAEB (X81–X86, D81–D86), Excel (.xlsx) und CSV.");
}

// ── In Stammpositionen übernehmen ─────────────────────────────────────────
export const PAUSCHAL = {
  stoffe: { bez: "Stoffkosten pauschal (Import)", kategorie: "material" },
  geraete: { bez: "Gerätekosten pauschal (Import)", kategorie: "geraet" },
  sonstiges: { bez: "Sonstige Kosten pauschal (Import)", kategorie: "material" },
};
const r4 = x => Math.round(x * 10000) / 10000;
const schluessel = e => (e.nummer ? `nr:${String(e.nummer).trim().toLowerCase()}` : `t:${e.kurztext.trim().toLowerCase()}|${String(e.einheit).trim().toLowerCase()}`);

// optionen: { bestehend, kalkulationspreise, standardZuschlaege, mittellohn, werteSind: "kosten"|"preisanteile", modus: "ergaenzen"|"aktualisieren", neueId }
export function inStammpositionen(eintraege, { bestehend = [], kalkulationspreise = [], standardZuschlaege = {}, mittellohn = 0, werteSind = null, modus = "ergaenzen", neueId = () => Date.now() + Math.random() } = {}) {
  const preise = [...kalkulationspreise];
  const neuePreise = [];
  const holePreis = (filter, anlegen) => {
    let p = preise.find(filter);
    if (!p) { p = { id: neueId(), ...anlegen, quelle: "import" }; preise.push(p); neuePreise.push(p); }
    return p;
  };
  let lohn = preise.find(p => p.kategorie === "lohn" && p.einheit === "h" && /mittellohn/i.test(p.bez || "")) || preise.find(p => p.kategorie === "lohn" && p.einheit === "h");
  const lohnHolen = () => lohn || (lohn = holePreis(() => false, { bez: "Mittellohn", kategorie: "lohn", einheit: "h", preis: Number(mittellohn) || 50 }));
  const pauschal = art => holePreis(p => p.bez === PAUSCHAL[art].bez, { ...PAUSCHAL[art], einheit: "€", preis: 1 });
  const z = { lohn: Number(standardZuschlaege?.zuschlagLohn) || 0, stoffe: Number(standardZuschlaege?.zuschlagMaterial) || 0, geraete: Number(standardZuschlaege?.zuschlagGeraet) || 0,
    sonstiges: Number(standardZuschlaege?.zuschlagMaterial) || 0, nu: Number(standardZuschlaege?.zuschlagFremdleistung) || 0 };

  const liste = [...bestehend];
  const index = new Map(liste.map((sp, i) => [schluessel({ nummer: sp.nummer, kurztext: sp.bez || "", einheit: sp.einheit || "" }), i]));
  const bericht = { neu: 0, aktualisiert: 0, uebersprungen: 0, ohneAufschluesselung: 0, ohnePreis: 0, abweichungen: [] };
  const gesehen = new Set();

  for (const e of eintraege) {
    const key = schluessel(e);
    if (gesehen.has(key)) { bericht.uebersprungen++; continue; }
    gesehen.add(key);
    const vorhanden = index.get(key);
    if (vorhanden != null && modus !== "aktualisieren") { bericht.uebersprungen++; continue; }
    const mitZuschlag = (werteSind || (e.preisanteile ? "preisanteile" : "kosten")) === "preisanteile";
    const kosten = art => (e.anteile?.[art] || 0) / (mitZuschlag ? 1 + z[art] / 100 : 1);
    const rezeptur = [];
    let stunden = e.stunden != null ? Number(e.stunden) : null;
    if (stunden == null && e.anteile?.lohn) { const l = lohnHolen(); stunden = l.preis ? kosten("lohn") / l.preis : null; }
    if (stunden) rezeptur.push({ stammId: lohnHolen().id, mengeJeEinheit: r4(stunden) });
    for (const art of ["stoffe", "geraete", "sonstiges"]) if (kosten(art)) rezeptur.push({ stammId: pauschal(art).id, mengeJeEinheit: r4(kosten(art)) });
    let fremd = kosten("nu");
    const aufgeschluesselt = rezeptur.length > 0 || fremd > 0;
    if (!aufgeschluesselt && e.ep) {
      // Nur ein Verkaufspreis: als Stoffkosten pauschal, so dass der EP mit den eigenen Zuschlägen gleich bleibt
      rezeptur.push({ stammId: pauschal("stoffe").id, mengeJeEinheit: r4(e.ep / (1 + z.stoffe / 100)) });
      bericht.ohneAufschluesselung++;
    }
    if (!aufgeschluesselt && !e.ep) bericht.ohnePreis++;
    const sp = {
      ...(vorhanden != null ? liste[vorhanden] : {}),
      ...(vorhanden == null ? { id: neueId() } : {}),
      bez: e.kurztext, langtext: e.langtext || (vorhanden != null ? liste[vorhanden].langtext || "" : ""), gewerk: e.gewerk || (vorhanden != null ? liste[vorhanden].gewerk || "" : ""),
      einheit: e.einheit || "St", variablen: vorhanden != null ? liste[vorhanden].variablen || [] : [], rezeptur, fremdleistungJeEinheit: r4(fremd),
      ...(e.nummer ? { nummer: String(e.nummer) } : {}),
      import: { ep: e.ep ?? null, aufgeschluesselt, am: new Date().toLocaleDateString("sv-SE") },
    };
    if (e.ep) {
      const neuEp = stammpositionEp(sp, preise, standardZuschlaege);
      if (Math.abs(neuEp - e.ep) > Math.max(0.05, e.ep * 0.02)) bericht.abweichungen.push({ nummer: e.nummer, kurztext: e.kurztext, ep: e.ep, polaris: neuEp });
    }
    if (vorhanden != null) { liste[vorhanden] = sp; bericht.aktualisiert++; } else { index.set(key, liste.length); liste.push(sp); bericht.neu++; }
  }
  return { stammpositionen: liste, kalkulationspreise: preise, neuePreise, bericht };
}
