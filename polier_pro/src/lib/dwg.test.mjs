import { test } from "node:test";
import assert from "node:assert/strict";
import { dwgPlanObjekte } from "./dwg.js";
import { achsenAusBlasen } from "./kalk/planAbschnitt.js";
import { planErkennen } from "./kalk/planAssistent.js";

// Synthetische DwgDatabase (Form wie libredwg-web): Dach 20 × 12 m innen,
// Attika 0,3 m als Block, um 90° gedreht eingefügt; Belagslinien zerschneiden
// die Fläche; Lichtkuppel als Block mit Nennmaß im Namen; Achsen mit Blasen.
const P = (x, y) => ({ x, y });
const L = (a, b, layer) => ({ type: "LINE", layer, startPoint: a, endPoint: b });
const ring = (pts, layer) => pts.map((p, i) => L(p, pts[(i + 1) % pts.length], layer));
const R = (x0, y0, x1, y1) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];

function datenbank() {
  // Block in eigenen Koordinaten 12 × 20 (wird um 90° gedreht → 20 × 12)
  const attika = { name: "Attika - Haus 1", basePoint: P(0, 0), entities: [...ring(R(0, 0, 12.6, 20.6), "A-GENM"), ...ring(R(0.3, 0.3, 12.3, 20.3), "A-GENM")] };
  const lk = { name: "LAMILUX_LPC32_120_120_K70", basePoint: P(0.6, 0.6), entities: ring(R(0, 0, 1.2, 1.2), "A-GENM") };
  const raster = { name: "Raster", basePoint: P(0, 0), entities: [{ type: "CIRCLE", layer: "S-GRID", center: P(0, 0), radius: 0.4 }] };
  const modell = [
    { type: "INSERT", name: attika.name, layer: "A-GENM", insertionPoint: P(20.6, 0), rotation: Math.PI / 2, xScale: 1, yScale: 1 },
    { type: "INSERT", name: lk.name, layer: "A-GENM", insertionPoint: P(10.3, 6.3), rotation: 0, xScale: 1, yScale: 1 },
    // Belagsgrenze (Kiesstreifen) als zackiger Linienzug in der Fläche
    { type: "LWPOLYLINE", layer: "A-FLOR", flag: 1, vertices: [
      ...[2, 4, 6, 8, 10, 12, 14, 16, 18].flatMap(x => [{ x, y: 0.8 }, { x: x + 1, y: 1.2 }]),
      { x: 19.8, y: 0.8 }, { x: 19.8, y: 11.8 }, { x: 0.8, y: 11.8 }, { x: 0.8, y: 0.8 }].map(v => ({ ...v, bulge: 0 })) },
    { type: "LWPOLYLINE", layer: "A-FLOR", flag: 1, vertices: [{ x: 2, y: 2, bulge: 0 }, { x: 3, y: 2, bulge: 1 }, { x: 3, y: 3, bulge: 0 }] },
    { type: "MTEXT", layer: "TEXT", insertionPoint: P(4, 4), text: "\\fArial;Dachbegrünung\\Pextensiv", textHeight: 0.2, attachmentPoint: 1, extentsWidth: 2, extentsHeight: 0.5 },
    { type: "DIMENSION", layer: "DIMS" },
  ];
  for (const [t, y] of [["A", 0.3], ["B", 6.3], ["C", 12.3]]) {
    modell.push(L(P(-1, y), P(21.6, y), "S-GRID"));
    for (const x of [-1.5, 22.1]) modell.push({ type: "INSERT", name: "Raster", layer: "S-GRID", insertionPoint: P(x, y), rotation: 0, xScale: 1, yScale: 1 }, { type: "MTEXT", layer: "S-GRID", insertionPoint: P(x, y), text: t, textHeight: 0.3, attachmentPoint: 5 });
  }
  for (const [t, x] of [["1", 0.3], ["2", 10.3], ["3", 20.3]]) {
    modell.push(L(P(x, -1), P(x, 13.6), "S-GRID"));
    for (const y of [-1.5, 14.1]) modell.push({ type: "INSERT", name: "Raster", layer: "S-GRID", insertionPoint: P(x, y), rotation: 0, xScale: 1, yScale: 1 }, { type: "MTEXT", layer: "S-GRID", insertionPoint: P(x, y), text: t, textHeight: 0.3, attachmentPoint: 5 });
  }
  return { header: { INSUNITS: 6 }, entities: [], tables: { BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: modell }, attika, lk, raster] } } };
}

test("Blöcke mit Drehung, Bögen, Texte und Einheit", () => {
  const m = dwgPlanObjekte(datenbank());
  assert.deepEqual(m.einheit, { faktor: 1, quelle: "INSUNITS" });
  assert.equal(m.kreise.length, 12);
  // gedrehter Attika-Block liegt bei x 0…20,6, y 0…12,6
  const xs = m.linien.filter(l => l.layer === "A-GENM").flatMap(l => [l.p1.x, l.p2.x]);
  assert.ok(Math.abs(Math.min(...xs)) < 1e-9 && Math.abs(Math.max(...xs) - 20.6) < 1e-9);
  assert.ok(m.texte.some(t => t.text === "Dachbegrünung extensiv"));
  assert.ok(m.texte.some(t => t.text === "Lichtkuppel 120 x 120" && t.ausBlock));
  assert.equal(m.bloecke.filter(b => b.name === "Raster").length, 12);
});

test("Achsen aus Rasterblöcken und MTEXT", () => {
  const { achsen, einzeln } = achsenAusBlasen(dwgPlanObjekte(datenbank()));
  assert.deepEqual(achsen.map(a => a.tag).sort(), ["1", "2", "3", "A", "B", "C"]);
  assert.deepEqual(einzeln, []);
});

test("Flachdach: Belagslinien stören nicht, Lichtkuppel wird abgezogen", () => {
  const e = planErkennen("flachdach", dwgPlanObjekte(datenbank()), { start: P(5.5, 3.5) });
  const w = id => e.mengen.find(x => x.id === id)?.menge;
  assert.equal(e.fehler, undefined);
  assert.ok(Math.abs(w("dach") - (20 * 12 - 1.44)) < 0.01, `dach ${w("dach")}`);
  assert.ok(Math.abs(w("attika_innen") - 64) < 0.01);
  assert.ok(Math.abs(w("attika_aussen") - 66.4) < 0.01);
  assert.equal(w("oeffnungen"), 1);
});
