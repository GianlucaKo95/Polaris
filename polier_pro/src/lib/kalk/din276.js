// Kosten nach DIN 276 (2.34): Kostengruppen an LV-Titeln und -Positionen,
// Budget des Bauherrn je Kostengruppe, Auftrag, Nachträge, Prognose,
// Abrechnung und kalkulierte Kosten je Kostengruppe, Kennwerte je m² BGF.
// Gliederung nach DIN 276:2018-12 (Kurzbezeichnungen, 1.–3. Ebene; 3. Ebene
// für KG 300 und 400). Zuordnung über die Ordnungszahl, damit sie über alle
// Stände (Angebot, Auftrag, Arbeitskalkulation) hinweg gilt, auch gesperrte.
//
// projekt.din276 = { zuordnung: { "<OZ>": "363" }, nachtraege: { "<id>": "363" },
//                    budget: { "360": 120000 }, bezug: { bgf, bri, nuf, dach } }

import { baumIndex, gpCent, ozNorm, rundeCent } from "./lvBaum.js";
import { standBerechnen } from "./rechenkern.js";
import { aufmassJePosition, schluessel, istBeauftragt } from "./abrechnung.js";

const KG_TEXT = `
100 Grundstück
110 Grundstückswert
120 Grundstücksnebenkosten
130 Rechte Dritter
190 Sonstiges zur KG 100
200 Vorbereitende Maßnahmen
210 Herrichten
220 Öffentliche Erschließung
230 Nichtöffentliche Erschließung
240 Ausgleichsmaßnahmen und -abgaben
250 Übergangsmaßnahmen
290 Sonstiges zur KG 200
300 Bauwerk – Baukonstruktionen
310 Baugrube, Erdbau
311 Herstellung
312 Umschließung
313 Wasserhaltung
314 Vortrieb
319 Sonstiges zur KG 310
320 Gründung, Unterbau
321 Baugrundverbesserung
322 Flachgründungen und Bodenplatten
323 Tiefgründungen
324 Gründungsbeläge
325 Abdichtungen und Bekleidungen
326 Dränagen
329 Sonstiges zur KG 320
330 Außenwände, vertikale Baukonstruktionen außen
331 Tragende Außenwände
332 Nichttragende Außenwände
333 Außenstützen
334 Außenwandöffnungen
335 Außenwandbekleidungen, außen
336 Außenwandbekleidungen, innen
337 Elementierte Außenwandkonstruktionen
338 Lichtschutz zur KG 330
339 Sonstiges zur KG 330
340 Innenwände, vertikale Baukonstruktionen innen
341 Tragende Innenwände
342 Nichttragende Innenwände
343 Innenstützen
344 Innenwandöffnungen
345 Innenwandbekleidungen
346 Elementierte Innenwandkonstruktionen
347 Lichtschutz zur KG 340
349 Sonstiges zur KG 340
350 Decken, horizontale Baukonstruktionen
351 Deckenkonstruktionen
352 Deckenöffnungen
353 Deckenbeläge
354 Deckenbekleidungen
355 Elementierte Deckenkonstruktionen
359 Sonstiges zur KG 350
360 Dächer
361 Dachkonstruktionen
362 Dachöffnungen
363 Dachbeläge
364 Dachbekleidungen
365 Elementierte Dachkonstruktionen
366 Lichtschutz zur KG 360
369 Sonstiges zur KG 360
370 Infrastrukturanlagen
380 Baukonstruktive Einbauten
390 Sonstige Maßnahmen für Baukonstruktionen
391 Baustelleneinrichtung
392 Gerüste
393 Sicherungsmaßnahmen
394 Abbruchmaßnahmen
395 Instandsetzungen
396 Materialentsorgung
397 Zusätzliche Maßnahmen
398 Provisorische Baukonstruktionen
399 Sonstiges zur KG 390
400 Bauwerk – Technische Anlagen
410 Abwasser-, Wasser-, Gasanlagen
411 Abwasseranlagen
412 Wasseranlagen
413 Gasanlagen
419 Sonstiges zur KG 410
420 Wärmeversorgungsanlagen
421 Wärmeerzeugungsanlagen
422 Wärmeverteilnetze
423 Raumheizflächen
424 Verkehrsheizflächen
429 Sonstiges zur KG 420
430 Raumlufttechnische Anlagen
431 Lüftungsanlagen
432 Teilklimaanlagen
433 Klimaanlagen
434 Kälteanlagen
439 Sonstiges zur KG 430
440 Elektrische Anlagen
441 Hoch- und Mittelspannungsanlagen
442 Eigenstromversorgungsanlagen
443 Niederspannungsschaltanlagen
444 Niederspannungsinstallationsanlagen
445 Beleuchtungsanlagen
446 Blitzschutz- und Erdungsanlagen
449 Sonstiges zur KG 440
450 Kommunikations-, sicherheits- und informationstechnische Anlagen
460 Förderanlagen
470 Nutzungsspezifische und verfahrenstechnische Anlagen
480 Gebäude- und Anlagenautomation
490 Sonstige Maßnahmen für technische Anlagen
491 Baustelleneinrichtung
492 Gerüste
493 Sicherungsmaßnahmen
494 Abbruchmaßnahmen
495 Instandsetzungen
496 Materialentsorgung
497 Zusätzliche Maßnahmen
498 Provisorische technische Anlagen
499 Sonstiges zur KG 490
500 Außenanlagen und Freiflächen
510 Erdbau
520 Gründung, Unterbau
530 Oberbau, Deckschichten
540 Baukonstruktionen
550 Technische Anlagen
560 Wasserflächen
570 Pflanz- und Saatflächen
590 Sonstige Maßnahmen für Außenanlagen und Freiflächen
600 Ausstattung und Kunstwerke
610 Allgemeine Ausstattung
620 Besondere Ausstattung
690 Sonstiges zur KG 600
700 Baunebenkosten
800 Finanzierung`;

