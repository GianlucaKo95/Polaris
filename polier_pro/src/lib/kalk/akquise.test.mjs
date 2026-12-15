import { test } from "node:test";
import assert from "node:assert/strict";
import { bewertung, ausgang, pipeline, auswertung, naechsterTermin, preisabstand, statusFuerAusgang, istOffen } from "./akquise.js";

test("Go/No-Go: Punkte, Empfehlung, K.-o. bei einer 1", () => {
  assert.equal(bewertung({}), null);
  assert.deepEqual(bewertung({ gewerk: 5, kapazitaet: 4, marge: 4, auftraggeber: 4, risiko: 4, chance: 3 }), { punkte: 80, empfehlung: "ja", kritisch: [], vollstaendig: true });
  const b = bewertung({ gewerk: 5, kapazitaet: 1, marge: 5, auftraggeber: 5, risiko: 5, chance: 5 });
  assert.equal(b.punkte, 87);
  assert.equal(b.empfehlung, "pruefen");
  assert.deepEqual(b.kritisch, ["Kapazität im Ausführungszeitraum"]);
  assert.equal(bewertung({ gewerk: 2, marge: 2 }).empfehlung, "nein");
});

test("Ausgang und Status", () => {
  assert.equal(ausgang({ status: "auftrag" }), "gewonnen");
  assert.equal(ausgang({ status: "verloren" }), "verloren");
  assert.equal(ausgang({ status: "anfrage", akquise: { entscheidung: "nicht_bieten" } }), "nicht_abgegeben");
  assert.equal(ausgang({ status: "verloren", akquise: { ergebnis: { ausgang: "aufgehoben" } } }), "aufgehoben");
  assert.equal(statusFuerAusgang("gewonnen"), "auftrag");
  assert.equal(statusFuerAusgang("nicht_abgegeben"), "verloren");
  assert.equal(istOffen({ status: "abgegeben" }), true);
  assert.equal(istOffen({ status: "anfrage", akquise: { entscheidung: "nicht_bieten" } }), false);
});

test("Pipeline: gewichtetes Volumen, nächster Termin, überfällig", () => {
  const ps = [
    { id: 1, status: "anfrage", summe: 0, abgabe_am: "2026-12-20", akquise: { volumen: 100000, bieterfragen_bis: "2026-12-17" } },
    { id: 2, status: "abgegeben", summe: 50000, abgabe_am: "2026-12-01", akquise: { wahrscheinlichkeit: 50, bindefrist_bis: "2026-12-10" } },
    { id: 3, status: "in_bearbeitung", summe: 20000, abgabe_am: "2026-12-14" },
    { id: 4, status: "auftrag", summe: 999999 },
  ];
  const pl = pipeline(ps, "2026-12-15");
  assert.equal(pl.zeilen.length, 3);
  assert.equal(pl.volumen, 170000);
  assert.equal(pl.gewichtet, 10000 + 25000 + 4000);
  assert.deepEqual(naechsterTermin(ps[0], "2026-12-15"), { art: "bieterfragen_bis", label: "Bieterfragen bis", datum: "2026-12-17", rest: 2 });
  assert.equal(naechsterTermin(ps[1], "2026-12-15"), null); // Bindefrist vorbei
  assert.deepEqual(pl.abgabeUeberfaellig.map(z => z.p.id), [3]);
  assert.deepEqual(pl.ohneEntscheidung.map(z => z.p.id), [2]);
});

test("Auswertung: Quote nur über abgegebene, Gründe, Preisabstand mit Hinweis", () => {
  const v = (id, a, extra = {}) => ({ id, status: a === "gewonnen" ? "auftrag" : "verloren", auftraggeber: extra.ag || "Stadt Duisburg", summe: extra.summe ?? 100000, updated_at: "2026-10-01T00:00:00Z", akquise: { quelle: extra.quelle || "oeffentlich", ergebnis: { ausgang: a, grund: extra.grund, bester_preis: extra.bester, am: extra.am } } });
  const ps = [
    v(1, "gewonnen", { grund: "preis", ag: "Logistik Nord" }),
    v(2, "verloren", { grund: "preis", bester: 90000 }),
    v(3, "verloren", { grund: "preis", bester: 92000 }),
    v(4, "verloren", { grund: "termin", bester: 95000 }),
    v(5, "nicht_abgegeben", { grund: "kapazitaet" }),
    v(6, "aufgehoben"),
    v(7, "gewonnen", { am: "2025-01-10" }),
    { id: 8, status: "anfrage", summe: 5000 },
  ];
  const a = auswertung(ps, { von: "2026-01-01" });
  assert.equal(a.angebote, 4);
  assert.equal(a.gewonnen, 1);
  assert.equal(a.quote, 0.25);
  assert.equal(a.nichtAbgegeben, 1);
  assert.equal(a.aufgehoben, 1);
  assert.deepEqual(a.gruendeVerloren.map(g => [g.grund, g.anzahl]), [["preis", 2], ["termin", 1]]);
  assert.equal(Math.round(preisabstand(ps[1]) * 1000) / 1000, 0.111);
  assert.equal(Math.round(a.preisabstand.median * 1000) / 1000, 0.087);
  assert.match(a.hinweis, /8,7|8.7 %/);
  assert.deepEqual(a.nachAuftraggeber.map(g => [g.name, g.angebote, g.gewonnen]), [["Stadt Duisburg", 3, 0], ["Logistik Nord", 1, 1]]);
  assert.equal(auswertung(ps).gewonnen, 2);
});
