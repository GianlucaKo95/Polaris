import { test } from "node:test";
import assert from "node:assert/strict";
import { netzKennwerte, geometrieMengen } from "./ifcGeometrie.js";
import { mengenAggregieren, materialName } from "./ifcMengen.js";

// Quader als Dreiecksnetz (Y oben), je Seite eigene Ecken wie bei web-ifc
function quader(x0, y0, z0, dx, dy, dz) {
  const p = [], i = [];
  const seite = ecken => { const b = p.length / 3; for (const e of ecken) p.push(...e); i.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const X = [x0, x0 + dx], Y = [y0, y0 + dy], Z = [z0, z0 + dz];
  seite([[X[0], Y[0], Z[0]], [X[1], Y[0], Z[0]], [X[1], Y[0], Z[1]], [X[0], Y[0], Z[1]]]); // unten
  seite([[X[0], Y[1], Z[0]], [X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]]]); // oben
  seite([[X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[0], Z[0]]]);
  seite([[X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]]]);
  seite([[X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]]]);
  seite([[X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]], [X[1], Y[0], Z[1]]]);
  return [p, i];
}
const nah = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);

test("Wand 5 × 2,5 × 0,3 m: Volumen, eine Seite, Länge", () => {
  const k = netzKennwerte(...quader(2, 0, 7, 5, 2.5, 0.3));
  nah(k.volumen, 3.75);
  nah(k.flaecheSeite, 12.5);
  nah(k.flaecheOben, 1.5);
  const m = geometrieMengen("Wände", k);
  nah(m.flaeche, 12.5); nah(m.volumen, 3.75);
  assert.ok(m.laenge >= 5 && m.laenge < 5.7);
});

test("Gedrehte Wand: Seitenfläche bleibt", () => {
  const [p, i] = quader(0, 0, 0, 4, 3, 0.24);
  const w = Math.PI / 6, q = [];
  for (let k = 0; k < p.length; k += 3) q.push(p[k] * Math.cos(w) - p[k + 2] * Math.sin(w), p[k + 1], p[k] * Math.sin(w) + p[k + 2] * Math.cos(w));
  const k = netzKennwerte(q, i);
  nah(k.flaecheSeite, 12, 1e-4); nah(k.volumen, 2.88, 1e-4);
});

test("Decke: Fläche von oben, keine Länge", () => {
  const m = geometrieMengen("Decken/Platten", netzKennwerte(...quader(0, 3, 0, 10, 0.2, 12)));
  nah(m.flaeche, 120); nah(m.volumen, 24);
  assert.equal(m.laenge, undefined);
});

test("Fehlende Mengen kommen aus der Geometrie, Abweichung wird gezählt", () => {
  const g = mengenAggregieren([
    { typ: "IFCWALL", id: 1, material: "KS 102890359", mengen: { NetSideArea: 10, NetVolume: 2 }, geoMengen: { flaeche: 10, volumen: 2.05 } },
    { typ: "IFCWALL", id: 2, material: "KS", mengen: {}, geoMengen: { flaeche: 5, volumen: 1, laenge: 4 } },
    { typ: "IFCWALL", id: 3, material: "KS", mengen: { NetVolume: 2 }, geoMengen: { volumen: 3 } },
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].material, "KS");
  assert.deepEqual(g[0].ids, [1, 2, 3]);
  assert.equal(g[0].flaeche, 15); assert.equal(g[0].volumen, 5); assert.equal(g[0].laenge, 4);
  assert.equal(g[0].ausGeometrie, 1);
  assert.equal(g[0].abweichungen, 1);
  assert.equal(g[0].ohneMengen, 0);
});

test("Gliederung nach Typ und nach Geschoss in Geschossreihenfolge", () => {
  const el = [
    { typ: "IFCWALL", id: 1, material: "Beton", typname: "Außenwand 300", geschoss: "OG", mengen: { NetSideArea: 4 } },
    { typ: "IFCWALL", id: 2, material: "Beton", typname: "Innenwand 175", geschoss: "EG", mengen: { NetSideArea: 3 } },
    { typ: "IFCWALL", id: 3, material: "Beton", typname: "Außenwand 300", geschoss: "EG", mengen: { NetSideArea: 5 } },
  ];
  const typ = mengenAggregieren(el, "typ");
  assert.deepEqual(typ.map(g => [g.typname, g.flaeche]), [["Außenwand 300", 9], ["Innenwand 175", 3]]);
  const gs = mengenAggregieren(el, "geschoss", { geschosse: ["EG", "OG"] });
  assert.deepEqual(gs.map(g => [g.geschoss, g.flaeche]), [["EG", 8], ["OG", 4]]);
  assert.notEqual(gs[0].schluessel, gs[1].schluessel);
  assert.equal(materialName("Leichtbeton 102890359 240"), "Leichtbeton 240");
});
