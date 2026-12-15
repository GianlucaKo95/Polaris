// Prüft alle GAEB-Ausgaben gegen die offiziellen XSD-Schemas 3.3.
// Läuft nur mit GAEB_XSD=<Ordner mit DAxx_3.3.xsd> und installiertem xmllint.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { gaebX84Schreiben } from "./gaebX84.js";
import { gaebX31Schreiben } from "./gaebX31.js";
import { aufmassX31 } from "./kalk/abrechnung.js";
import { x84Schreiben } from "./kalk/gaeb33.js";

const xsd = process.env.GAEB_XSD;
let xmllint = false;
try { execFileSync("xmllint", ["--version"], { stdio: "ignore" }); xmllint = true; } catch { /* fehlt */ }
const skip = !xsd || !xmllint ? "GAEB_XSD nicht gesetzt oder xmllint fehlt" : false;

function gueltig(text, dp) {
  const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gaeb-")), `t.x${dp}`);
  fs.writeFileSync(datei, text);
  try { execFileSync("xmllint", ["--noout", "--schema", path.join(xsd, `DA${dp}_3.3.xsd`), datei], { stdio: "pipe" }); }
  catch (e) { assert.fail(`DA${dp} ungültig:\n${String(e.stderr).slice(0, 800)}`); }
}

const flach = [
  { bez: "── Dach / Abdichtung ──" },
  { bez: "Bitumenbahn & <Kante>", oz: "01.01.0010", einheit: "m2", menge: 100, ep: 30.125, langtext: "Langtext" },
  { bez: "[Bedarfsposition] Notablauf", oz: "01.01.0020", einheit: "Stück", menge: 2, ep: 80, art: "bedarf" },
  { bez: "Lose Position", oz: "01.0030", einheit: "psch", menge: 1, ep: 5 },
];
const knoten = [
  { id: "t", parent_id: null, sort: 1, typ: "titel", oz: "01", kurztext: "Dach", extra: {} },
  { id: "p", parent_id: "t", sort: 1, typ: "position", oz: "01.0010", art: "normal", kurztext: "Abdichtung", menge: 100, einheit: "m2", ep: 30, rabatt: 0, extra: {} },
  { id: "l", parent_id: null, sort: 2, typ: "position", oz: "0020", art: "normal", kurztext: "Lose", menge: 1, einheit: "psch", ep: 5, rabatt: 0, extra: {} },
];

test("Schema: Angebots-, Auftrags- und Aufforderungsdateien (X83/X84/X86)", { skip }, () => {
  for (const phase of [83, 84, 86]) gueltig(gaebX84Schreiben(flach, { projektTitel: "Ein Projekttitel mit mehr als zwanzig Zeichen", phase }).text, phase);
});

test("Schema: X84 aus eigenem und gemischtem LV", { skip }, () => {
  gueltig(x84Schreiben(knoten, {}, { bieter: { name: "Dachbau GmbH" } }).text, 84);
});

test("Schema: Mengenermittlung X31 (Leistungsstand und Aufmaß)", { skip }, () => {
  gueltig(gaebX31Schreiben({ auftrag: { titel: "Auftrag", positionen: [{ id: 1, bez: "── A ──" }, { id: 2, bez: "P", oz: "01.0010", einheit: "m", menge: 10, ep: 1 }] }, fortschritt: [{ position_id: 2, prozent: 50 }], projekt: { name: "Halle" }, bieter: { name: "Dachbau" } }).text, 31);
  const aufmass = [{ stand_id: "s", knoten_id: "p", menge: 40 }, { stand_id: "s", knoten_id: "l", menge: 1 }];
  gueltig(aufmassX31({ id: "s", bezeichnung: "Hauptauftrag" }, knoten, aufmass, { projekt: { name: "Halle" } }).text, 31);
});
