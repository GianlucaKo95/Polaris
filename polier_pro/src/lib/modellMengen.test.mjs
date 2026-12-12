import { test } from "node:test";
import assert from "node:assert/strict";
import { netzKennwerte, geometrieMengen } from "./ifcGeometrie.js";
import { modellMengen, aussenwaendeBestimmen, dickeCm, istBeton, raumMengen } from "./modellMengen.js";
import { leistungVerstehen, lvErzeugen } from "./kalk/lvAusPlan.js";

function quader(x0, y0, z0, dx, dy, dz) {
  const p = [], i = [];
  const seite = e => { const b = p.length / 3; for (const q of e) p.push(...q); i.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const X = [x0, x0 + dx], Y = [y0, y0 + dy], Z = [z0, z0 + dz];
  seite([[X[0], Y[0], Z[0]], [X[1], Y[0], Z[0]], [X[1], Y[0], Z[1]], [X[0], Y[0], Z[1]]]);
  seite([[X[0], Y[1], Z[0]], [X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]]]);
  seite([[X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[0], Z[0]]]);
  seite([[X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]]]);
  seite([[X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]]]);
  seite([[X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]], [X[1], Y[0], Z[1]]]);
  return netzKennwerte(p, i);
}
const bauteil = (id, art, material, geo, extra = {}) => ({ id, bauteil: art, typ: "X", material, geschoss: "EG", mengen: {}, geo, geoMengen: geometrieMengen(art, geo), ...extra });

// Haus 10 × 8 m, Außenwände 30 cm KS, Innenwand 20 cm Stahlbeton, Höhe 3 m
function haus() {
  const elemente = [
    bauteil(1, "Wände", "Kalksandstein", quader(0, 0, 0, 10, 3, 0.3)),
    bauteil(2, "Wände", "Kalksandstein", quader(0, 0, 7.7, 10, 3, 0.3)),
    bauteil(3, "Wände", "Kalksandstein", quader(0, 0, 0.3, 0.3, 3, 7.4)),
    bauteil(4, "Wände", "Kalksandstein", quader(9.7, 0, 0.3, 0.3, 3, 7.4)),
    bauteil(5, "Wände", "Stahlbeton C25/30", quader(4.9, 0, 0.3, 0.2, 3, 7.4)),
    bauteil(6, "Decken/Platten", "Beton", quader(0, -0.25, 0, 10, 0.25, 8), { predef: "BASESLAB" }),
    bauteil(7, "Fenster", "", null, { breite: 1.2, hoehe: 1.4, wand: 1 }),
    bauteil(8, "Fenster", "", null, { breite: 1.2, hoehe: 1.4, wand: 1 }),
    bauteil(9, "Türen", "", null, { breite: 0.9, hoehe: 2.1, wand: 5 }),
    bauteil(10, "Türen", "", null, { breite: 1.1, hoehe: 2.2, wand: 2 }),
  ];
  const raeume = [
    { id: 20, name: "Wohnen", geschoss: "EG", mengen: {}, geo: quader(0.3, 0, 0.3, 4.6, 2.5, 7.4) },
    { id: 21, name: "Bad", geschoss: "EG", mengen: { NetFloorArea: 34, NetPerimeter: 24 }, geo: quader(5.1, 0, 0.3, 4.6, 2.5, 7.4) },
  ];
  return { elemente, raeume, geschosse: ["EG"] };
}
const nah = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const m = (r, id) => r.mengen.find(x => x.id === id)?.menge;

test("Außenwände aus der Geometrie, sonst aus IsExternal", () => {
  const h = haus();
  assert.deepEqual([...aussenwaendeBestimmen(h.elemente).extern].sort(), [1, 2, 3, 4]);
  for (const e of h.elemente) e.eigenschaften = { IsExternal: e.id === 1 };
  assert.deepEqual([...aussenwaendeBestimmen(h.elemente).extern], [1]);
});

