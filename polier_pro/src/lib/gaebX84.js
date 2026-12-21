// GAEB-DA-XML-Export Angebotsabgabe (X84, DP=84, GAEB DA XML 3.3) — die
// XML-Variante des bepreisten D84-Exports (gaeb90PreiseSchreiben() in
// gaeb90.js). Öffentliche Auftraggeber und die meisten AVA-Programme
// erwarten heute X84 statt D84.
//
// Struktur wie die importierte X83 (siehe gaebXml.js): BoQBody mit
// verschachtelten <BoQCtgy RNoPart> je OZ-Ebene, darunter <Itemlist><Item>.
// Die Ordnungszahl wird aus pos.oz zerlegt ("01.01.0010" → Gewerk 01,
// Titel 01, Position 0010), damit ein aus einer X83 erzeugtes Angebot mit
// denselben OZ zurückgeht, die die ausschreibende Stelle vergeben hat.
//
// Positionen ohne OZ:
// - Hat KEINE Position eine OZ (eigenes Angebot, nicht aus Ausschreibung),
//   wird automatisch nummeriert: ein Titel "01", Positionen 0010, 0020, …
// - Fehlt sie nur einzelnen Positionen, werden diese mit Warnung
//   übersprungen (Vorbemerkungen ohne Menge und Preis still, sie gehören
//   nicht in die Angebotsabgabe) — eine erfundene OZ würde in der fremden LV-Struktur nicht
//   existieren.
//
// Der Einheitspreis enthält einen Positionsrabatt bereits (UP = EP × (1 −
// Rabatt)), weil X84 je Position nur einen Preis kennt. Gruppen-
// Kopfzeilen ("── … ──") liefern die Titelbezeichnungen (LblTx).

import { positionsart, inSumme } from "./lv.js";
import { adresseXml } from "./kalk/gaeb33.js";

