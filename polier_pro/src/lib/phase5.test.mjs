import { test } from "node:test";
import assert from "node:assert/strict";
import { differenz } from "./planVergleich.js";
import { naechstesProtokoll, protokollPruefen, neueAufgabenPunkte, protokollHtml } from "./besprechungen.js";
import { berichtModell, berichtHtml, aufgabenFiltern, STANDARD_FILTER } from "./berichte.js";

test("Planvergleich färbt entfallene und neue Linien", () => {
  const px = (r, g, b) => [r, g, b, 255];
  const a = new Uint8ClampedArray([...px(0, 0, 0), ...px(0, 0, 0), ...px(255, 255, 255), ...px(255, 255, 255)]);
  const b = new Uint8ClampedArray([...px(0, 0, 0), ...px(255, 255, 255), ...px(0, 0, 0), ...px(255, 255, 255)]);
  const r = differenz(a, b, 2, 2);
  assert.deepEqual([...r.daten.slice(0, 4)], [120, 124, 132, 255]);
  assert.deepEqual([...r.daten.slice(4, 8)], [217, 45, 32, 255]);
  assert.deepEqual([...r.daten.slice(8, 12)], [3, 152, 85, 255]);
  assert.deepEqual([...r.daten.slice(12, 16)], [255, 255, 255, 255]);
  assert.equal(r.entfallen, 1); assert.equal(r.neu, 1);
});

test("Nächstes Protokoll übernimmt Teilnehmer und offene Aufgaben", () => {
  const vorige = { nummer: 3, titel: "Baubesprechung", ort: "Container", teilnehmer: [{ name: "A", anwesend: false }],
    punkte: [{ id: "x", art: "aufgabe", text: "Gerüst", aufgabe_id: 1 }, { id: "y", art: "aufgabe", text: "Attika", aufgabe_id: 2 },
      { id: "z", art: "info", text: "Wetter" }, { id: "w", art: "aufgabe", text: "Ohne Aufgabe" }] };
  const n = naechstesProtokoll(vorige, new Map([[1, "abgeschlossen"], [2, "offen"]]));
  assert.equal(n.nummer, 4);
  assert.deepEqual(n.punkte.map(p => p.text), ["Attika", "Ohne Aufgabe"]);
  assert.equal(n.punkte[0].aus_nummer, 3);
  assert.equal(n.teilnehmer[0].anwesend, true);
  assert.equal(naechstesProtokoll(null).nummer, 1);
});

test("Protokoll prüfen und neue Aufgaben", () => {
  const b = { datum: "2026-12-23", punkte: [{ id: "a", art: "aufgabe", text: "Tun", verantwortlich: "" }, { id: "b", art: "aufgabe", text: "Tun", nu_zugang_id: "n", aufgabe_id: 5 }] };
  assert.deepEqual(protokollPruefen(b), ["Punkt 1: Wer ist verantwortlich?"]);
  assert.deepEqual(neueAufgabenPunkte(b).map(p => p.id), ["a"]);
  assert.match(protokollHtml({ ...b, titel: "BB", nummer: 2, teilnehmer: [] }, { name: "P" }, {}, new Map([["n", "Schulte GmbH"]])), /Schulte GmbH/);
});

test("Berichte aus den Baustellendaten", () => {
  const aufgaben = [
    { id: 1, titel: "Riss", ist_mangel: true, status: "offen", faellig_am: "2026-12-01", created_at: "2026-11-20", zustaendig: "Kolonne 1", fotos: ["data:image/png;base64,AA"] },
    { id: 2, titel: "Fertig", ist_mangel: true, status: "abgeschlossen", created_at: "2026-11-21" },
    { id: 3, titel: "Aufgabe", ist_mangel: false, status: "offen", created_at: "2026-11-22" },
  ];
  assert.deepEqual(aufgabenFiltern(aufgaben, STANDARD_FILTER).map(a => a.id), [1]);
  const m = berichtModell("maengel", { projekt: { name: "Bau" }, aufgaben, filter: STANDARD_FILTER, heute: "2026-12-23" });
  assert.match(m.abschnitte[0].absaetze[0], /1 Mangel, offen, davon 1 überfällig/);
  assert.equal(m.abschnitte[0].tabelle.zeilen[0][4], "01.12.2026 (überfällig)");
  const s = berichtModell("status", { projekt: { name: "Bau" }, aufgaben, berichte: [{ datum: "2026-12-22", taetigkeit: "Dämmung" }], heute: "2026-12-23" });
  assert.equal(s.abschnitte[0].tabelle.zeilen[0][1], "1 von 3 (33 %)");
  const f = berichtModell("fotos", { projekt: {}, aufgaben, berichte: [{ datum: "2026-12-22", bilder: ["https://x/y.jpg"], taetigkeit: "Dach" }], filter: { von: "2026-12-01" } });
  assert.equal(f.abschnitte.length, 2);
  const ab = berichtModell("abnahme", { projekt: { name: "Bau" }, aufgaben });
  assert.match(berichtHtml(ab, { name: "Firma" }), /Offene Mängel \(1\)/);
});
