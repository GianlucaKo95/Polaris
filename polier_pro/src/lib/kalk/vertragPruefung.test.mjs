import { test } from "node:test";
import assert from "node:assert/strict";
import { vertragRegeln, durchstellenRegeln, nachtragRegeln, kiAuswerten, vertragErgebnis, vertragKiPruefen, nachtragKiPruefen } from "./vertragPruefung.js";

const ids = l => l.map(x => x.id);

test("Hauptvertrag: unwirksame und belastende Klauseln", () => {
  const r = vertragRegeln({ vob: true, vertragsstrafeTag: 0.5, vertragsstrafeMax: 10, gewaehrleistungJahre: 10, sicherheitMaengel: 10, zahlungszielAbschlag: 45, payWhenPaid: true }, "an");
  assert.deepEqual(ids(r).sort(), ["gewaehr-lang", "pay-when-paid", "sicherheit-maengel", "strafe-max", "strafe-tag", "ziel-abschlag"].sort());
  assert.ok(r.find(x => x.id === "strafe-tag").empfehlung.includes("entfällt"));
  assert.deepEqual(vertragRegeln({ vob: true, vertragsstrafeTag: 0.2, vertragsstrafeMax: 5, gewaehrleistungJahre: 5, sicherheitMaengel: 5, zahlungszielAbschlag: 21, zahlungszielSchluss: 30 }, "an"), []);
  assert.deepEqual(ids(vertragRegeln({ vertragsstrafeTag: 0.2 }, "ag")), ["strafe-ohne-max"]);
  assert.equal(vertragRegeln({ zahlungszielSchluss: 90 }).find(x => x.id === "ziel-schluss").schwere, "hoch");
});

test("NU-Vertrag: Pflichten aus dem Hauptvertrag durchstellen", () => {
  const haupt = { vob: true, vertragsstrafeTag: 0.2, vertragsstrafeMax: 5, gewaehrleistungJahre: 10, sicherheitMaengel: 5, fertigstellung: "2027-06-30", zahlungszielAbschlag: 21 };
  const nu = { vob: false, gewaehrleistungJahre: 5, fertigstellung: "2027-07-15", zahlungszielAbschlag: 14, stoffpreisgleitung: true };
  assert.deepEqual(ids(durchstellenRegeln(nu, haupt)).sort(), ["ds-gewaehr", "ds-sicherheit", "ds-stoffpreis", "ds-strafe", "ds-termin", "ds-vob", "ds-ziel"].sort());
  assert.deepEqual(ids(durchstellenRegeln({ ...haupt, fertigstellung: "2027-06-15", zahlungszielAbschlag: 21, gewaehrleistungJahre: 10 }, haupt)), ["ds-gewaehr-start"]);
  const e = vertragErgebnis({ rolle: "ag", kennwerte: nu, haupt, kiBefunde: [{ id: "ki-0", schwere: "niedrig", thema: "x", text: "y", quelle: "ki" }] });
  assert.equal(e.befunde[0].schwere, "hoch");
  assert.equal(e.befunde.at(-1).id, "ki-0");
  assert.equal(e.anzahl.hoch, 3);
});

