import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { xmlLesen, gaebLesen, gaebInKnoten, zuschlaegeNachziehen, zuschlagBasen, x84Schreiben, preiseUebernehmen, textAus } from "./gaeb33.js";
import { summen, aenderungenAnwenden, gpCent } from "./lvBaum.js";

const S = t => `<p><span>${t}</span></p>`;
const D = (kurz, lang = kurz, extra = "") => `<Description><CompleteText><DetailTxt><Text>${S(lang)}${extra}</Text></DetailTxt><OutlineText><OutlTxt><TextOutlTxt>${S(kurz)}</TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description>`;
const X83 = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><GAEBInfo><Version>3.3</Version></GAEBInfo><PrjInfo><NamePrj>Muster</NamePrj><LblPrj>Musterprojekt</LblPrj></PrjInfo>
<Award><DP>83</DP><OWN><Address><Name1>Stadt</Name1></Address><DPNo>A-1</DPNo><AwardNo>V-7</AwardNo></OWN>
<BoQ ID="BQ1"><BoQInfo><Name>LV</Name><BoQBkdn><Type>BoQLevel</Type><Length>2</Length><Num>Yes</Num></BoQBkdn><BoQBkdn><Type>Item</Type><Length>4</Length><Num>Yes</Num></BoQBkdn><BoQBkdn><Type>Index</Type><Length>1</Length><Num>No</Num><Alignment>left</Alignment></BoQBkdn></BoQInfo>
<BoQBody><BoQCtgy ID="C1" RNoPart="01"><LblTx>${S("Rohbau &amp; Co")}</LblTx><BoQBody><Itemlist>
<Remark ID="R1"><Description><CompleteText><DetailTxt><Text>${S("Vorbemerkung")}</Text></DetailTxt></CompleteText></Description></Remark>
<Item ID="I1" RNoPart="0010"><Qty>12.000</Qty><QU>m3</QU>${D("Beton", "Beton C25/30", '<p><span>Höhe </span><TextComplement MarkLbl="60" Kind="Bidder"><ComplCaption>Fabrikat</ComplCaption><ComplBody><span>.....</span></ComplBody></TextComplement></p>')}</Item>
<Item ID="I2" RNoPart="0010" RNoIndex="A"><Provis>WithTotal</Provis><Qty>2.000</Qty><QU>St</QU>${D("Bedarf")}</Item>
<Item ID="I3" RNoPart="0020"><ALNGroupNo>1</ALNGroupNo><ALNSerNo>0</ALNSerNo><Qty>10.000</Qty><QU>m2</QU>${D("Grund")}</Item>
<Item ID="I4" RNoPart="0030"><ALNGroupNo>1</ALNGroupNo><ALNSerNo>1</ALNSerNo><Qty>10.000</Qty><QU>m2</QU>${D("Wahl")}</Item>
<Item ID="I5" RNoPart="0040"><MarkupIt>Yes</MarkupIt><QtyTBD>Yes</QtyTBD><PredQty>5.000</PredQty><QU>m</QU>${D("Freie Menge")}</Item>
<MarkupItem ID="M1" RNoPart="0050"><MarkupType>AllInCat</MarkupType>${D("Zuschlag Kleinteile")}</MarkupItem>
<MarkupItem ID="M2" RNoPart="0060"><MarkupType>IdentAsMark</MarkupType>${D("Zuschlag gekennzeichnet")}</MarkupItem>
<Item ID="I6" RNoPart="0070"><Qty>1.000</Qty><QU>psch</QU><LumpSumItem>Yes</LumpSumItem>${D("Pauschale")}<SubDescr><SubDNo>01</SubDNo><Description><CompleteText><DetailTxt><Text>${S("Teil A")}</Text></DetailTxt></CompleteText></Description><QtySpec>Yes</QtySpec><Qty>2.000</Qty><QU>St</QU></SubDescr></Item>
<MarkupItem ID="M3" RNoPart="0080"><MarkupType>ListInSubQty</MarkupType><MarkupSubQty><RefItem IDRef="I1"/></MarkupSubQty>${D("Zuschlag Beton")}</MarkupItem>
</Itemlist></BoQBody></BoQCtgy>
<BoQCtgy ID="C2" RNoPart="02"><LblTx>${S("Wahltitel")}</LblTx><ALNBGroupNo>9</ALNBGroupNo><ALNBSerNo>1</ALNBSerNo><BoQBody><Itemlist><Item ID="I7" RNoPart="0010"><Qty>1.000</Qty><QU>St</QU>${D("Im Wahltitel")}</Item></Itemlist></BoQBody></BoQCtgy>
<BoQCtgy ID="C3" RNoPart="03"><LblTx>${S("Nebenleistungen")}</LblTx><BoQBody><Itemlist><Item ID="I8" RNoPart="0010"><Qty>12.000</Qty><QU>St</QU>${D("Drei Stellen")}</Item><Item ID="I9" RNoPart="0020"><Qty>40.000</Qty><QU>m3</QU>${D("Mit Nachlass")}</Item></Itemlist></BoQBody></BoQCtgy>
</BoQBody></BoQ></Award></GAEB>`;

test("XML-Leser: Namensräume, Entitäten, Text mit Absätzen und Bieterlücken", () => {
  const x = xmlLesen(`<?xml version="1.0"?><!-- k --><a:GAEB xmlns:a="x"><b ID="1">x &amp; y &#228;</b><![CDATA[<roh>]]></a:GAEB>`);
  assert.equal(x.tag, "GAEB");
  assert.equal(x.kinder[0].attrs.ID, "1");
  assert.equal(x.kinder[0].kinder[0], "x & y ä");
  assert.equal(textAus(xmlLesen(`<t><p><span>Eins</span></p><p><span>Zwei </span><TextComplement Kind="Bidder"><ComplBody><span>...</span></ComplBody></TextComplement></p></t>`)), "Eins\nZwei …");
});

