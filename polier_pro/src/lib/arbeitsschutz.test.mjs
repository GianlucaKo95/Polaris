import test from "node:test";
import assert from "node:assert/strict";
import {
  plusMonate, gueltigBisVorschlag, qualiStand, personen, unterweisungAusVorlage, unterweisungsStand, taetigkeitAusVorlage, GB_VORLAGEN,
  gbPruefen, luecken, unterweisungHtml, gbHtml, neueTaetigkeit,
} from "./arbeitsschutz.js";

const kolonnen = [
  { projekt_id: 1, name: "Dach 1", vorarbeiter: "Kaya", mitarbeiter: [{ name: "Brandt" }, { name: " novak " }] },
  { projekt_id: 2, name: "Dach 2", vorarbeiter: "Weber", mitarbeiter: [{ name: "Novak" }] },
];

test("Datum: Monate addieren, Gültigkeit, Stand", () => {
  assert.equal(plusMonate("2025-01-31", 1), "2025-02-28");
  assert.equal(gueltigBisVorschlag("ersthelfer", "2025-03-10"), "2027-03-10");
  assert.equal(gueltigBisVorschlag("stapler", "2025-03-10"), null);
  assert.equal(qualiStand({ gueltig_bis: "2027-01-01" }, "2027-01-02"), "abgelaufen");
  assert.equal(qualiStand({ gueltig_bis: "2027-02-15" }, "2027-01-02"), "bald");
  assert.equal(qualiStand({ gueltig_bis: null }, "2027-01-02"), "ok");
});

test("Personen aus Kolonnen zusammengeführt", () => {
  const p = personen({ kolonnen, qualifikationen: [{ person: "Lutz" }] });
  assert.deepEqual(p.map(x => x.name), ["Brandt", "Kaya", "Lutz", "novak", "Weber"]);
  assert.deepEqual(p.find(x => x.schluessel === "novak").baustellen, ["1", "2"]);
});

test("Jährliche Unterweisung: nur unterschriebene, abgeschlossene zählen", () => {
  const u = [
    { ...unterweisungAusVorlage("allgemein"), datum: "2026-01-10", abgeschlossen: true, teilnehmer: [{ name: "Kaya", unterschrift: "data:image/png;base64,AA==" }, { name: "Brandt" }] },
    { ...unterweisungAusVorlage("absturz"), datum: "2026-06-01", abgeschlossen: true, teilnehmer: [{ name: "Brandt", unterschrift: "x" }] },
  ];
  const s = unterweisungsStand(personen({ kolonnen }), u, "2026-12-20");
  const je = Object.fromEntries(s.map(x => [x.name, [x.stand, x.faellig]]));
  assert.deepEqual(je.Kaya, ["bald", "2027-01-10"]);
  assert.deepEqual(je.Brandt, ["fehlt", null]);       // Absturz-Unterweisung ist nicht die jährliche
});

test("Gefährdungsbeurteilung: Vorlage, Prüfung nach STOP", () => {
  const t = taetigkeitAusVorlage(GB_VORLAGEN[0]);
  assert.equal(t.gefaehrdungen[0].massnahmen.length, 3);
  const nurPsa = { taetigkeiten: [{ ...neueTaetigkeit("x"), gefaehrdungen: [{ gefaehrdung: "Absturz", risiko: "hoch", massnahmen: [{ art: "P", text: "Gurt" }] }, { gefaehrdung: "Lärm", massnahmen: [] }] }] };
  const p = gbPruefen(nurPsa);
  assert.match(p.hinweise[0], /STOP-Prinzip/);
  assert.match(p.hinweise[1], /keine Maßnahme/);
  assert.equal(p.offen, 1);
  assert.deepEqual(gbPruefen({ taetigkeiten: [] }).hinweise, ["Noch keine Tätigkeiten erfasst."]);
});

test("Lücken: Quali, Unterweisung, Ersthelfer, Gefährdungsbeurteilung, offene Maßnahmen", () => {
  const baustellen = [{ id: 1, name: "Halle" }, { id: 2, name: "Schule" }, { id: 3, name: "leer" }];
  const qualifikationen = [{ person: "Kaya", art: "ersthelfer", gueltig_bis: "2027-06-01" }, { person: "Weber", art: "ersthelfer", gueltig_bis: "2026-11-30" }];
  const gefaehrdungen = [{ projekt_id: 1, status: "freigegeben", taetigkeiten: [taetigkeitAusVorlage(GB_VORLAGEN[5])] }, { projekt_id: 2, status: "entwurf", taetigkeiten: [] }];
  const l = luecken({ baustellen, kolonnen, qualifikationen, unterweisungen: [], gefaehrdungen, heute: "2026-12-20" });
  const text = l.map(x => `${x.wer}: ${x.text}`);
  assert.ok(text.includes("Weber: Ersthelfer abgelaufen am 30.11.2026"));
  assert.ok(text.includes("Schule: kein Ersthelfer mit gültigem Nachweis in den Kolonnen"));
  assert.ok(!text.some(t => t.startsWith("Halle: kein Ersthelfer")));
  assert.ok(text.includes("Schule: Gefährdungsbeurteilung noch nicht freigegeben"));
  assert.ok(text.includes("Halle: 2 Maßnahmen aus der Gefährdungsbeurteilung offen"));
  assert.ok(text.includes("Kaya: keine jährliche Unterweisung erfasst"));
  assert.ok(!text.some(t => t.startsWith("leer:")));
});

test("Nachweise: Unterschrift nur als Bild, Texte maskiert", () => {
  const h = unterweisungHtml({ thema: "A & B", datum: "2026-12-01", punkte: ["<x>"], teilnehmer: [{ name: "K", unterschrift: "data:image/png;base64,AAAA" }, { name: "E", unterschrift: "javascript:alert(1)" }] });
  assert.match(h, /A &amp; B/); assert.match(h, /&lt;x&gt;/);
  assert.match(h, /src="data:image\/png;base64,AAAA"/);
  assert.doesNotMatch(h, /javascript/);
  assert.match(gbHtml({ taetigkeiten: [taetigkeitAusVorlage(GB_VORLAGEN[1])], status: "entwurf" }, { baustelle: "Halle" }), /Schweißen von Bitumenbahnen/);
});
