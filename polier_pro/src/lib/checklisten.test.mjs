import { test } from "node:test";
import assert from "node:assert/strict";
import { POLARIS_VORLAGEN, ROLLEN_AUSFUELLEN, vorlagePruefen, fehlendePflicht, maengelAusNein, fortschritt,
  felderAusKi, vorlageFuerRolle, checklisteHtml, istBeantwortet } from "./checklisten.js";

const rollen = ROLLEN_AUSFUELLEN.map(([r]) => r);

test("Polaris-Vorlagen sind gültig und haben eindeutige Feld-IDs", () => {
  for (const v of POLARIS_VORLAGEN) {
    assert.deepEqual(vorlagePruefen({ ...v, rollen }), [], v.name);
    assert.equal(new Set(v.felder.map(f => f.id)).size, v.felder.length, v.name);
  }
});

test("Pflichtfelder, Fortschritt und Mängel aus „Nein“", () => {
  const felder = [
    { id: "a", typ: "ueberschrift", label: "Teil 1" },
    { id: "b", typ: "janein", label: "Nähte geprüft", pflicht: true, mangel_bei_nein: true },
    { id: "c", typ: "janein", label: "Gereinigt", pflicht: true, mangel_bei_nein: false },
    { id: "d", typ: "zahl", label: "Höhe", pflicht: true, einheit: "cm" },
    { id: "e", typ: "foto", label: "Fotos", pflicht: false },
  ];
  const antworten = { b: { wert: "nein", bemerkung: "Naht offen", fotos: ["x"] }, c: { wert: "nein" }, d: "abc" };
  assert.deepEqual(fehlendePflicht(felder, antworten).map(f => f.id), ["d"]);
  assert.deepEqual(fortschritt(felder, antworten), { beantwortet: 2, gesamt: 4 });
  assert.deepEqual(maengelAusNein(felder, antworten), [{ feldId: "b", titel: "Nähte geprüft", bemerkung: "Naht offen", fotos: ["x"] }]);
  assert.ok(istBeantwortet({ typ: "zahl" }, "12,5"));
});

test("Vorlage prüfen meldet fehlende Angaben", () => {
  const f = vorlagePruefen({ name: "", felder: [{ typ: "auswahl", label: "", optionen: ["a"] }], rollen: [] });
  assert.equal(f.length, 4);
});

test("KI-Felder werden bereinigt", () => {
  const f = felderAusKi([{ typ: "janein", label: "Gerüst frei", mangel_bei_nein: true }, { typ: "quatsch", label: "Wird Ja/Nein" },
    { typ: "auswahl", label: "Klasse", optionen: ["C25/30"] }, { typ: "zahl", label: "Temperatur", einheit: "°C" }, { label: "" }]);
  assert.deepEqual(f.map(x => [x.typ, x.label]), [["janein", "Gerüst frei"], ["janein", "Wird Ja/Nein"], ["zahl", "Temperatur"]]);
  assert.equal(f[0].mangel_bei_nein, true);
});

test("Rollen und PDF", () => {
  assert.ok(vorlageFuerRolle({ rollen: ["polier"] }, "polier"));
  assert.ok(!vorlageFuerRolle({ rollen: ["polier"] }, "facharbeiter"));
  assert.ok(!vorlageFuerRolle({ rollen: ["polier"], aktiv: false }, "polier"));
  const html = checklisteHtml({ vorlage_name: "Test <b>", felder: [{ id: "a", typ: "janein", label: "X" }], antworten: { a: { wert: "nein" } }, status: "entwurf" }, { name: "Bau" }, { name: "Firma" });
  assert.match(html, /Test &lt;b&gt;/);
  assert.match(html, /class="nein">Nein/);
});

test("Checklisten im Bautagebuch", async () => {
  const { checklistenJeTag, checklisteZeile } = await import("./checklisten.js");
  const felder = [{ id: "a", typ: "janein", label: "A" }, { id: "b", typ: "janein", label: "B" }];
  const c = { id: 1, status: "abgeschlossen", abgeschlossen_am: "2026-12-23T10:15:00", vorlage_name: "Dachabnahme", abschnitt: "Achse A", ausgefuellt_name: "Luca",
    felder, antworten: { a: { wert: "ja" }, b: { wert: "nein" } }, maengel: [9] };
  const m = checklistenJeTag([c, { ...c, id: 2, status: "entwurf" }]);
  assert.deepEqual([...m.keys()], ["2026-12-23"]);
  assert.equal(m.get("2026-12-23").length, 1);
  assert.equal(checklisteZeile(c), "Dachabnahme (Achse A), Luca, 10:15 Uhr: 2 Prüfpunkte, 1 × Nein, 1 Mangel angelegt");
});