test("X83 lesen: alle Positionsarten mit Kennungen ins LV", () => {
  const g = gaebLesen(X83);
  assert.deepEqual([g.kopf.dp, g.kopf.dpNo, g.kopf.awardNo, g.kopf.boqId, g.kopf.bkdn.length], [83, "A-1", "V-7", "BQ1", 3]);
  const { knoten } = gaebInKnoten(g);
  const p = oz => knoten.find(k => k.oz === oz);
  assert.equal(knoten.find(k => k.typ === "titel").kurztext, "Rohbau & Co");
  assert.equal(knoten.filter(k => k.typ === "hinweis").length, 1);
  assert.equal(p("01.0010").kurztext, "Beton");
  assert.deepEqual(p("01.0010").extra.gaeb.bieter, [{ markLbl: "60", caption: "Fabrikat", tail: "", antwort: "" }]);
  assert.deepEqual([p("01.0010.A").art, p("01.0020").art, p("01.0030").art, p("01.0070").art], ["bedarf_mit", "normal", "alternativ", "pauschal"]);
  assert.equal(p("01.0040").menge, 5);                // vorgegebene Menge (PredQty)
  assert.equal(p("01.0050").einheit, "%");
  assert.deepEqual(p("01.0080").extra.gaeb.markup.refs, [{ idRef: "I1", subQty: null }]);
  assert.match(p("01.0070").langtext, /Unterbeschreibung 01 \(2 St\): Teil A/);
  assert.deepEqual(knoten.find(k => k.oz === "02").extra.gaeb.alnb, { gruppe: "9", ser: "1" });
});

function bepreisen() {
  const g = gaebLesen(X83);
  let { knoten, kopf } = gaebInKnoten(g);
  const preis = { "01.0010": 100, "01.0010.A": 50, "01.0020": 10, "01.0030": 12, "01.0040": 20, "01.0070": 300, "02.0010": 999, "03.0010": 17.126, "03.0020": 20 };
  knoten = knoten.map(k => {
    if (k.typ === "titel" && k.oz === "03") return { ...k, extra: { ...k.extra, gaeb: { ...k.extra.gaeb, nachlass: { pcnt: 10 } } } };
    if (k.typ !== "position") return k;
    const g2 = { ...k.extra.gaeb };
    if (g2.markup) g2.markup = { ...g2.markup, prozent: 10 };
    if (g2.bieter) g2.bieter = g2.bieter.map(b => ({ ...b, antwort: "Muster AG" }));
    return { ...k, ep: preis[k.oz] ?? 0, rabatt: k.oz === "03.0020" ? 10 : 0, extra: { ...k.extra, gaeb: g2 } };
  });
  return { knoten: aenderungenAnwenden(knoten, zuschlaegeNachziehen(knoten)), kopf };
}

