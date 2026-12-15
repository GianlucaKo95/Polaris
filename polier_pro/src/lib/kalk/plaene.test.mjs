import test from "node:test";
import assert from "node:assert/strict";
import {
  dateinameLesen, naechsterIndex, indexVergleich, dateiEinordnen, freigabeAenderungen, aktuellerStand,
  empfaengerAusVergaben, verteilerMatrix, verteilungJePlan, nachzuschicken, versandPruefen, versandText, dateiPfad, planlisteHtml,
} from "./plaene.js";

test("Dateinamen: Plannummer, Index, Titel, Art und Geschoss", () => {
  const f = n => { const r = dateinameLesen(n); return [r.nummer, r.index, r.titel, r.art, r.geschoss]; };
  assert.deepEqual(f("A-101_c_Grundriss EG.pdf"), ["A-101", "c", "Grundriss EG", "grundriss", "EG"]);
  assert.deepEqual(f("TWP-0123 Index B Decke über KG.pdf"), ["TWP-0123", "b", "Decke über KG", "tragwerk", "KG"]);
  assert.deepEqual(f("Grundriss 1.OG_A102_IdxC.pdf"), ["A102", "c", "Grundriss 1.OG", "grundriss", "1.OG"]);
  assert.deepEqual(f("Statik P12 Rev3.pdf"), ["P12", "3", "Statik", "tragwerk", ""]);
  assert.deepEqual(f("ARC_201-d Schnitt A-A.dwg"), ["ARC-201", "d", "Schnitt A-A", "schnitt", ""]);
  assert.deepEqual(f("Ansicht Nord.pdf").slice(0, 2), ["", ""]);
  assert.equal(dateinameLesen("Modell_Rohbau.ifc").art, "modell");
});

test("Index: Reihenfolge und nächster Index", () => {
  assert.ok(indexVergleich("a", "b") < 0);
  assert.ok(indexVergleich("z", "aa") < 0);
  assert.ok(indexVergleich("", "a") < 0);
  assert.ok(indexVergleich("2", "10") < 0);
  assert.equal(naechsterIndex(""), "a");
  assert.equal(naechsterIndex("c"), "d");
  assert.equal(naechsterIndex("Z"), "aa");
  assert.equal(naechsterIndex("3"), "4");
});

const plaene = [
  { id: "p1", nummer: "A-101", titel: "Grundriss EG", art: "grundriss" },
  { id: "p2", nummer: "A-102", titel: "Grundriss OG", art: "grundriss" },
];
const staende = [
  { id: "s1", plan_id: "p1", plan_index: "a", status: "ueberholt", datei_pfad: "x", created_at: "1" },
  { id: "s2", plan_id: "p1", plan_index: "b", status: "freigegeben", datei_pfad: "x", created_at: "2" },
  { id: "s3", plan_id: "p1", plan_index: "c", status: "vorabzug", datei_pfad: "x", created_at: "3" },
  { id: "s4", plan_id: "p2", plan_index: "", status: "freigegeben", datei_pfad: "x", created_at: "1" },
];

test("Einordnen: gleiche Nummer gibt neuen Stand, Index steigt, Warnung bei altem Index", () => {
  const a = dateiEinordnen(plaene, staende, { nummer: "a-101", index: "" });
  assert.equal(a.plan.id, "p1");
  assert.equal(a.index, "d");
  const b = dateiEinordnen(plaene, staende, { nummer: "A-101", index: "b" });
  assert.match(b.warnung, /nicht neuer/);
  assert.equal(b.index, "d");   // b gibt es schon
  const c = dateiEinordnen(plaene, staende, { nummer: "A-999", index: "" });
  assert.equal(c.plan, null);
  assert.equal(dateiEinordnen(plaene, staende, { nummer: "" }).warnung, "Keine Plannummer im Dateinamen erkannt.");
});

test("Gültiger Stand ist der jüngste freigegebene; Freigabe überholt ältere", () => {
  assert.equal(aktuellerStand(staende, "p1").id, "s2");
  const aend = freigabeAenderungen(staende, "s3", { jetzt: "T" });
  assert.deepEqual(aend, [{ id: "s3", status: "freigegeben", freigegeben_am: "T" }, { id: "s2", status: "ueberholt" }]);
});

test("Empfänger aus Vergaben: Beauftragte zuerst, Bieter ohne E-Mail nur wenn beauftragt", () => {
  const vergaben = [
    { id: "v1", titel: "Dach", status: "vergeben", vergeben_an: "b1", bieter: [{ id: "b1", name: "Dach GmbH", email: "" }, { id: "b2", name: "Billig KG", email: "b@k.de" }] },
    { id: "v2", titel: "Fassade", status: "angefragt", bieter: [{ id: "b3", name: "Ohne Mail" }, { id: "b4", name: "Billig KG", email: "B@k.de" }] },
  ];
  const e = empfaengerAusVergaben(vergaben);
  assert.deepEqual(e.map(x => x.name), ["Dach GmbH", "Billig KG"]);
  assert.equal(e[0].beauftragt, true);
  assert.equal(e[1].gewerk, "Dach, Fassade");
});