export const KOSTENGRUPPEN = KG_TEXT.trim().split("\n").map(z => ({ kg: z.slice(0, 3), label: z.slice(4) }));
const KG = new Map(KOSTENGRUPPEN.map(k => [k.kg, k.label]));
export const kgLabel = kg => KG.get(kg) || "";
export const kgGueltig = kg => KG.has(String(kg));
export const kgEbene = kg => (kg.endsWith("00") ? 1 : kg.endsWith("0") ? 2 : 3);
export const kgAufEbene = (kg, e) => (e === 1 ? `${kg[0]}00` : e === 2 ? `${kg.slice(0, 2)}0` : kg);
export const kgText = kg => (kg ? `${kg} ${kgLabel(kg)}` : "ohne Kostengruppe");

// ── Vorschlag aus dem Text ─────────────────────────────────────────────────
// Reihenfolge zählt: spezielle Begriffe vor allgemeinen. Für Dach und Hülle
// genau, für andere Gewerke auf der 2. oder 3. Ebene.
const REGELN = [
  [/baustelleneinricht|baustrom|bauwasser|container|bauzaun/, "391"],
  [/ger[üu]st|fanggerüst|arbeitsbühne|hubsteiger|hubarbeitsb/, "392"],
  [/abbruch|rückbau|ruckbau|demontage|abriss|abtragen/, "394"],
  [/entsorg|abfuhr|deponie|container.*abfall/, "396"],
  [/blitzschutz|erdung|fangleitung|ableitung.*blitz/, "446"],
  [/photovoltaik|\bpv[- ]|solarmodul|wechselrichter/, "442"],
  [/lichtkuppel|lichtband|dachfenster|rwa|rauchabzug|dachausstieg|dachluke/, "362"],
  [/innenliegend.*(gully|ablauf|entwässerung)|notüberlauf|freispiegel|druckströmung|sanitär|grundleitung|kanal/, "411"],
  [/sparren|pfette|dachschalung|trapezblech|trapezprofil|dachtragwerk|holzbalken.*dach|binder|dachdecke/, "361"],
  [/dachuntersicht|untersicht|dachbekleidung.*innen|unterdecke.*dach/, "364"],
  [/absturzsicherung|anschlageinrichtung|anschlagpunkt|seilsicherung|sekuranten|geländer.*dach/, "369"],
  [/dach|abdichtung|bitumen|kunststoffbahn|epdm|fpo|pvc-bahn|dampfsperre|dampfbremse|gefälledämmung|wärmedämmung.*(dach|eps|pir)|attika|dachrinne|fallrohr|regenrinne|gully|dachablauf|kies|gründach|extensiv|dachbegrün|schiefer|ziegel|dachstein|verblechung|kehle|first|traufe|ortgang|wandanschluss|randabschluss|lattung|konterlatt/, "363"],
  [/fenster|außentür|haustür|tor\b|sektionaltor|verglasung.*außen/, "334"],
  [/wdvs|wärmedämmverbund|fassade|außenputz|klinker|vorhangfassade|verblend/, "335"],
  [/mauerwerk|kalksandstein|außenwand/, "331"],
  [/trockenbau|ständerwand|gipskarton.*wand|leichtbauwand/, "342"],
  [/innentür|zarge/, "344"],
  [/fliesen|innenputz|wandfliesen|malerarbeiten|anstrich|tapete/, "345"],
  [/estrich|bodenbelag|parkett|linoleum|teppich|bodenfliesen/, "353"],
  [/abgehängte decke|deckenbekleidung|unterdecke/, "354"],
  [/treppe|decke|stahlbetondecke|filigran/, "351"],
  [/bodenplatte|fundament|streifenfundament|sauberkeitsschicht/, "322"],
  [/perimeterdämmung|bauwerksabdichtung|kellerabdichtung/, "325"],
  [/drainage|dränage/, "326"],
  [/aushub|baugrube|erdarbeiten|verfüllen|bodenaustausch/, "311"],
  [/verbau|spundwand/, "312"],
  [/wasserhaltung/, "313"],
  [/heizung|wärmepumpe|heizkessel|fußbodenheizung|heizkörper/, "420"],
  [/lüftung|klima|rlt|kälte/, "430"],
  [/trinkwasser|wasserleitung|armatur/, "412"],
  [/beleuchtung|leuchte/, "445"],
  [/elektro|kabel|steckdose|unterverteilung|leitung/, "444"],
  [/aufzug|fahrstuhl/, "460"],
  [/brandmelde|einbruchmelde|netzwerk|datentechnik|sprechanlage/, "450"],
  [/pflaster|asphalt|außenanlage|zufahrt|stellplatz/, "530"],
  [/rasen|pflanz|bepflanz|bäume|hecke/, "570"],
];
export function kgVorschlag(text) {
  const t = String(text || "").toLowerCase();
  if (!t.trim()) return null;
  for (const [re, kg] of REGELN) if (re.test(t)) return kg;
  return null;
}