test("Zuschläge: Block vorstehender Positionen, gekennzeichnete, genannte", () => {
  const { knoten } = bepreisen();
  const b = zuschlagBasen(knoten);
  const id = oz => knoten.find(k => k.oz === oz).id;
  // vor M1: 1200 + 100 (Bedarf mit GB) + 100 (Grund) + 100 (freie Menge), Wahl zählt nicht
  assert.equal(b.get(id("01.0050")), 150000);
  assert.equal(b.get(id("01.0060")), 10000);     // nur MarkupIt
  assert.equal(b.get(id("01.0080")), 120000);    // RefItem I1
  assert.equal(knoten.find(k => k.oz === "01.0050").ep, 150);
});

test("Summen: Wahltitel außen vor, Titelnachlass, drei Nachkommastellen, Positionsrabatt", () => {
  const { knoten } = bepreisen();
  const s = summen(knoten);
  const t = oz => knoten.find(k => k.oz === oz && k.typ === "titel").id;
  // 01: 1200 + 100 + 100 + 100 + 150 + 10 + 300 + 120 = 2080
  assert.equal(s.jeKnoten.get(t("01")), 208000);
  // 03: 12 × 17,126 = 205,51; 40 × 20 × 0,9 = 720; Summe 925,51, 10 % Nachlass → 832,96
  assert.equal(s.vorNachlass.get(t("03")), 92551);
  assert.equal(s.jeKnoten.get(t("03")), 83296);
  assert.equal(s.gesamtCent, 208000 + 83296);
});

test("X84 schreiben: IDs, Index, UP mit drei Stellen, Zuschläge, Bieterangaben, Summen; Rücklauf", () => {
  const { knoten, kopf } = bepreisen();
  const r = x84Schreiben(knoten, kopf, { bieter: { name: "Bieter GmbH", ort: "Duisburg" }, mwst: 19, datum: "2027-01-04", zeit: "10:00:00" });
  const x = r.text;
  assert.match(x, /DA84\/3\.3/);
  assert.match(x, /<CTR><Address><Name1>Bieter GmbH<\/Name1><Street>k\.A\.<\/Street><PCode>k\.A\.<\/PCode><City>Duisburg<\/City><\/Address><DPNo>A-1<\/DPNo><AwardNo>V-7<\/AwardNo><\/CTR>/);
  assert.match(x, /<BoQ ID="BQ1">/);
  assert.match(x, /<Item ID="I2" RNoPart="0010" RNoIndex="A"><UP>50\.000<\/UP><IT>100\.00<\/IT><\/Item>/);
  assert.match(x, /<Item ID="I4" RNoPart="0030"><UP>12\.000<\/UP><IT>0\.00<\/IT><\/Item>/);           // Wahlposition
  assert.match(x, /<MarkupItem ID="M1" RNoPart="0050"><ITMarkup>1500\.00<\/ITMarkup><Markup>10\.00<\/Markup><IT>150\.00<\/IT><\/MarkupItem>/);
  assert.match(x, /<TextComplement MarkLbl="60" Kind="Bidder"><ComplBody><span>Muster AG<\/span>/);
  assert.match(x, /<SubDescr><SubDNo>01<\/SubDNo><\/SubDescr>/);
  assert.match(x, /<UP>17\.126<\/UP><IT>205\.51<\/IT>/);
  assert.match(x, /<UP>20\.000<\/UP><DiscountPcnt>10\.00<\/DiscountPcnt><IT>720\.00<\/IT>/);
  assert.match(x, /<Total>925\.51<\/Total><DiscountPcnt>10\.00<\/DiscountPcnt><TotAfterDisc>832\.96<\/TotAfterDisc>/);
  assert.equal(r.summe, 2912.96);
  assert.match(x, /<Total>2912\.96<\/Total><VAT>19\.00<\/VAT><VATAmount>553\.46<\/VATAmount><TotalGross>3466\.42<\/TotalGross>/);
  assert.deepEqual(r.warnungen, ["Anschrift des Bieters unvollständig (Firmendaten): in der Datei steht „k.A.“."]);
  // Rücklauf: X84 in ein frisches LV aus der X83 einlesen ergibt dieselbe Summe
  let frisch = gaebInKnoten(gaebLesen(X83)).knoten;
  const u = preiseUebernehmen(frisch, gaebLesen(x));
  assert.equal(u.gefunden, 12);
  frisch = aenderungenAnwenden(frisch, u);
  frisch = aenderungenAnwenden(frisch, zuschlaegeNachziehen(frisch));
  assert.equal(summen(frisch).gesamtCent, 291296);
  assert.equal(frisch.find(k => k.oz === "01.0010").extra.gaeb.bieter[0].antwort, "Muster AG");
});

