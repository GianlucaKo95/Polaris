import { test } from "node:test";
import assert from "node:assert/strict";
import { einladen, portalLink, einladungText, abgabePruefen, abgabeBereinigen, abgabenUebernehmen, aufklaerungsBedarf, portalX83, neuesPortalToken, portalOffen } from "./bieterportal.js";
import { neueVergabe, neuerBieter, preisspiegel } from "./vergabe.js";

const zeilen = [
  { key: "a", oz: "01.0010", kurztext: "Mauerwerk KS 24 cm", menge: 100, einheit: "m²", budgetEp: 60 },
  { key: "b", oz: "01.0020", kurztext: "Sturz", menge: 10, einheit: "Stk", budgetEp: 40 },
  { key: "c", oz: "01.0030", kurztext: "Stundenlohn", menge: 5, einheit: "h", budgetEp: 50, inSumme: false },
];
const paket = () => ({ ...neueVergabe({ titel: "Mauerarbeiten", zeilen }), id: "v1", frist: "2099-01-31", bieter: [neuerBieter({ id: "b1", name: "Bau A" }), neuerBieter({ id: "b2", name: "Bau B" })] });

test("Token und Link", () => {
  const t = neuesPortalToken();
  assert.ok(t.length >= 43 && /^[\w-]+$/.test(t));
  assert.notEqual(t, neuesPortalToken());
  assert.equal(portalLink("abc", "https://x.de/"), "https://x.de/?bieter=abc");
});

test("Einladen setzt Token einmal und den Status", () => {
  const { v, token } = einladen(paket(), "b1", { jetzt: "2026-12-12T08:00:00Z" });
  assert.equal(v.status, "angefragt");
  assert.equal(v.bieter[0].status, "angefragt");
  assert.equal(v.bieter[0].portal.token, token);
  assert.equal(v.bieter[1].portal, undefined);
  const zweimal = einladen(v, "b1");
  assert.equal(zweimal.token, token);
  const m = einladungText(v, v.bieter[0], "https://x.de/?bieter=" + token, { projekt: { name: "Haus" }, firma: { name: "GU GmbH" } });
  assert.match(m.text, /bieter=/); assert.match(m.text, /31\.1\.2099|31\.01\.2099/); assert.match(m.betreff, /Haus – Mauerarbeiten/);
  assert.throws(() => einladen(paket(), "nix"));
});

test("Prüfung vor dem Absenden: Lücken, 0-€-Preise, Summe mit Nachlass; Bedarf zählt nicht", () => {
  const p = abgabePruefen(zeilen, { preise: { a: 55, c: 48 }, nachlass: 3 });
  assert.equal(p.brutto, 5500); assert.equal(p.netto, 5335);
  assert.deepEqual(p.fehlend, ["01.0020"]);
  assert.equal(p.warnungen.length, 1);
  assert.equal(abgabePruefen(zeilen, { preise: { a: 55, b: 0 } }).nullPreise.length, 1);
});

test("Bereinigen: nur bekannte Positionen, Zahlen, Grenzen; Absage ohne Preise", () => {
  const a = abgabeBereinigen(zeilen, { preise: { a: "55.555", x: 1, b: -3 }, hinweise: { b: " in a enthalten ", y: "z" }, nachlass: "150", skonto: "2,5", vorbehalte: "Gerüst bauseits" });
  assert.deepEqual(a.preise, { a: 55.56 }); assert.deepEqual(a.hinweise, { b: "in a enthalten" });
  assert.equal(a.nachlass, 100); assert.equal(a.skonto, 2.5);
  assert.deepEqual(abgabeBereinigen(zeilen, { preise: { a: 1 }, absage: true }).preise, {});
});

test("Abgaben übernehmen: nur neuere, Absage, Status des Pakets", () => {
  let v = einladen(einladen(paket(), "b1").v, "b2").v;
  const abgaben = [
    { bieter_id: "b1", abgegeben_am: "2026-12-12T09:00:00Z", abgabe: { preise: { a: 55, b: 38 }, hinweise: {}, nachlass: 2, skonto: 2, vorbehalte: "Gerüst bauseits\nWinterbau extra" } },
    { bieter_id: "b2", abgegeben_am: "2026-12-12T09:30:00Z", abgabe: { absage: true, preise: {}, bemerkung: "keine Kapazität" } },
  ];
  const r = abgabenUebernehmen(v, abgaben);
  assert.equal(r.neu, 2); v = r.v;
  assert.equal(v.status, "ausgewertet");
  assert.deepEqual(v.bieter[0].vorbehalte, ["Gerüst bauseits", "Winterbau extra"]);
  assert.equal(v.bieter[0].quelle, "portal"); assert.equal(v.bieter[0].eingang, "2026-12-12");
  assert.equal(v.bieter[1].status, "abgesagt");
  assert.equal(abgabenUebernehmen(v, abgaben).neu, 0, "dieselbe Abgabe nicht zweimal");
  const spaeter = abgabenUebernehmen(v, [{ ...abgaben[0], abgegeben_am: "2026-12-13T07:00:00Z", abgabe: { preise: { a: 54, b: 38 } } }]);
  assert.equal(spaeter.v.bieter[0].preise.a, 54);
  assert.equal(preisspiegel(spaeter.v).bieter.find(b => b.id === "b1").netto, 5780);
});

test("Aufklärung: fehlend, 0 €, Spekulation gegen Budget bei wenigen Angeboten", () => {
  const v = { ...paket(), bieter: [neuerBieter({ id: "b1", name: "Bau A", status: "abgegeben", preise: { a: 25, b: 0 }, vorbehalte: ["Gerüst bauseits"] })] };
  const r = aufklaerungsBedarf(v, "b1");
  assert.equal(r.spekulation.length, 1); assert.equal(r.spekulation[0].art, "Budget");
  assert.equal(r.nullPreise.length, 1);
  assert.equal(r.punkte.length, 3);
  const vollst = { ...v, bieter: [{ ...v.bieter[0], preise: { a: 58, b: 41 }, vorbehalte: [] }] };
  assert.equal(aufklaerungsBedarf(vollst, "b1").punkte.length, 0);
});

test("Portal offen nur vor der Frist und nicht nach der Vergabe", () => {
  const v = paket(), b = v.bieter[0];
  assert.ok(portalOffen(v, b, "2026-12-12"));
  assert.ok(!portalOffen({ ...v, frist: "2026-12-11" }, b, "2026-12-12"));
  assert.ok(!portalOffen({ ...v, status: "vergeben" }, b, "2026-12-12"));
  assert.ok(!portalOffen(v, { ...b, status: "abgesagt" }, "2026-12-12"));
});

test("LV als GAEB X83 aus den Portalzeilen", () => {
  const x = portalX83({ zeilen, projekt: { name: "Haus" }, vergabe: { titel: "Mauerarbeiten" } });
  assert.match(x, /DA83/); assert.match(x, /Mauerwerk KS 24 cm/); assert.doesNotMatch(x, /<UP>60/);
});
