import { test } from "node:test";
import assert from "node:assert/strict";
import { checkliste, umschalten, zustandLesen, zustandSchreiben } from "./ersteSchritte.js";

const speicher = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("Administrator: Polaris erkennt eingerichtete Schritte selbst", () => {
  const leer = checkliste("administrator", {}, { erledigt: [] });
  assert.equal(leer.fertig, 0);
  const k = { eigeneFirma: { steuernummer: "123/456" }, kalkulationsgrundlagen: { mittellohn: { lohngruppen: [{ stundenlohn: 24 }] } },
    stammpositionen: [{ id: 1 }], projekte: [{ id: 1, archiviert: false }] };
  const c = checkliste("administrator", k, { erledigt: [] });
  assert.deepEqual(c.schritte.filter(x => x.erledigt).map(x => x.id), ["firma", "mittellohn", "stammpositionen", "baustelle"]);
  assert.equal(c.komplett, false);
  assert.equal(checkliste("administrator", k, { erledigt: ["nutzer"] }).komplett, true);
});

test("Nur archivierte Baustellen zählen nicht", () => {
  const c = checkliste("bauleiter", { projekte: [{ id: 1, archiviert: true }] }, { erledigt: [] });
  assert.equal(c.schritte.find(x => x.id === "baustellen").erledigt, false);
});

test("Abhaken, wieder lösen und je Person speichern", () => {
  const s = speicher();
  let z = zustandLesen("p1", s);
  z = umschalten(z, "stempeln");
  zustandSchreiben("p1", z, s);
  assert.deepEqual(zustandLesen("p1", s).erledigt, ["stempeln"]);
  assert.deepEqual(zustandLesen("p2", s).erledigt, []);
  assert.deepEqual(umschalten(z, "stempeln").erledigt, []);
  assert.equal(checkliste("facharbeiter", {}, z).schritte.find(x => x.id === "stempeln").erledigt, true);
});

test("Unbekannte Rolle bekommt den kürzesten Schnellstart", () => {
  assert.equal(checkliste("gast", {}, { erledigt: [] }).titel, "Schnellstart für Facharbeiter");
});