test("Leere Bieterangaben und fehlende Zuschlagssätze werden gemeldet und als leer gekennzeichnet", () => {
  const { knoten, kopf } = gaebInKnoten(gaebLesen(X83));
  const r = x84Schreiben(knoten, kopf);
  assert.match(r.text, /<TextComplement MarkLbl="60" Kind="Bidder" Empty="Yes">/);
  assert.ok(r.warnungen.some(w => /Bieterangabe 60/.test(w)));
  assert.ok(r.warnungen.some(w => /Zuschlagsposition 01\.0050: Prozentsatz fehlt/.test(w)));
  assert.ok(r.warnungen.some(w => /01\.0010: kein Einheitspreis/.test(w)));
});

// Prüfdateien des BVBS (nicht im Repository): GAEB_PRUEF=/pfad npm test
const PRUEF = process.env.GAEB_PRUEF;
const datei = teil => { const d = fs.readdirSync(PRUEF).find(x => x.includes(teil)); return fs.readFileSync(`${PRUEF}/${d}/${fs.readdirSync(`${PRUEF}/${d}`)[0]}`, "utf8"); };
const nachOz = (baum, m = new Map(), p = []) => { for (const e of baum) { if (e.art === "ctgy") nachOz(e.kinder, m, [...p, e.rno]); else if (e.art !== "remark") m.set([...p, e.rno, ...(e.index ? [e.index] : [])].join("."), e); } return m; };

test("BVBS Bauausführung: X83 einlesen, X84 abgeben, gleich wie die Referenz", { skip: !PRUEF }, () => {
  const ref = gaebLesen(datei("Bauausfuehrung-V-11-06-2021.x84"));
  const refPos = nachOz(ref.baum);
  let { knoten, kopf } = gaebInKnoten(gaebLesen(datei("Bauausfuehrung-V-04-04-2024")));
  knoten = knoten.map(k => {
    const r = k.typ === "position" && refPos.get(k.oz);
    if (!r) return k;
    const g = { ...k.extra.gaeb };
    if (g.markup) g.markup = { ...g.markup, prozent: r.markup };
    if (g.bieter) g.bieter = g.bieter.map(b => ({ ...b, antwort: "55" }));
    return { ...k, ep: r.up ?? 0, extra: { ...k.extra, gaeb: g } };
  });
  knoten = aenderungenAnwenden(knoten, zuschlaegeNachziehen(knoten));
  const out = gaebLesen(x84Schreiben(knoten, kopf, { mwst: 19 }).text);
  assert.equal(out.kopf.total, 2000000);
  const wir = nachOz(out.baum);
  for (const [oz, r] of refPos) {
    assert.equal(wir.get(oz).up, r.up, `UP ${oz}`);
    assert.equal(wir.get(oz).it, r.it, `IT ${oz}`);
  }
});

test("BVBS AVA: X81 + Angebot X84 und Auftrag X86 ergeben die Summen der Dateien", { skip: !PRUEF }, () => {
  const x84 = gaebLesen(datei("AVA-V-11-06-2021.X84"));
  let lv = gaebInKnoten(gaebLesen(datei("AVA-V-11-06-2021.X81"))).knoten;
  const u = preiseUebernehmen(lv, x84);
  assert.equal(u.gefunden, 74);
  lv = aenderungenAnwenden(lv, u);
  lv = aenderungenAnwenden(lv, zuschlaegeNachziehen(lv));
  assert.equal(summen(lv).gesamt, x84.kopf.total);
  const x86 = gaebLesen(datei("AVA-V-11-06-2021.X86"));
  let auf = gaebInKnoten(x86).knoten;
  auf = aenderungenAnwenden(auf, preiseUebernehmen(auf, x86));
  auf = aenderungenAnwenden(auf, zuschlaegeNachziehen(auf));
  assert.equal(summen(auf).gesamt, x86.kopf.total);
  for (const t of ["Texterstellung-V-11-06-2021.x81", "Texterstellung-V-11-06-2021.x82", "Mengenermittlung-V-11-06-2021.x86"]) {
    const k = gaebInKnoten(gaebLesen(datei(t))).knoten.filter(x => x.typ === "position");
    assert.ok(k.length > 10 && k.every(x => x.kurztext), t);
  }
  void gpCent;
});
