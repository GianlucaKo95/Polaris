import { test } from "node:test";
import assert from "node:assert/strict";
import { dxfPlanObjekte, dxfEinheit } from "./dxf.js";
import { achsenAusBlasen, rasterAusAchsen } from "./kalk/planAbschnitt.js";
import { planErkennen } from "./kalk/planAssistent.js";

// Synthetische Dachaufsicht als DXF in mm: Attika 20 × 12 m (außen), 0,3 m breit,
// Achsen A–C und 1–3 mit Blasen, eine Lichtkuppel 1,2 × 1,2 m.
function dxf({ insunits = 4 } = {}) {
  const e = [];
  const linie = (x1, y1, x2, y2, layer = "DACH") => e.push("0", "LINE", "8", layer, "10", x1, "20", y1, "11", x2, "21", y2);
  const rechteck = (x0, y0, x1, y1, layer = "DACH") => e.push("0", "LWPOLYLINE", "8", layer, "90", "4", "70", "1", "10", x0, "20", y0, "10", x1, "20", y0, "10", x1, "20", y1, "10", x0, "20", y1);
  const text = (t, x, y, h = 250, layer = "TEXT", mitte = true) => mitte
    ? e.push("0", "TEXT", "8", layer, "10", x, "20", y, "40", h, "1", t, "72", "1", "11", x, "21", y, "73", "2")
    : e.push("0", "TEXT", "8", layer, "10", x, "20", y, "40", h, "1", t);
  const blase = (t, x, y) => { e.push("0", "CIRCLE", "8", "ACHSEN", "10", x, "20", y, "40", 400); text(t, x, y, 300, "ACHSEN"); };
  rechteck(0, 0, 20000, 12000);
  rechteck(300, 300, 19700, 11700);
  rechteck(9400, 5400, 10600, 6600);
  text("Lichtkuppel 120 x 120", 9450, 5900, 120, "TEXT", false);
  for (const [t, y] of [["A", 0], ["B", 6000], ["C", 12000]]) { linie(-1500, y, 21500, y, "ACHSEN"); blase(t, -2000, y); blase(t, 22000, y); }
  for (const [t, x] of [["1", 0], ["2", 10000], ["3", 20000]]) { linie(x, -1500, x, 13500, "ACHSEN"); blase(t, x, -2000); blase(t, x, 14000); }
  text("Dachaufsicht", 0, -4000, 500, "TEXT", false);
  const kopf = insunits == null ? [] : ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", String(insunits), "0", "ENDSEC"];
  return [...kopf, "0", "SECTION", "2", "ENTITIES", ...e.map(String), "0", "ENDSEC", "0", "EOF"].join("\n");
}

test("Einheit aus $INSUNITS oder aus der Ausdehnung", () => {
  assert.equal(dxfEinheit(dxf()).faktor, 0.001);
  assert.equal(dxfEinheit(dxf({ insunits: 6 })).faktor, 1);
  assert.deepEqual(dxfEinheit(dxf({ insunits: null }), 24000), { faktor: 0.001, quelle: "geschätzt" });
});

test("DXF in Metern: Linien, Blasen, Texte, Umrisse", () => {
  const m = dxfPlanObjekte(dxf());
  assert.equal(m.kreise.length, 12);
  assert.ok(Math.abs(m.kreise[0].r - 0.4) < 1e-9);
  assert.equal(m.umrisse.length, 3);
  const lk = m.texte.find(t => t.text.startsWith("Lichtkuppel"));
  assert.ok(Math.abs(lk.x - 9.45) < 1e-9);
});

test("Achsen aus den Blasen, Raster 2 × 2 Felder", () => {
  const m = dxfPlanObjekte(dxf());
  const { achsen, einzeln } = achsenAusBlasen(m);
  assert.deepEqual(achsen.map(a => a.tag).sort(), ["1", "2", "3", "A", "B", "C"]);
  assert.deepEqual(einzeln, []);
  assert.deepEqual(rasterAusAchsen(achsen).fehler, []);
});

test("Plan-Assistent Flachdach auf DXF: Fläche und Öffnung", () => {
  const m = dxfPlanObjekte(dxf());
  const e = planErkennen("flachdach", m, { start: { x: 5, y: 3 } });
  const wert = id => e.mengen?.find(x => x.id === id)?.menge;
  assert.equal(e.fehler, undefined);
  const dach = wert("dach");
  // innen 19,4 × 11,4 m abzüglich Lichtkuppel 1,2 × 1,2 m
  assert.ok(Math.abs(dach - (19.4 * 11.4 - 1.44)) < 0.01, `Dachfläche ${dach}`);
  assert.equal(wert("oeffnungen"), 1);
  assert.ok(Math.abs(wert("oeffnungen_umfang") - 4.8) < 0.01);
  assert.ok(Math.abs(wert("attika_innen") - 61.6) < 0.01);
});