// ── Zuordnung im LV ────────────────────────────────────────────────────────
// Reihenfolge: eigene Zuordnung, Zuordnung eines Titels darüber, Vorschlag
// aus Text der Position und der Titel darüber.
export function kgJeKnoten(knoten, zuordnung = {}) {
  const index = baumIndex(knoten);
  const z = Object.fromEntries(Object.entries(zuordnung || {}).filter(([, v]) => kgGueltig(v)).map(([k, v]) => [ozNorm(k), v]));
  const aus = new Map();
  const lauf = (parent, geerbt, titelText) => {
    for (const k of index.kinderVon(parent)) {
      const eigen = k.oz && z[ozNorm(k.oz)];
      if (k.typ === "titel") {
        lauf(k.id, eigen ? { kg: eigen, quelle: "titel" } : geerbt, `${titelText} ${k.kurztext || ""}`);
        if (eigen) aus.set(k.id, { kg: eigen, quelle: "zuordnung" });
        continue;
      }
      if (k.typ !== "position") continue;
      if (eigen) aus.set(k.id, { kg: eigen, quelle: "zuordnung" });
      else if (geerbt) aus.set(k.id, geerbt);
      else {
        const v = kgVorschlag(`${k.kurztext || ""} ${String(k.langtext || "").slice(0, 300)}`) || kgVorschlag(titelText);
        aus.set(k.id, v ? { kg: v, quelle: "vorschlag" } : { kg: null, quelle: null });
      }
    }
  };
  lauf(null, null, "");
  return aus;
}

