import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kapitelZerlegen, suchen, bloecke, inline, abschnittFinden, normalisieren, KAPITEL_JE_ROLLE } from "./hilfe.js";
import { SCHNELLSTART } from "../hilfe/schnellstart.js";

const md = readFileSync(new URL("../hilfe/handbuch.md", import.meta.url), "utf8");
const kapitel = kapitelZerlegen(md);

test("Handbuch zerfällt in Kapitel und Abschnitte", () => {
  assert.ok(kapitel.length >= 12);
  const app = kapitel.find(k => k.titel.startsWith("Baustellen-App"));
  assert.ok(app.abschnitte.some(a => a.titel === "Stempeln"));
  assert.ok(app.abschnitte.find(a => a.titel === "Stempeln").md.includes("Einstempeln"));
  assert.equal(new Set(kapitel.flatMap(k => [k.id, ...k.abschnitte.map(a => a.id)])).size, kapitel.reduce((s, k) => s + 1 + k.abschnitte.length, 0));
});

test("Suche findet Abschnitte auch ohne Umlaute und gewichtet Überschriften", () => {
  const t = suchen(kapitel, "aufmass");
  assert.ok(t.length > 0);
  assert.equal(t[0].titel, "Aufmaß");
  assert.ok(suchen(kapitel, "regiebericht unterschreiben").some(x => x.titel.startsWith("Regieberichte")));
  assert.deepEqual(suchen(kapitel, "x"), []);
  assert.equal(normalisieren("Größe Übermaß"), "groesse uebermass");
});

test("Blöcke: Listen, Checklisten, Tabellen, Bilder, Code", () => {
  const b = bloecke("Text eins\nweiter\n\n1. a\n2. b\n\n- [ ] offen\n- [x] fertig\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Bild](hilfe/x.png)\n\n```sql\nselect 1;\n```");
  assert.deepEqual(b.map(x => x.art), ["p", "ol", "check", "tabelle", "bild", "code"]);
  assert.deepEqual(b[0].zeilen, ["Text eins", "weiter"]);
  assert.deepEqual(b[3].zeilen, [["1", "2"]]);
  assert.equal(b[5].text, "select 1;");
});

test("Inline: fett, Code, Links und E-Mail", () => {
  assert.deepEqual(inline("**Fett:** und `code`").map(x => x.t), ["fett", "text", "code"]);
  const mail = inline("an <gk@koeven.de> schreiben").find(x => x.t === "link");
  assert.equal(mail.href, "mailto:gk@koeven.de");
});

test("Jeder Schnellstart-Verweis und jedes Rollenkapitel existiert im Handbuch", () => {
  for (const [rolle, s] of Object.entries(SCHNELLSTART)) {
    for (const schritt of s.schritte) {
      if (schritt.kapitel) assert.ok(abschnittFinden(kapitel, schritt.kapitel), `${rolle}: ${schritt.kapitel}`);
    }
  }
  for (const liste of Object.values(KAPITEL_JE_ROLLE)) {
    for (const titel of liste) assert.ok(kapitel.some(k => k.titel === titel), titel);
  }
});