function xmlEscape(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function zahl(n, stellen) {
  return (Math.round((Number(n) || 0) * 10 ** stellen) / 10 ** stellen).toFixed(stellen);
}

function istKopfzeile(p) { return !p?.bez || p.bez.startsWith("──"); }

function kopfLabels(bez) {
  return bez.replace(/^──\s*/, "").replace(/\s*──$/, "").split(" / ").map(s => s.trim());
}

function textXml(text) {
  return `<p><span>${xmlEscape(text)}</span></p>`;
}

// Baum aus Positionen: { kinder: Map<rnopart, knoten>, label, items: [] }
export function baumBauen(positionen, warnungen) {
  const mitOz = positionen.filter(p => !istKopfzeile(p) && p.oz);
  const autoNummer = mitOz.length === 0;
  const wurzel = { kinder: new Map(), items: [] };
  let labels = [];
  let lfd = 0;

  for (const p of positionen) {
    if (p?.bez?.startsWith("──")) { labels = kopfLabels(p.bez); continue; }
    if (istKopfzeile(p)) continue;
    let teile;
    if (autoNummer) {
      lfd += 10;
      teile = ["01", String(lfd).padStart(4, "0")];
    } else if (!p.oz && !(Number(p.menge) > 0) && !(Number(p.ep) > 0)) {
      continue; // Vorbemerkung/Hinweistext aus dem X83-Import, keine Preisposition
    } else if (!p.oz) {
      warnungen.push(`Position "${p.bez}" ohne Ordnungszahl — übersprungen.`);
      continue;
    } else {
      teile = String(p.oz).split(".").filter(Boolean);
      if (teile.length < 2) { warnungen.push(`Position "${p.bez}": Ordnungszahl ${p.oz} ohne Titelebene — übersprungen.`); continue; }
    }
    let knoten = wurzel;
    teile.slice(0, -1).forEach((teil, ebene) => {
      if (!knoten.kinder.has(teil)) {
        knoten.kinder.set(teil, { kinder: new Map(), items: [], label: autoNummer ? "Angebot" : (labels[ebene] || `Titel ${teil}`) });
      }
      knoten = knoten.kinder.get(teil);
    });
    knoten.items.push({ rnopart: teile.at(-1), p });
  }
  ebenenTrennen(wurzel, warnungen);
  return { wurzel, autoNummer };
}

// GAEB erlaubt je Ebene entweder Titel oder Positionen. Positionen neben Titeln
// kommen in einen eigenen Titel „Sonstige Positionen“ (höchste freie Nummer).
function ebenenTrennen(knoten, warnungen) {
  for (const kind of knoten.kinder.values()) ebenenTrennen(kind, warnungen);
  if (!knoten.kinder.size || !knoten.items.length) return;
  const laenge = Math.max(...[...knoten.kinder.keys()].map(t => t.length));
  let nr = 10 ** laenge - 1;
  while (nr > 0 && knoten.kinder.has(String(nr).padStart(laenge, "0"))) nr--;
  const teil = String(nr).padStart(laenge, "0");
  knoten.kinder.set(teil, { kinder: new Map(), items: knoten.items, label: "Sonstige Positionen" });
  warnungen?.push(`${knoten.items.length} Positionen ohne Titel stehen neben Titeln; sie gehen als Titel ${teil} „Sonstige Positionen“ in die Datei.`);
  knoten.items = [];
}

export function ebenenLaengen(knoten, tiefe = 0, laengen = []) {
  for (const [teil, kind] of knoten.kinder) {
    laengen[tiefe] = Math.max(laengen[tiefe] || 0, teil.length);
    ebenenLaengen(kind, tiefe + 1, laengen);
  }
  for (const { rnopart } of knoten.items) laengen.item = Math.max(laengen.item || 0, rnopart.length);
  return laengen;
}

// Bedarfs- und Alternativpositionen ohne Gesamtbetrag als Provis
// "WithoutTotal" (Alternativen ohne Gruppenbezug, da Polaris keine
// Grundposition-Zuordnung führt), Bedarf mit GB als "WithTotal".
const PROVIS = { bedarf: "WithoutTotal", alternativ: "WithoutTotal", bedarf_mit: "WithTotal" };

// Einheitspreis nach Positionsrabatt auf Cent, Gesamtbetrag = Menge × UP
// auf Cent — dieselbe Regel wie lib/kalk/lvBaum.js und die Datenbank.
const rund2 = x => { const v = Number(((Number(x) || 0) * 100).toPrecision(12)); return Math.sign(v) * Math.round(Math.abs(v)) / 100; };
export const einheitspreisNetto = p => rund2((Number(p.ep) || 0) * (1 - (Number(p.rabatt) || 0) / 100));
export const gesamtbetrag = p => rund2(einheitspreisNetto(p) * (Number(p.menge) || 0));

function itemXml({ rnopart, p }, id, phase = 84) {
  const up = einheitspreisNetto(p);
  const it = gesamtbetrag(p);
  const langtext = p.langtext ? textXml(p.langtext) : "";
  const provis = PROVIS[positionsart(p)];
  const bez = String(p.bez).replace(/^\[[^\]]+\]\s*/, "");
  // X84 kennt nach dem Schema weder Einheit noch Provis (die stehen in der X83)
  return `<Item ID="I${id}" RNoPart="${xmlEscape(rnopart)}">`
    + (provis && phase !== 84 ? `<Provis>${provis}</Provis>` : "")
    + `<Qty>${zahl(p.menge, 3)}</Qty>${phase === 84 ? "" : `<QU>${xmlEscape(String(p.einheit || "").slice(0, 4))}</QU>`}`
    + (phase >= 84 ? `<UP>${zahl(up, 2)}</UP><IT>${zahl(it, 2)}</IT>` : "")
    // X84 trägt keine Texte (die stehen in der zugehörigen X83)
    + (phase === 84 ? "</Item>" : `<Description>${p.stlk ? `<StLNo Type="StLK">${xmlEscape(p.stlk)}</StLNo>` : ""}`
    + `<CompleteText><DetailTxt><Text>${textXml(bez)}${langtext}</Text></DetailTxt>`
    + `<OutlineText><OutlTxt><TextOutlTxt>${textXml(bez.slice(0, 70))}</TextOutlTxt></OutlTxt></OutlineText>`
    + `</CompleteText></Description></Item>`);
}