// ── Auswertung ─────────────────────────────────────────────────────────────
const zaehlt = k => k?.typ === "position" && k.art !== "bedarf" && k.art !== "alternativ";
const leer = () => ({ auftrag: 0, ntBeauftragt: 0, ntOffen: 0, abgerechnet: 0, kosten: 0 });
const OFFEN = new Set(["entwurf", "angemeldet", "angeboten"]);

// auftrag/arbeit: { stand, knoten, ansaetze }; nachtraege: [{ n, stand?, knoten? }]
export function auswertung({ auftrag, arbeit = null, nachtraege = [], aufmass = [], din = {} }) {
  const je = new Map();
  const add = (kg, feld, wert) => {
    const key = kg || "ohne";
    if (!je.has(key)) je.set(key, leer());
    je.get(key)[feld] += wert;
  };
  const z = din.zuordnung || {};
  let zugeordnet = 0, vorgeschlagen = 0, ohne = 0;
  if (auftrag?.knoten) {
    const faktor = 1 - (Number(auftrag.stand?.nachlass) || 0) / 100;
    const kgs = kgJeKnoten(auftrag.knoten, z);
    const menge = aufmassJePosition(aufmass);
    for (const k of auftrag.knoten) {
      if (!zaehlt(k)) continue;
      const { kg, quelle } = kgs.get(k.id) || {};
      if (quelle === "vorschlag") vorgeschlagen++; else if (kg) zugeordnet++; else ohne++;
      add(kg, "auftrag", gpCent(k) / 100 * faktor);
      const a = menge.get(schluessel(auftrag.stand.id, k.id));
      if (a) add(kg, "abgerechnet", gpCent({ ...k, menge: a.menge }) / 100 * faktor);
    }
  }
  const kostenLv = arbeit?.knoten?.length ? arbeit : auftrag;
  if (kostenLv?.knoten) {
    const r = standBerechnen(kostenLv.knoten, kostenLv.ansaetze || [], kostenLv.stand?.zuschlaege || {});
    const kgs = kgJeKnoten(kostenLv.knoten, z);
    for (const k of kostenLv.knoten) {
      if (!zaehlt(k)) continue;
      const e = r.je.get(k.id);
      if (!e?.kalkuliert) continue;
      add(kgs.get(k.id)?.kg, "kosten", e.summeJeMe * (Number(k.menge) || 0) * (1 - (Number(k.rabatt) || 0) / 100));
    }
  }
  for (const { n, knoten = [] } of nachtraege) {
    const feld = istBeauftragt(n) ? "ntBeauftragt" : OFFEN.has(n.status) ? "ntOffen" : null;
    if (!feld) continue;
    const gpSumme = knoten.filter(zaehlt).reduce((s, k) => s + gpCent(k) / 100, 0);
    const betrag = Number(istBeauftragt(n) ? (n.betrag_beauftragt ?? n.betrag_angeboten) : n.betrag_angeboten) || gpSumme;
    if (!betrag) continue;
    const fest = din.nachtraege?.[n.id];
    if (kgGueltig(fest)) { add(fest, feld, betrag); continue; }
    if (gpSumme > 0) {
      const kgs = kgJeKnoten(knoten, {});
      const titelKg = kgVorschlag(n.titel);
      for (const k of knoten) if (zaehlt(k)) add(kgs.get(k.id)?.kg || titelKg, feld, betrag * (gpCent(k) / 100) / gpSumme);
    } else add(kgVorschlag(`${n.titel} ${n.begruendung || ""}`), feld, betrag);
  }
  for (const w of je.values()) for (const f of Object.keys(w)) w[f] = rundeCent(w[f]);
  return { je, zugeordnet, vorgeschlagen, ohne };
}