test("Verteiler: alter Index wird erkannt, Bestätigung bleibt bei erneutem Versand", () => {
  const versand = [
    { id: "x1", empfaenger: { name: "Dach GmbH", email: "d@g.de" }, staende: ["s1", "s4"], versendet_am: "2026-01-01", bestaetigt_am: "2026-01-02" },
    { id: "x2", empfaenger: { name: "Elektro", email: "e@l.de" }, staende: ["s2"], versendet_am: "2026-02-01" },
    { id: "x3", empfaenger: { name: "Dach GmbH", email: "D@G.de" }, staende: ["s4"], versendet_am: "2026-03-01" },
  ];
  const m = verteilerMatrix(plaene, staende, versand);
  assert.equal(m[0].empfaenger.name, "Dach GmbH");
  assert.equal(m[0].plaene.p1.veraltet, true);       // hat Index a, gültig ist b
  assert.equal(m[0].plaene.p2.bestaetigt_am, "2026-01-02");
  assert.equal(m[1].plaene.p1.veraltet, false);
  assert.deepEqual(verteilungJePlan(plaene, staende, versand), { p1: { erhalten: 1, bestaetigt: 0, veraltet: 1 }, p2: { erhalten: 1, bestaetigt: 1, veraltet: 0 } });
  assert.deepEqual(nachzuschicken(plaene, staende, versand), [{ empfaenger: { name: "Dach GmbH", email: "D@G.de" }, staende: ["s2"] }]);
});

test("Versand: Prüfung, Text mit Link und Dateipfad", () => {
  assert.deepEqual(versandPruefen(plaene, staende, ["s3", "s1"]), ["A-101 Index c ist noch nicht freigegeben (Vorabzug).", "A-101 Index a ist überholt."]);
  const { betreff, text } = versandText({ empfaenger: { name: "Herr Maier" }, staende: ["s2", "s4"], gueltig_bis: "2027-06-30T00:00:00Z" }, "https://x/?plaene=abc",
    { plaene, staende, projekt: { name: "Halle Nord" }, firma: { name: "Dachbau" } });
  assert.equal(betreff, "Planlieferung Halle Nord: 2 Pläne");
  assert.match(text, /A-101 Index b {2}Grundriss EG/);
  assert.match(text, /A-102 Index – {2}Grundriss OG/);
  assert.match(text, /https:\/\/x\/\?plaene=abc/);
  assert.match(text, /30\.6\.2027/);
  assert.equal(dateiPfad(7, "P", "L", "S", "Grundriß EG (Index c).pdf"), "7/P/L/S-Grundriss_EG_Index_c_.pdf");
  const h = planlisteHtml({ plaene, staende, versand: [{ id: "x", empfaenger: { name: "A & B" }, staende: ["s2"], versendet_am: "1" }], projekt: { name: "Halle" } });
  assert.match(h, /A &amp; B/);
  assert.match(h, /A-101 Index b: nicht bestätigt/);
});

test("Demo-Speicher: Plan, Stände, Freigabe, Versand, Löschschutz", async () => {
  const { lokalSpeicher } = await import("./speicherLokal.js");
  const sp = lokalSpeicher();
  const pr = await sp.projektAnlegen({ name: "Halle" });
  const plan = await sp.planSpeichern(pr.id, { nummer: " A-101 ", titel: "Grundriss EG" });
  assert.equal(plan.nummer, "A-101");
  await assert.rejects(sp.planSpeichern(pr.id, { nummer: "a-101" }), /gibt es in diesem Projekt schon/);
  const a = await sp.planstandAnlegen(pr.id, plan.id, { plan_index: "A", status: "freigegeben" });
  assert.equal(a.plan_index, "a");
  await assert.rejects(sp.planstandAnlegen(pr.id, plan.id, { plan_index: "a" }), /gibt es schon/);
  const b = await sp.planstandAnlegen(pr.id, plan.id, { plan_index: "b" });
  let d = await sp.plaeneLaden(pr.id);
  await sp.planstaendeAendern(freigabeAenderungen(d.staende, b.id));
  d = await sp.plaeneLaden(pr.id);
  assert.deepEqual(d.staende.map(s => [s.plan_index, s.status]), [["a", "ueberholt"], ["b", "freigegeben"]]);
  const v = await sp.planVersenden(pr.id, { empfaenger: { name: "Dach GmbH" }, staende: [b.id] });
  assert.ok(v.token.length >= 32);
  assert.equal(v.bestaetigt_am, null);
  await assert.rejects(sp.planstandLoeschen(b.id), /verschickt/);
  await assert.rejects(sp.planLoeschen(plan.id), /verschickt/);
  await sp.planstandLoeschen(a.id);
  assert.equal((await sp.plaeneLaden(pr.id)).staende.length, 1);
});
