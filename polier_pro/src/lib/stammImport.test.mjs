import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { csvLesen, xlsxLesen, spaltenErkennen, tabelleZuEintraegen, gaebZuEintraegen, inStammpositionen, zahlLesen } from "./stammImport.js";
import { parseGaebXml } from "./gaebXml.js";
import { stammpositionEp, stammpositionZeitansatz } from "./stammpositionen.js";

test("Zahlen in deutscher und englischer Schreibweise", () => {
  assert.equal(zahlLesen("1.234,50 €"), 1234.5);
  assert.equal(zahlLesen("1,234.5"), 1234.5);
  assert.equal(zahlLesen("12,5"), 12.5);
  assert.equal(zahlLesen(""), null);
  assert.equal(zahlLesen("abc"), null);
});

const CSV = `Export aus Kalkulationsprogramm;;;;;\nNr.;Bezeichnung;ME;Zeitansatz;Material;EP\n;Abdichtung;;;;\n01.001;"Bitumenbahn; 2-lagig";m²;0,25;"12,40";38,90\n01.002;Dachrinne Titanzink;m;0,4;18;\n;Klempner;;;;\n02.001;Fallrohr DN 100;m;;;41,20\n02.001;Fallrohr DN 100;m;;;41,20\n`;
test("CSV: Kopfzeile, Spalten, Gruppen, Anführungszeichen", () => {
  const z = csvLesen(CSV);
  const s = spaltenErkennen(z);
  assert.equal(s.kopf, 1);
  assert.deepEqual(s.zuordnung, { nummer: 0, kurztext: 1, einheit: 2, stunden: 3, stoffe: 4, ep: 5 });
  const e = tabelleZuEintraegen(z, s.zuordnung, s.kopf);
  assert.equal(e.length, 4);
  assert.equal(e[0].kurztext, "Bitumenbahn; 2-lagig");
  assert.equal(e[0].gewerk, "Abdichtung");
  assert.equal(e[2].gewerk, "Klempner");
  assert.equal(e[0].stunden, 0.25);
  assert.deepEqual(e[0].anteile, { stoffe: 12.4 });
});

