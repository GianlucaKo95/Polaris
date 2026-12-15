import { test } from "node:test";
import assert from "node:assert/strict";
import { controlling, monatsEnde } from "./controlling.js";
import { neueAufmassZeile } from "./abrechnung.js";
import { MITTELLOHN_ID } from "./rechenkern.js";
import { arbeitstagePlus, arbeitstageZwischen, termineBerechnen, terminplanVorschlag, auswertung5d, zuordnen } from "./termine5d.js";

const Z = { modell: "saetze", saetze: { lohn: 0, material: 0, geraet: 0, fremd: 0, sonstiges: 0 }, mittellohn: 50 };
const T = (id, f = {}) => ({ id, parent_id: null, sort: 1, typ: "titel", oz: id, kurztext: `Titel ${id}`, extra: {}, ...f });
const P = (id, f = {}) => ({ id, parent_id: null, sort: 1, typ: "position", oz: id, art: "normal", kurztext: `Pos ${id}`, langtext: "", menge: 100, einheit: "m2", ep: 0, rabatt: 0, extra: {}, ...f });
let n = 0;
const A = (knoten_id, f) => ({ id: `a${++n}`, knoten_id, sort: n, kostenart: "material", ressource_id: null, bezeichnung: "", einheit: "", menge_je_me: 0, faktor: 1, preis: 0, formel: null, ...f });
// Titel 01: 100 m² × (0,48 h × 50 = 24 €) = 2400 €, 48 h → bei 3 × 8 h = 2 AT
// Titel 02: 100 m² × 24 € NU = 2400 €, als Stunden-Äquivalent 48 h → 2 AT
const knoten = [T("01"), P("p1", { parent_id: "01", ep: 30 }), T("02", { sort: 2 }), P("p2", { parent_id: "02", ep: 30 })];
const ans = [A("p1", { kostenart: "lohn", ressource_id: MITTELLOHN_ID, menge_je_me: 0.48 }), A("p2", { kostenart: "fremd", menge_je_me: 1, preis: 24 })];
const auftrag = { stand: { id: "s1", nachlass: 0, zuschlaege: Z }, knoten, ansaetze: ans };
const M = (kn, formel, datum) => ({ ...neueAufmassZeile({ stand_id: "s1", knoten_id: kn, formel }), datum });

test("Arbeitstage überspringen Wochenende und Feiertage", () => {
  assert.equal(arbeitstagePlus("2027-01-08", 2), "2027-01-11");   // Fr + Mo
  assert.equal(arbeitstagePlus("2027-01-09", 1), "2027-01-11");   // Sa → Mo
  assert.equal(arbeitstagePlus("2027-01-08", 2, new Set(["2027-01-11"])), "2027-01-12");
  assert.equal(arbeitstageZwischen("2027-01-04", "2027-01-15"), 10);
});

test("Vorschlag: ein Vorgang je Titel, Dauer aus Stunden und NU-Äquivalent, verkettet", () => {
  const c = controlling({ auftrag });
  const p = terminplanVorschlag(knoten, c, { start: "2027-01-04" });
  assert.deepEqual(p.vorgaenge.map(v => [v.name, v.dauer]), [["Titel 01", 2], ["Titel 02", 2]]);
  assert.deepEqual(p.vorgaenge[1].nach, [p.vorgaenge[0].id]);
  const t = termineBerechnen(p);
  assert.deepEqual(t.termine.map(x => [x.start, x.ende]), [["2027-01-04", "2027-01-05"], ["2027-01-06", "2027-01-07"]]);
  assert.equal(t.dauer, 4);
});

test("Fester Start, Zyklus bricht nicht, Zuordnung über den Titel", () => {
  const p = { start: "2027-01-04", vorgaenge: [{ id: "a", dauer: 3, nach: ["b"], knoten: ["01"] }, { id: "b", dauer: 2, nach: ["a"], knoten: [] }, { id: "c", dauer: 1, startFix: "2027-02-01", nach: ["a"], knoten: [] }] };
  const t = termineBerechnen(p);
  assert.equal(t.termine.length, 3);
  assert.equal(t.termine[2].start, "2027-02-01");
  assert.equal(zuordnen(p, knoten)("p1"), "a");
  assert.equal(zuordnen(p, knoten)("p2"), null);
});

test("Earned Value: im Verzug, Prognose Endtermin und Kosten", () => {
  const plan = terminplanVorschlag(knoten, controlling({ auftrag }), { start: "2027-01-04" });
  // Stichtag Ende Tag 2: geplant ist Titel 01 fertig (2400); erbracht 50 % davon, Ist-Kosten 1500
  const aufmass = [M("p1", "50", "2027-01-05")];
  const c = controlling({ auftrag, aufmass, ist: { lohn: 1500, fremd: 0, material: 0, geraet: 0, sonstiges: 0, bgk: 0 } });
  const r = auswertung5d({ plan, c, alleKnoten: knoten, aufmass, stichtag: "2027-01-05", monatsEnde });
  assert.equal(r.bac, 4800);
  assert.equal(r.pv, 2400);
  assert.equal(r.ev, 1200);
  assert.equal(r.ac, 1500);
  assert.equal(r.at, 2);
  assert.equal(r.es, 1);
  assert.equal(r.spi, 0.5);
  assert.equal(r.cpi, 0.8);
  assert.equal(r.prognose.dauer, 8);
  assert.equal(r.prognose.verzug, 4);
  assert.equal(r.prognose.ende, "2027-01-13");
  assert.equal(r.prognose.kostenCpi, 6000);
  const v1 = r.vorgaenge[0];
  assert.equal(v1.status, "verzug");
  assert.equal(v1.ist, 0.5);
  assert.deepEqual(r.punkte.slice(0, 2).map(x => x.datum), ["2027-01-05", "2027-01-08"]); // Stichtag + erster Freitag
  assert.equal(r.punkte[0].ev, 1200);
});

test("Manueller Fertigstellungsgrad und nicht eingeplante Positionen", () => {
  const plan = { start: "2027-01-04", vorgaenge: [{ id: "a", name: "Abdichtung", dauer: 4, nach: [], knoten: ["01"], fertig: 0.75 }] };
  const c = controlling({ auftrag });
  const r = auswertung5d({ plan, c, alleKnoten: knoten, aufmass: [], stichtag: "2027-01-07", monatsEnde });
  assert.equal(r.vorgaenge[0].ist, 0.75);
  assert.equal(r.vorgaenge[0].manuell, true);
  assert.equal(r.nichtEingeplant.length, 1);
  assert.equal(r.nichtEingeplant[0].oz, "p2");
  // Nicht eingeplantes läuft gleichmäßig über die Bauzeit: PV am Ende = BAC
  assert.equal(r.punkte.at(-1).pv, 4800);
  assert.equal(r.vorgaenge[0].status, "verzug"); // Ende geplant, erst 75 %
});

test("Vor Baubeginn keine Prognose", () => {
  const plan = terminplanVorschlag(knoten, controlling({ auftrag }), { start: "2027-03-01" });
  const r = auswertung5d({ plan, c: controlling({ auftrag }), alleKnoten: knoten, stichtag: "2027-01-05", monatsEnde });
  assert.equal(r.begonnen, false);
  assert.equal(r.prognose.ende, null);
  assert.equal(r.pv, 0);
});
