import { test } from "node:test";
import assert from "node:assert/strict";
import { flaecheAusBild, dilatieren, vereinfachen } from "./rasterFlaeche.js";

// Synthetisches „Scan“-Bild: weiß, schwarze Wände 4 px, Rauschen, eine Tür als Lücke
function bild(w = 600, h = 400, { tuer = true, offen = false } = {}) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const dunkel = (x, y, v = 20) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; };
  const rechteck = (x0, y0, x1, y1) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) dunkel(x, y); };
  rechteck(50, 50, 550, 53); rechteck(50, 347, 550, 350); rechteck(50, 50, 53, 350); rechteck(547, 50, 550, 350);
  // Trennwand bei x = 300, Tür (Lücke 4 px) bei y 190…193
  rechteck(298, 50, 301, tuer ? 189 : 350); if (tuer) rechteck(298, 194, 301, 350);
  if (offen) for (let y = 120; y < 160; y++) for (let x = 547; x <= 550; x++) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 255; }
  // graues Rauschen und eine helle Schraffur
  let s = 7; const zufall = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 4000; k++) { const x = (zufall() * w) | 0, y = (zufall() * h) | 0, i = (y * w + x) * 4; if (data[i] === 255) data[i] = data[i + 1] = data[i + 2] = 200 + ((zufall() * 50) | 0); }
  for (let x = 320; x < 520; x += 8) for (let y = 70; y < 330; y++) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 190; }
  return { width: w, height: h, data };
}

test("Dilatation schließt Lücken", () => {
  const m = new Uint8Array(10); m[2] = 1; m[6] = 1;
  assert.deepEqual([...dilatieren(m, 10, 1, 1)], [0, 1, 1, 1, 0, 1, 1, 1, 0, 0]);
});

test("Raum per Klick: Tür wird geschlossen, lichte Fläche bis Wandinnenseite", () => {
  const r = flaecheAusBild(bild(), { x: 150, y: 200 }, { luecke: 3 });
  assert.equal(r.fehler, undefined, r.fehler);
  // lichte Fläche 54…297 × 54…346 Pixel
  const soll = 244 * 293;
  assert.ok(Math.abs(r.flaechePx - soll) / soll < 0.03, `Fläche ${r.flaechePx} statt etwa ${soll}`);
  assert.ok(r.punkte.length >= 4 && r.punkte.length <= 12, `${r.punkte.length} Ecken`);
});

test("Schraffur ist keine Grenze", () => {
  const r = flaecheAusBild(bild(), { x: 420, y: 200 }, { luecke: 3 });
  assert.equal(r.fehler, undefined, r.fehler);
  const soll = 245 * 293; // 302…546
  assert.ok(Math.abs(r.flaechePx - soll) / soll < 0.03, `Fläche ${r.flaechePx}`);
});

test("Offene Fläche und Klick auf Linie werden gemeldet", () => {
  assert.match(flaecheAusBild(bild(600, 400, { offen: true }), { x: 420, y: 200 }, { luecke: 3 }).fehler, /nicht geschlossen/);
  assert.match(flaecheAusBild(bild(), { x: 51, y: 200 }, { luecke: 3 }).fehler, /auf einer Linie/);
});

test("Verkleinerte Verarbeitung großer Bilder", () => {
  const r = flaecheAusBild(bild(), { x: 150, y: 200 }, { luecke: 3, maxPx: 300 });
  const soll = 244 * 293;
  assert.ok(Math.abs(r.flaechePx - soll) / soll < 0.06, `Fläche ${r.flaechePx}`);
});

test("Vereinfachen eines Rechtecks", () => {
  const pts = [];
  for (let x = 0; x < 10; x++) pts.push({ x, y: 0 });
  for (let y = 0; y < 5; y++) pts.push({ x: 10, y });
  for (let x = 10; x > 0; x--) pts.push({ x, y: 5 });
  for (let y = 5; y > 0; y--) pts.push({ x: 0, y });
  assert.equal(vereinfachen(pts, 0.5).length, 4);
});