test("Excel (.xlsx) mit gemeinsamen Texten und Zahlen", () => {
  const ss = `<sst><si><t>Pos</t></si><si><t>Kurztext</t></si><si><t>Einheit</t></si><si><t>Lohn</t></si><si><t>Stoffe</t></si><si><t>Kiesschüttung &amp; Vlies</t></si><si><t>m²</t></si></sst>`;
  const blatt = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>3.10</t></is></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="E2"><v>4.5</v></c></row></sheetData></worksheet>`;
  const zip = zipSync({ "xl/sharedStrings.xml": strToU8(ss), "xl/worksheets/sheet1.xml": strToU8(blatt) });
  const z = xlsxLesen(zip);
  assert.deepEqual(z[1], ["3.10", "Kiesschüttung & Vlies", "m²", "", "4.5"]);
  const s = spaltenErkennen(z);
  const e = tabelleZuEintraegen(z, s.zuordnung, s.kopf);
  assert.deepEqual(e[0].anteile, { stoffe: 4.5 });
});

test("Excel: Umlaute als Zeichenreferenz (z. B. aus openpyxl)", () => {
  const ss = `<sst><si><t>Ger&#228;te</t></si><si><t>R&#xFC;ckbau &amp; Entsorgung</t></si></sst>`;
  const blatt = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row></sheetData></worksheet>`;
  const z = xlsxLesen(zipSync({ "xl/sharedStrings.xml": strToU8(ss), "xl/worksheets/sheet1.xml": strToU8(blatt) }));
  assert.deepEqual(z[0], ["Geräte", "Rückbau & Entsorgung"]);
});

const GAEB = `<GAEB><Award><BoQ><BoQInfo><UPCompLbl1>Lohn</UPCompLbl1><UPCompLbl2>Stoffe</UPCompLbl2><UPCompLbl3>Nachunternehmer</UPCompLbl3></BoQInfo><BoQBody>
<BoQCtgy RNoPart="01"><LblTx><p><span>Dachabdichtung</span></p></LblTx><BoQBody><Itemlist>
<Item RNoPart="0010"><Qty>1</Qty><QU>m2</QU><UP>40.00</UP><UPComp1>26.00</UPComp1><UPComp2>12.50</UPComp2><UPComp3>1.50</UPComp3>
<Description><CompleteText><DetailTxt><Text><p><span>Bitumenbahn 2-lagig</span></p><p><span>Unterlage: Wärmedämmung</span></p></Text></DetailTxt><OutlineText><OutlTxt><TextOutlTxt><p><span>Bitumenbahn 2-lagig</span></p></TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description></Item>
</Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`;
test("GAEB: Preisanteile nach Bezeichnung, Kurztext, Gewerk aus dem Titel", () => {
  const e = gaebZuEintraegen(parseGaebXml(GAEB));
  assert.equal(e.length, 1);
  assert.equal(e[0].kurztext, "Bitumenbahn 2-lagig");
  assert.match(e[0].langtext, /Unterlage/);
  assert.equal(e[0].gewerk, "Dachabdichtung");
  assert.deepEqual(e[0].anteile, { lohn: 26, stoffe: 12.5, nu: 1.5 });
  assert.equal(e[0].preisanteile, true);
});

const Z = { zuschlagLohn: 30, zuschlagMaterial: 25, zuschlagGeraet: 25, zuschlagFremdleistung: 15 };
let n = 0; const id = () => `id${++n}`;
test("Übernahme: Preisanteile ergeben mit eigenen Zuschlägen wieder den EP", () => {
  const e = gaebZuEintraegen(parseGaebXml(GAEB));
  const r = inStammpositionen(e, { standardZuschlaege: Z, mittellohn: 50, neueId: id });
  const sp = r.stammpositionen[0];
  assert.equal(r.bericht.neu, 1);
  assert.deepEqual(r.neuePreise.map(p => p.bez), ["Mittellohn", "Stoffkosten pauschal (Import)"]);
  assert.equal(stammpositionZeitansatz(sp, r.kalkulationspreise), 0.4);   // 26 / 1,3 / 50
  assert.equal(sp.fremdleistungJeEinheit, 1.3043);                        // 1,50 / 1,15
  assert.ok(Math.abs(stammpositionEp(sp, r.kalkulationspreise, Z) - 40) <= 0.01);  // Rundung auf Cent
  assert.equal(r.bericht.abweichungen.length, 0);
});

test("Übernahme aus Tabelle: Stunden, Kosten, nur EP, Doppelte, Aktualisieren", () => {
  const z = csvLesen(CSV);
  const s = spaltenErkennen(z);
  const e = tabelleZuEintraegen(z, s.zuordnung, s.kopf);
  const vorhanden = [{ id: "alt", bez: "Fallrohr DN 100", einheit: "m", rezeptur: [], fremdleistungJeEinheit: 0, nummer: "02.001" }];
  const preise = [{ id: "ml", bez: "Mittellohn Kolonne", kategorie: "lohn", einheit: "h", preis: 52 }];
  const r = inStammpositionen(e, { bestehend: vorhanden, kalkulationspreise: preise, standardZuschlaege: Z, neueId: id });
  assert.deepEqual(r.bericht, { neu: 2, aktualisiert: 0, uebersprungen: 2, ohneAufschluesselung: 0, ohnePreis: 0, abweichungen: r.bericht.abweichungen });
  const bahn = r.stammpositionen.find(x => x.nummer === "01.001");
  assert.equal(bahn.rezeptur[0].stammId, "ml");
  assert.equal(bahn.rezeptur[0].mengeJeEinheit, 0.25);
  assert.equal(stammpositionEp(bahn, r.kalkulationspreise, Z), 32.4);   // 0,25 h × 52 € × 1,3 + 12,40 € × 1,25
  assert.equal(r.bericht.abweichungen.length, 1);   // EP 38,90 der Quelle ≠ 32,40 mit unseren Zuschlägen
  const r2 = inStammpositionen(e, { bestehend: vorhanden, kalkulationspreise: preise, standardZuschlaege: Z, modus: "aktualisieren", neueId: id });
  const rohr = r2.stammpositionen.find(x => x.id === "alt");
  assert.equal(r2.bericht.aktualisiert, 1);
  assert.equal(r2.bericht.ohneAufschluesselung, 1);
  assert.equal(stammpositionEp(rohr, r2.kalkulationspreise, Z), 41.2);
});