// Zeilen für die Tabelle bis zur gewählten Ebene, mit Summen nach oben.
// Budget: eigener Wert der Kostengruppe, sonst Summe der Budgets darunter.
export function tabelle(a, { budget = {}, ebene = 2 } = {}) {
  const werte = new Map();
  const plus = (kg, w) => {
    if (!werte.has(kg)) werte.set(kg, leer());
    const x = werte.get(kg);
    for (const f of Object.keys(w)) x[f] += w[f];
  };
  for (const [kg, w] of a.je) {
    if (kg === "ohne") continue;
    for (let e = 1; e <= kgEbene(kg); e++) plus(kgAufEbene(kg, e), w);
  }
  const b = Object.fromEntries(Object.entries(budget || {}).filter(([k, v]) => kgGueltig(k) && Number(v) > 0).map(([k, v]) => [k, Number(v)]));
  const budgetVon = kg => {
    if (b[kg] != null) return b[kg];
    const e = kgEbene(kg);
    if (e === 3) return null;
    const kinder = new Set(Object.keys(b).filter(k => kgEbene(k) > e && kgAufEbene(k, e) === kg).map(k => kgAufEbene(k, e + 1)));
    const werte = [...kinder].map(budgetVon).filter(v => v != null);
    return werte.length ? werte.reduce((x, y) => x + y, 0) : null;
  };
  const kgs = new Set([...werte.keys(), ...Object.keys(b).flatMap(k => [1, 2, 3].filter(e => e <= kgEbene(k)).map(e => kgAufEbene(k, e)))]);
  const zeilen = [...kgs].filter(kg => kgEbene(kg) <= ebene).sort().map(kg => {
    const w = werte.get(kg) || leer();
    const bud = budgetVon(kg);
    const prognose = w.auftrag + w.ntBeauftragt + w.ntOffen;
    return { kg, label: kgLabel(kg), ebene: kgEbene(kg), budget: bud, ...rundAlle(w), prognose: rundeCent(prognose),
      abweichung: bud != null ? rundeCent(prognose - bud) : null, deckung: w.kosten ? rundeCent(w.auftrag + w.ntBeauftragt - w.kosten) : null };
  });
  const o = a.je.get("ohne");
  const ohne = o && Object.values(o).some(Boolean) ? { kg: null, label: "ohne Kostengruppe", ebene: 1, budget: null, ...rundAlle(o), prognose: rundeCent(o.auftrag + o.ntBeauftragt + o.ntOffen), abweichung: null, deckung: null } : null;
  const ersteEbene = zeilen.filter(z => z.ebene === 1);
  const summe = ["auftrag", "ntBeauftragt", "ntOffen", "abgerechnet", "kosten", "prognose"].reduce((s, f) => ({ ...s, [f]: rundeCent(ersteEbene.reduce((x, z) => x + z[f], 0) + (ohne?.[f] || 0)) }), {});
  const budgetSumme = ersteEbene.some(z => z.budget != null) ? rundeCent(ersteEbene.reduce((x, z) => x + (z.budget || 0), 0)) : null;
  return { zeilen, ohne, summe: { ...summe, budget: budgetSumme, abweichung: budgetSumme != null ? rundeCent(summe.prognose - budgetSumme) : null } };
}
const rundAlle = w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, rundeCent(v)]));

