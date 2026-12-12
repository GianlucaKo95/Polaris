// GU-Größe: 10.000 Positionen, 30.000 Ansätze. Prüft Ergebnisse und grobe
// Zeitgrenzen (großzügig, damit langsame CI-Rechner nicht rot werden; lokal
// liegt jede Funktion bei etwa einem Zehntel davon).
import { test } from "node:test";
import assert from "node:assert/strict";
import { grossesLv } from "./__fixtures__/grossesLv.mjs";
import { baumIndex, zeilen, summen, aenderungenAnwenden, pruefen, ozNeuVergeben } from "./lvBaum.js";
import { standBerechnen } from "./rechenkern.js";
import { knotenZuFlach } from "./lvFlach.js";
import { gaebX84Schreiben } from "../gaebX84.js";
import { parseGaebXml } from "../gaebXml.js";
import { preisspiegel } from "./vergabe.js";
import { alleSeiten, SEITE } from "./speicherSupabase.js";

const zeit = (f, grenzeMs, name) => {
  const s = performance.now(); const r = f(); const d = performance.now() - s;
  assert.ok(d < grenzeMs, `${name}: ${Math.round(d)} ms (Grenze ${grenzeMs} ms)`);
  return r;
};
const lv = grossesLv();

test("10.000 Positionen: Baum, Summen, Kalkulation, Prüfung", () => {
  assert.equal(lv.knoten.filter(k => k.typ === "position").length, 10000);
  const index = zeit(() => baumIndex(lv.knoten), 300, "baumIndex");
  assert.equal(zeit(() => zeilen(lv.knoten, { index }), 300, "zeilen").length, 10220);
  const st = zeit(() => standBerechnen(lv.knoten, lv.ansaetze, lv.zuschlaege), 1500, "standBerechnen");
  assert.equal(st.kalkuliertePositionen, 9600); // jede 25. ist Bedarfsposition
  assert.equal(st.epAenderungen.length, 10000);
  const mitEp = zeit(() => aenderungenAnwenden(lv.knoten, { aendern: st.epAenderungen }), 300, "aenderungenAnwenden");
  const sm = zeit(() => summen(mitEp), 500, "summen");
  assert.equal(sm.gesamt, st.angebotssumme);
  zeit(() => pruefen(mitEp), 500, "pruefen");
  zeit(() => ozNeuVergeben(mitEp), 500, "ozNeuVergeben");
});

test("10.000 Positionen: GAEB X84 hin und zurück", () => {
  const st = standBerechnen(lv.knoten, lv.ansaetze, lv.zuschlaege);
  const mitEp = aenderungenAnwenden(lv.knoten, { aendern: st.epAenderungen });
  const x = zeit(() => gaebX84Schreiben(knotenZuFlach(mitEp), { phase: 84 }), 2000, "X84 schreiben");
  const gelesen = zeit(() => parseGaebXml(x.text), 3000, "X84 lesen");
  const pos = gelesen.positionen.filter(p => p.oz && p.menge > 0);
  assert.equal(pos.length, 10000);
});

test("Preisspiegel 10.000 Zeilen × 5 Bieter", () => {
  const z = lv.knoten.filter(k => k.typ === "position").map(k => ({ key: k.id, oz: k.oz, kurztext: k.kurztext, menge: k.menge, einheit: k.einheit, budgetEp: 50, inSumme: k.art !== "bedarf" }));
  const v = { zeilen: z, bieter: [1, 2, 3, 4, 5].map(i => ({ id: `b${i}`, name: `B${i}`, status: "abgegeben", preise: Object.fromEntries(z.map((x, j) => [x.key, 40 + ((i * j) % 13)])), nachlass: i })) };
  const ps = zeit(() => preisspiegel(v), 2000, "preisspiegel");
  assert.equal(ps.zeilen.length, 10000);
  assert.equal(ps.bieter.filter(b => b.rang).length, 5);
});

test("Seitenweises Laden: alle Seiten parallel, Reihenfolge bleibt", async () => {
  const daten = Array.from({ length: 4321 }, (_, i) => ({ id: i }));
  let aufrufe = 0, gleichzeitig = 0, maxGleich = 0;
  const baue = mitZahl => ({
    range: async (von, bis) => {
      aufrufe++; gleichzeitig++; maxGleich = Math.max(maxGleich, gleichzeitig);
      await new Promise(r => setTimeout(r, 5));
      gleichzeitig--;
      return { data: daten.slice(von, bis + 1), error: null, count: mitZahl ? daten.length : null };
    },
  });
  const alle = await alleSeiten(baue, "x");
  assert.equal(alle.length, 4321);
  assert.deepEqual(alle.slice(SEITE - 1, SEITE + 1).map(x => x.id), [SEITE - 1, SEITE]);
  assert.equal(aufrufe, 5);
  assert.ok(maxGleich > 1, "Seiten laufen parallel");
  const fehler = await alleSeiten(() => ({ range: async () => ({ data: null, error: { message: "kaputt" } }) }), "LV nicht geladen").catch(e => e);
  assert.equal(fehler.nutzerText, "LV nicht geladen");
});