const auftrag = [{ id: "a1", typ: "position", oz: "01.0010", kurztext: "Dachabdichtung", einheit: "m²", menge: 1000, ep: 40 }];
test("Nachtrag: Ankündigung, Anordnung, Doppelung, 10-%-Schwelle, Preise", () => {
  const zus = nachtragRegeln({ grund: "zusaetzlich", begruendung: "" }, { knoten: [{ id: "k1", typ: "position", oz: "1", kurztext: "Dachabdichtung", einheit: "m²", menge: 50, ep: 0 }], auftrag });
  assert.deepEqual(ids(zus), ["ankuendigung", "ohne-preis", "begruendung", "doppelt-k1"]);
  const menge = nachtragRegeln({ grund: "menge", begruendung: "Mehrmenge laut Aufmaß", angemeldet_am: "2027-01-01" },
    { knoten: [{ id: "k1", typ: "position", oz: "1", kurztext: "Dachabdichtung", einheit: "m²", menge: 80, ep: 40 }, { id: "k2", typ: "position", oz: "2", kurztext: "Dachabdichtung", einheit: "m²", menge: 200, ep: 52 }],
      ansaetze: [{ knoten_id: "k1" }], auftrag });
  assert.ok(ids(menge).includes("unter10-k1"));
  assert.ok(ids(menge).includes("ep-k2"));
  assert.ok(ids(menge).includes("ohne-kalk"));
  const geaendert = nachtragRegeln({ grund: "geaendert", begruendung: "Der Auftraggeber hat mit Plan B den Aufbau geändert." }, { knoten: [{ id: "k1", typ: "position", kurztext: "Neu", einheit: "m²", menge: 5, ep: 10 }], ansaetze: [{ knoten_id: "k1" }], auftrag });
  assert.deepEqual(geaendert, []);
  assert.deepEqual(ids(nachtragRegeln({ grund: "geaendert", begruendung: "Mehrarbeit" }, { knoten: [{ id: "k1", typ: "position", menge: 1, ep: 5 }], ansaetze: [{ knoten_id: "k1" }] })), ["anordnung"]);
  assert.ok(nachtragRegeln({ grund: "zusaetzlich" }, { kw: { vob: false } })[0].text.includes("650b"));
  assert.deepEqual(ids(nachtragRegeln({ grund: "behinderung", begruendung: "Gerüst fehlte, Arbeit angeordnet" }, { knoten: [{ id: "k", typ: "position", menge: 1, ep: 1 }], ansaetze: [{ knoten_id: "k" }] })), ["behinderungsanzeige", "behinderung-nachweis"]);
});

test("KI-Antwort wird bereinigt", () => {
  const r = kiAuswerten({ kennwerte: { vob: true, vertragsstrafeTag: "0.3", fertigstellung: "30.06.2027", gewaehrleistungJahre: null, payWhenPaid: "ja" },
    klauseln: [{ thema: "Abnahme", schwere: "mittel", bewertung: "Nur förmlich", zitat: "x".repeat(400), fundstelle: "§ 8" }, { thema: "kaputt", schwere: "egal", bewertung: "y" }],
    leistungsluecken: ["Pos. 01.0030 fehlt"] });
  assert.deepEqual(r.kennwerte, { vob: true, vertragsstrafeTag: 0.3 });
  assert.equal(r.befunde.length, 2);
  assert.equal(r.befunde[0].zitat.length, 240);
  assert.equal(r.befunde[1].thema, "Leistungsumfang");
});

test("KI-Aufrufe geben Kontext mit und lesen das Werkzeug", async () => {
  let gesendet;
  const rufeKi = async (system, messages, tools) => { gesendet = { system, messages, tools };
    return { content: [{ type: "tool_use", name: tools[0].name, input: tools[0].name === "vertrag_pruefen" ? { kennwerte: { vob: false }, klauseln: [] } : { befunde: [{ thema: "Anordnung", schwere: "hoch", bewertung: "fehlt" }], begruendung: "Neu [Datum]" } }] }; };
  const v = await vertragKiPruefen({ rolle: "ag", anhang: null, text: "Vertrag …", rufeKi, dokumentInhalt: (a, t) => [{ type: "text", text: t }],
    haupt: { vertragsstrafeTag: 0.2 }, paket: { titel: "Abdichtung", zeilen: [{ oz: "01.0010", kurztext: "Dachabdichtung", menge: 100, einheit: "m²" }] } });
  assert.equal(v.kennwerte.vob, false);
  assert.match(gesendet.system, /Nachunternehmer/);
  assert.match(gesendet.messages[0].content.at(-1).text, /Vertragsstrafe je Werktag: 0.2[\s\S]*01.0010 Dachabdichtung/);
  const n = await nachtragKiPruefen({ n: { nummer: 1, titel: "T", grund: "geaendert" }, knoten: [], auftrag, kw: {}, gruendeLabel: {}, rufeKi });
  assert.equal(n.begruendung, "Neu [Datum]");
  assert.equal(n.befunde[0].schwere, "hoch");
});