// Kennwerte: €/m² BGF, €/m³ BRI, €/m² NUF für KG 300, 400 und 300+400; Dächer je m² Dachfläche
export function kennwerte(t, bezug = {}) {
  const z = kg => t.zeilen.find(x => x.kg === kg)?.prognose || 0;
  const werte = [["300", z("300")], ["400", z("400")], ["300+400", z("300") + z("400")]];
  const aus = [];
  for (const [name, betrag] of werte) {
    if (!betrag) continue;
    for (const [k, einheit, label] of [["bgf", "m² BGF", "BGF"], ["bri", "m³ BRI", "BRI"], ["nuf", "m² NUF", "NUF"]]) {
      const n = Number(bezug[k]);
      if (n > 0) aus.push({ kg: name, bezug: label, einheit, wert: rundeCent(betrag / n) });
    }
  }
  const dach = Number(bezug.dach);
  if (dach > 0 && z("360")) aus.push({ kg: "360", bezug: "Dachfläche", einheit: "m² Dachfläche", wert: rundeCent(z("360") / dach) });
  return aus;
}

// ── Ausgabe ────────────────────────────────────────────────────────────────
const zahl = x => (x == null ? "" : (Math.round(x * 100) / 100).toFixed(2).replace(".", ","));
const zelle = s => (/[;"\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
export function csv(t) {
  const kopf = ["KG", "Bezeichnung", "Budget", "Auftrag", "Nachträge beauftragt", "Nachträge offen", "Prognose", "Abweichung zum Budget", "Abgerechnet", "Kalkulierte Kosten"];
  const zeile = z => [z.kg || "", z.label, zahl(z.budget), zahl(z.auftrag), zahl(z.ntBeauftragt), zahl(z.ntOffen), zahl(z.prognose), zahl(z.abweichung), zahl(z.abgerechnet), zahl(z.kosten)];
  return "﻿" + [kopf, ...t.zeilen.map(zeile), ...(t.ohne ? [zeile(t.ohne)] : []), ["", "Summe", zahl(t.summe.budget), zahl(t.summe.auftrag), zahl(t.summe.ntBeauftragt), zahl(t.summe.ntOffen), zahl(t.summe.prognose), zahl(t.summe.abweichung), zahl(t.summe.abgerechnet), zahl(t.summe.kosten)]]
    .map(r => r.map(zelle).join(";")).join("\r\n");
}

const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const euro = x => (x == null ? "" : `${(Math.round(x * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
// Bericht für den Bauherrn: ohne kalkulierte Kosten und Deckung
export function berichtHtml(t, { projekt = {}, firma = {}, datum = new Date().toLocaleDateString("sv-SE"), kw = [] } = {}) {
  const z = r => `<tr class="e${r.ebene}"><td>${esc(r.kg || "")}</td><td>${esc(r.label)}</td><td class="r">${euro(r.budget)}</td><td class="r">${euro(r.auftrag)}</td><td class="r">${euro(r.ntBeauftragt)}</td><td class="r">${euro(r.ntOffen)}</td><td class="r"><b>${euro(r.prognose)}</b></td><td class="r${r.abweichung > 0 ? " rot" : ""}">${r.abweichung == null ? "" : euro(r.abweichung)}</td><td class="r">${euro(r.abgerechnet)}</td></tr>`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Kosten nach DIN 276 – ${esc(projekt.name)}</title>
<style>body{font:9.5pt system-ui,sans-serif;color:#16181d;margin:14mm}h1{font-size:14pt;font-weight:600;margin:0}p{margin:2px 0 12px;color:#555}
table{border-collapse:collapse;width:100%}th,td{padding:4px 6px;border-bottom:1px solid #e2e2e2;text-align:left;vertical-align:top}th{font-weight:500;color:#555;font-size:8.5pt}
.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.e1 td{font-weight:600;background:#f5f5f3}.e3 td:nth-child(2){padding-left:18px;color:#444}.rot{color:#b42318}tfoot td{font-weight:600;border-top:2px solid #16181d}</style></head><body>
<h1>Kosten nach DIN 276</h1><p>${esc([projekt.name, projekt.auftraggeber, projekt.ort].filter(Boolean).join(" · "))} · Stand ${esc(datum.split("-").reverse().join("."))}${firma.name ? ` · ${esc(firma.name)}` : ""}</p>
<table><thead><tr><th>KG</th><th>Bezeichnung</th><th class="r">Budget</th><th class="r">Auftrag</th><th class="r">Nachträge beauftragt</th><th class="r">Nachträge offen</th><th class="r">Prognose</th><th class="r">Abweichung</th><th class="r">Abgerechnet</th></tr></thead>
<tbody>${t.zeilen.map(z).join("")}${t.ohne ? z(t.ohne) : ""}</tbody>
<tfoot><tr><td></td><td>Summe netto</td><td class="r">${euro(t.summe.budget)}</td><td class="r">${euro(t.summe.auftrag)}</td><td class="r">${euro(t.summe.ntBeauftragt)}</td><td class="r">${euro(t.summe.ntOffen)}</td><td class="r">${euro(t.summe.prognose)}</td><td class="r">${t.summe.abweichung == null ? "" : euro(t.summe.abweichung)}</td><td class="r">${euro(t.summe.abgerechnet)}</td></tr></tfoot></table>
${kw.length ? `<p style="margin-top:14px">Kennwerte (Prognose): ${kw.map(k => `KG ${esc(k.kg)}: ${euro(k.wert)}/${esc(k.einheit)}`).join(" · ")}</p>` : ""}
<p>Prognose = Auftrag + beauftragte + offene Nachträge. Beträge netto.</p></body></html>`;
}

// ── KI: Titel und Positionen ohne Zuordnung einer Kostengruppe zuweisen ────
export const KG_WERKZEUG = {
  name: "kostengruppen_abgeben",
  description: "Gibt je Ordnungszahl die Kostengruppe nach DIN 276 ab.",
  input_schema: {
    type: "object",
    properties: { zuordnung: { type: "array", items: { type: "object", properties: { oz: { type: "string" }, kg: { type: "string", description: "Dreistellige Kostengruppe, z. B. 363" } }, required: ["oz", "kg"] } } },
    required: ["zuordnung"],
  },
};
export async function zuordnungKi({ knoten, zuordnung = {}, rufeKi, max = 150 }) {
  const kgs = kgJeKnoten(knoten, zuordnung);
  const offen = knoten.filter(k => (k.typ === "titel" || k.typ === "position") && k.oz && !zuordnung[ozNorm(k.oz)] && kgs.get(k.id)?.quelle !== "titel").slice(0, max);
  if (!offen.length) return {};
  const liste = offen.map(k => `${k.oz} | ${k.typ === "titel" ? "TITEL " : ""}${k.kurztext || ""}${k.typ === "position" ? ` | ${String(k.langtext || "").slice(0, 160).replace(/\s+/g, " ")}` : ""}`).join("\n");
  const katalog = KOSTENGRUPPEN.filter(k => k.kg[0] >= "2" && k.kg[0] <= "6").map(k => `${k.kg} ${k.label}`).join("\n");
  const system = `Du ordnest Leistungsverzeichnis-Einträge eines deutschen Bauunternehmens den Kostengruppen der DIN 276 zu.
Nutze nur diese Kostengruppen:
${katalog}
Wähle die 3. Ebene, wo sie existiert und eindeutig ist, sonst die 2. Ein Titel bekommt die Kostengruppe, die für alle seine Positionen passt; wenn das nicht geht, lass den Titel weg. Lass Einträge weg, bei denen du unsicher bist. Rufe genau einmal ${KG_WERKZEUG.name} auf.`;
  const r = await rufeKi(system, [{ role: "user", content: liste }], [KG_WERKZEUG], { type: "tool", name: KG_WERKZEUG.name });
  const input = (r?.content || []).find(b => b.type === "tool_use" && b.name === KG_WERKZEUG.name)?.input;
  const erlaubt = new Set(offen.map(k => ozNorm(k.oz)));
  return Object.fromEntries((input?.zuordnung || []).map(x => [ozNorm(x.oz), String(x.kg).trim()]).filter(([oz, kg]) => erlaubt.has(oz) && kgGueltig(kg)));
}