test("Wanddicke und Beton erkennen", () => {
  assert.equal(dickeCm({ mengen: { Width: 0.175 } }), 17.5);
  assert.equal(dickeCm({ mengen: { NetSideArea: 10, NetVolume: 2.42 } }), 24);
  assert.ok(istBeton("Stahlbeton C30/37") && !istBeton("Leichtbeton") && !istBeton("Porenbeton") && !istBeton("Kalksandstein"));
});

test("Rohbau: Bodenplatte, Mauerwerk je Dicke, Betonwand mit Schalung, Bewehrung", () => {
  const r = modellMengen("rohbau", haus());
  nah(m(r, "bodenplatte_flaeche"), 80); nah(m(r, "bodenplatte_volumen"), 20); nah(m(r, "bodenplatte_rand"), 36);
  const mw = r.mengen.find(x => x.meta?.art === "mauerwerk");
  assert.equal(mw.meta.dicke, 30);
  nah(mw.menge, 2 * 30 + 2 * 22.2);
  const bw = r.mengen.find(x => x.meta?.art === "betonwand");
  assert.equal(bw.meta.dicke, 20); nah(bw.menge, 4.44, 0.01);
  nah(r.mengen.find(x => x.meta?.art === "betonschalung").menge, 44.4);
  assert.equal(m(r, "stuerze"), 3);
  const w = leistungVerstehen("rohbau", "Beton C30/37, Bewehrung 120 kg/m³").werte;
  const lv = lvErzeugen("rohbau", w, r.mengen);
  const pos = lv.knoten.filter(k => k.typ === "position");
  assert.ok(pos.some(k => /Mauerwerk Kalksandstein, d = 30 cm/.test(k.kurztext) && k.einheit === "m²"));
  assert.ok(pos.some(k => k.kurztext === "Stahlbetonwand C30/37, d = 20 cm"));
  const bew = pos.find(k => /Betonstahl/.test(k.kurztext));
  nah(bew.menge, Math.round((20 + 4.44) * 120) / 1000, 0.002);
  assert.equal(lv.fragen.length, 0);
});

test("Ausbau: Räume aus Export und Geometrie, Nassraum getrennt, Innentüren", () => {
  const rm = raumMengen(haus().raeume[0]);
  nah(rm.boden, 34.04); nah(rm.umfang, 24); nah(rm.wand, 60); nah(rm.hoehe, 2.5);
  const r = modellMengen("ausbau", haus());
  nah(m(r, "boden_gesamt"), 68.04); nah(m(r, "boden_nass"), 34); nah(m(r, "wand_nass_fliesen"), 48);
  assert.equal(m(r, "tueren_innen"), 1);
  const lv = lvErzeugen("ausbau", leistungVerstehen("ausbau", "Parkett, Innentüren liefern").werte, r.mengen);
  const pos = lv.knoten.filter(k => k.typ === "position");
  assert.equal(pos.find(k => /Fertigparkett/.test(k.kurztext)).menge, 34.04);
  assert.equal(pos.find(k => /Innentür/.test(k.kurztext)).menge, 1);
});

test("Fassade: Netto, Öffnungen, Laibungen, Sockel, Ecken", () => {
  const r = modellMengen("fassade", haus());
  assert.equal(m(r, "fenster_anzahl"), 2); assert.equal(m(r, "aussentueren"), 1);
  nah(m(r, "fenster_flaeche"), 3.36);
  nah(m(r, "laibung"), 2 * (2 * 1.4 + 1.2) + (2 * 2.2 + 1.1));
  nah(m(r, "fensterbank"), 2.4);
  nah(m(r, "fassade_brutto") - m(r, "fassade_netto"), 3.36 + 2.42);
  assert.equal(m(r, "ecken"), 4 * 3);
  const lv = lvErzeugen("fassade", leistungVerstehen("fassade", "WDVS Mineralwolle 18 cm").werte, r.mengen);
  assert.ok(lv.knoten.some(k => k.kurztext === "WDVS Dämmung Mineralwolle 035, nichtbrennbar A1, 18 cm"));
  assert.ok(!lv.knoten.some(k => /Brandriegel/.test(k.kurztext)), "kein Brandriegel unter 7 m");
});
