import { test } from "node:test";
import assert from "node:assert/strict";
import { nuStatus } from "./nachunternehmer.js";

test("Status aus Sicht des Nachunternehmers", () => {
  assert.equal(nuStatus({ status: "abgeschlossen" }).text, "Abgenommen");
  assert.equal(nuStatus({ status: "zur_pruefung" }).text, "Erledigt gemeldet, wird geprüft");
  assert.equal(nuStatus({ status: "offen", meldungen: [{ art: "erledigt" }] }).text, "Zurückgewiesen, bitte nachbessern");
  assert.equal(nuStatus({ status: "offen", faellig_am: "2020-01-01" }).text, "Überfällig");
  assert.equal(nuStatus({ status: "offen", meldungen: [{ art: "frage" }] }).text, "Offen");
});
