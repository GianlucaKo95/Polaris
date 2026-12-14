import { test } from "node:test";
import assert from "node:assert/strict";
import { standBerechnen, variablenKontext, MITTELLOHN_ID } from "./rechenkern.js";
import { vergabenUebernehmen, ansaetzeNachher } from "./arbeitskalk.js";

const P = (id, felder = {}) => ({ id, parent_id: null, sort: 1, typ: "position", oz: id, art: "normal", kurztext: id, menge: 10, einheit: "m2", ep: 0, rabatt: 0, extra: {}, ...felder });
const T = (id, felder = {}) => ({ id, parent_id: null, sort: 1, typ: "titel", oz: id, kurztext: id, extra: {}, ...felder });
let n = 0;
const A = (knoten_id, felder) => ({ id: `a${++n}`, knoten_id, sort: n, kostenart: "material", ressource_id: null, bezeichnung: "", einheit: "", menge_je_me: 0, faktor: 1, preis: 0, formel: null, ...felder });
const Z = { modell: "saetze", saetze: { lohn: 0, material: 0, geraet: 0, fremd: 0, sonstiges: 0 }, mittellohn: 50 };

test("Variablen werden vom Stand über Titel an Positionen vererbt und dort überschrieben", () => {
  const k = [T("t1", { extra: { variablen: { h: 3 } } }), P("p1", { parent_id: "t1" }), P("p2", { parent_id: "t1", extra: { variablen: { h: 4 } } }), P("p3")];
  const z = { ...Z, variablen: { h: 2.5, lf: 1.2 } };
  const v = variablenKontext(k, z);
  assert.deepEqual(v(k[1]), { h: 3, lf: 1.2 });
  assert.equal(v(k[2]).h, 4);
  assert.equal(v(k[3]).h, 2.5);
  const a = ["p1", "p2", "p3"].map(id => A(id, { formel: "h * lf", preis: 10 }));
  const r = standBerechnen(k, a, z);
  assert.equal(Math.round(r.je.get("p1").ekJeMe.material * 100) / 100, 36);
  assert.equal(Math.round(r.je.get("p2").ekJeMe.material * 100) / 100, 48);
  assert.equal(Math.round(r.je.get("p3").ekJeMe.material * 100) / 100, 30);
});

test("Variablen-Zyklus in den Eltern bricht nicht", () => {
  const k = [T("a", { parent_id: "b" }), T("b", { parent_id: "a" }), P("p", { parent_id: "a" })];
  assert.deepEqual(variablenKontext(k, { ...Z, variablen: { x: 1 } })(k[2]), { x: 1 });
});

test("Gewichtete Umlage: Lohn voll, Nachunternehmer zu einem Viertel", () => {
  const k = [P("l", { menge: 100 }), P("f", { menge: 100 })];
  const a = [A("l", { kostenart: "lohn", ressource_id: MITTELLOHN_ID, menge_je_me: 0.2 }), A("f", { kostenart: "fremd", menge_je_me: 1, preis: 40 })];
  const z = { modell: "endsumme", mittellohn: 50, endsumme: { bgk: [], agkProzent: 10, wgProzent: 0, umlageAuf: "gewichtet" } };
  const r = standBerechnen(k, a, z);
  // EKT Lohn 1000, Fremd 4000, Umlage 500; Basis 1000·1 + 4000·0,25 = 2000 → 25 %
  assert.equal(r.endsumme.umlageSatz, 25);
  assert.equal(r.endsumme.saetzeJeKa.fremd, 6.25);
  assert.equal(Math.round(r.endsumme.umlageJeKa.lohn + r.endsumme.umlageJeKa.fremd), 500);
  assert.ok(Math.abs(r.angebotssumme - 5500) <= 0.5);
  const eigene = standBerechnen(k, a, { ...z, endsumme: { ...z.endsumme, gewichte: { lohn: 1, fremd: 0 } } });
  assert.equal(eigene.endsumme.saetzeJeKa.fremd, 0);
  assert.equal(eigene.endsumme.umlageSatz, 50);
});

test("NU-Vergabe ersetzt die Ansätze, Lieferantenpreise gehen in die Ressourcen, Vergabeerfolg je Paket", () => {
  const k = [P("1.1", { menge: 100 }), P("1.2", { menge: 50 }), P("1.3", { menge: 10 })];
  const a = [A("1.1", { kostenart: "lohn", ressource_id: MITTELLOHN_ID, menge_je_me: 0.5 }), A("1.1", { menge_je_me: 1, preis: 20 }),
    A("1.2", { kostenart: "lohn", ressource_id: MITTELLOHN_ID, menge_je_me: 0.2 }), A("1.2", { ressource_id: "bitumen", menge_je_me: 1.1, preis: 12 }),
    A("1.3", { ressource_id: "bitumen", menge_je_me: 1, preis: 12 })];
  const vergaben = [
    { id: "v1", titel: "Abdichtung", art: "nu", status: "vergeben", vergeben_an: "b1",
      zeilen: [{ key: "1.1", oz: "1.1", kurztext: "1.1", budgetEp: 45, inSumme: true }, { key: "x", oz: "9.9", kurztext: "fehlt", budgetEp: 1 }],
      bieter: [{ id: "b1", name: "Dach GmbH", nachlass: 10, preise: { "1.1": 40, x: 1 } }, { id: "b2", name: "Andere", preise: { "1.1": 30 } }] },
    { id: "v2", titel: "Bitumen", art: "lieferant", status: "vergeben", vergeben_an: "l1",
      zeilen: [{ key: "r:bitumen", kurztext: "Bitumenbahn", menge: 65, budgetEp: 12 }],
      bieter: [{ id: "l1", name: "Händler", preise: { "r:bitumen": 10 } }] },
    { id: "v3", titel: "offen", art: "nu", status: "angefragt", zeilen: [{ key: "1.2", oz: "1.2" }], bieter: [] },
  ];
  const r = vergabenUebernehmen(k, a, vergaben);
  assert.equal(r.bericht.length, 2);
  const nu = r.bericht.find(b => b.vergabeId === "v1");
  assert.equal(nu.vergabe, 3600); // 40 − 10 % = 36 × 100
  assert.equal(nu.erfolg, 900);
  const lf = r.bericht.find(b => b.vergabeId === "v2");
  assert.equal(lf.erfolg, 130);
  assert.equal(r.erfolg, 1030);
  assert.deepEqual(r.nichtGefunden, ["Abdichtung: 9.9"]);
  const nachher = ansaetzeNachher(a, r.ansaetze);
  const s = standBerechnen(k, nachher, Z);
  assert.equal(s.je.get("1.1").ekJeMe.fremd, 36);
  assert.equal(s.je.get("1.1").ekJeMe.lohn, 0);
  assert.equal(Math.round(s.je.get("1.2").ekJeMe.material * 100) / 100, 11);
  assert.equal(s.je.get("1.2").ekJeMe.lohn, 10);
  assert.equal(r.knoten.aendern[0].felder.extra.vergabe.auftragnehmer, "Dach GmbH");
});