function bodyXml(knoten, zaehler, phase = 84) {
  let summe = 0;
  let xml = "<BoQBody>";
  for (const [teil, kind] of knoten.kinder) {
    const inner = bodyXml(kind, zaehler, phase);
    summe += inner.summe;
    xml += `<BoQCtgy ID="C${zaehler.n++}" RNoPart="${xmlEscape(teil)}">${phase === 84 ? "" : `<LblTx>${textXml(kind.label || teil)}</LblTx>`}`
      + inner.xml + (phase >= 84 ? `<Totals><Total>${zahl(inner.summe, 2)}</Total></Totals>` : "") + `</BoQCtgy>`;
  }
  if (knoten.items.length) {
    xml += "<Itemlist>";
    for (const item of knoten.items) {
      if (inSumme(item.p)) summe = rund2(summe + gesamtbetrag(item.p));
      zaehler.items++;
      xml += itemXml(item, zaehler.n++, phase);
    }
    xml += "</Itemlist>";
  }
  return { xml: xml + "</BoQBody>", summe };
}

// phase 84 = Angebotsabgabe mit Preisen (Standard), 83 = Angebotsaufforderung ohne Preise,
// 86 = Auftragserteilung (mit Preisen, z.B. NU-Auftrag)
export function gaebX84Schreiben(positionen, { projektTitel = "Angebot", datum = new Date().toLocaleDateString("sv-SE"), bieter = null, auftraggeber = null, phase = 84 } = {}) {
  const warnungen = [];
  const { wurzel } = baumBauen(positionen || [], warnungen);
  const laengen = ebenenLaengen(wurzel);
  const bkdn = [];
  for (let i = 0; i < laengen.length; i++) {
    bkdn.push(`<BoQBkdn><Type>BoQLevel</Type><Length>${laengen[i] || 2}</Length><Num>Yes</Num></BoQBkdn>`);
  }
  bkdn.push(`<BoQBkdn><Type>Item</Type><Length>${laengen.item || 4}</Length><Num>Yes</Num></BoQBkdn>`);
  const zaehler = { n: 1, items: 0 };
  const { xml: body, summe } = bodyXml(wurzel, zaehler, phase);
  const anzahl = zaehler.items;

  // Parteien nach Schema: X83 Auftraggeber (OWN), X84 Bieter (CTR), X86 beide
  const vollstaendig = a => a?.name && a?.strasse && a?.plz && a?.ort;
  if (phase !== 84 && auftraggeber && !vollstaendig(auftraggeber)) warnungen.push("Anschrift des Auftraggebers unvollständig: in der Datei steht „k.A.“.");
  if (phase !== 83 && bieter && !vollstaendig(bieter)) warnungen.push("Anschrift des Bieters unvollständig: in der Datei steht „k.A.“.");
  const own = phase === 84 ? "" : `<OWN>${adresseXml(auftraggeber || {})}</OWN>`;
  const ctr = phase === 83 ? "" : `<CTR>${adresseXml(bieter || {}, "k.A.")}</CTR>`;
  const awardInfo = phase === 83 ? `<AwardInfo><Cur>EUR</Cur><CurLbl>Euro</CurLbl><OpenDate>${datum}</OpenDate></AwardInfo>` : `<AwardInfo><Cur>EUR</Cur><CurLbl>Euro</CurLbl></AwardInfo>`;
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/3.3">
<GAEBInfo><Version>3.3</Version><VersDate>2021-05</VersDate><Date>${datum}</Date><ProgSystem>Polaris</ProgSystem><ProgName>Polaris</ProgName></GAEBInfo>
<PrjInfo><NamePrj>${xmlEscape(String(projektTitel).slice(0, 60))}</NamePrj><LblPrj>${xmlEscape(String(projektTitel).slice(0, 100))}</LblPrj>${phase === 84 ? "" : "<Cur>EUR</Cur><CurLbl>Euro</CurLbl>"}</PrjInfo>
<Award><DP>${phase}</DP>${awardInfo}${own}${ctr}
<BoQ ID="BoQ1"><BoQInfo><Name>${xmlEscape(String(projektTitel).slice(0, 20))}</Name>${phase === 84 ? "" : `<LblBoQ>${xmlEscape(String(projektTitel).slice(0, 60))}</LblBoQ><Date>${datum}</Date><OutlCompl>AllTxt</OutlCompl>`}${bkdn.join("")}${phase >= 84 ? `<Totals><Total>${zahl(summe, 2)}</Total></Totals>` : ""}</BoQInfo>
${body}
</BoQ></Award>
</GAEB>
`;
  return { text, warnungen, anzahl, summe: Math.round(summe * 100) / 100 };
}
