import test from "node:test";
import assert from "node:assert/strict";
import {
  bestellungAusVergabe, summen, geliefert, offeneMengen, lieferstand, neueLieferung, status, ueberfaellig, rechnungAusLieferungen,
  rechnungAusERechnung, rechnungPruefen, rechnungFreigeben, eingangsrechnungAus, uebersicht, bestellText, bestellungHtml, pruefText, neueBestellung,
  kostenAusBestellungen, fuerBaustelle, wareneingangLieferung,
} from "./bestellung.js";

const vergabe = {
  id: "v1", titel: "Dämmung und Bahnen", status: "vergeben", vergeben_an: "b2", art: "lieferant",
  zeilen: [
    { key: "xps", kurztext: "XPS 200 mm", menge: 500, einheit: "m2", inSumme: true },
    { key: "bahn", kurztext: "Bitumenbahn Oberlage", menge: 60, einheit: "Rolle", inSumme: true },
    { key: "opt", kurztext: "Wahlweise", menge: 10, einheit: "St", inSumme: false },
  ],
  bieter: [{ id: "b1", name: "Andere", preise: { xps: 1, bahn: 1 } },
    { id: "b2", name: "Baustoff Nord GmbH", email: "auftrag@bn.de", preise: { xps: 24.5, bahn: 61 }, nachlass: 2, skonto: 3 }],
};

const b0 = () => ({ ...bestellungAusVergabe(vergabe), nummer: 3, bestellt_am: "2027-01-10", liefertermin: "2027-01-20" });

test("Bestellung aus der Vergabe mit Preisen und Nachlass des Auftragnehmers", () => {
  const b = bestellungAusVergabe(vergabe);
  assert.equal(b.lieferant.name, "Baustoff Nord GmbH");
  assert.deepEqual(b.positionen.map(p => [p.key, p.menge, p.ep]), [["xps", 500, 24.5], ["bahn", 60, 61]]);
  assert.deepEqual(summen(b), { positionen: 15910, nachlass: 318.2, netto: 15591.8 });
  assert.throws(() => bestellungAusVergabe({ ...vergabe, status: "ausgewertet" }), /noch nicht vergeben/);
});

test("Lieferungen: Teillieferung, offene Mengen, Status, überfällig", () => {
  let b = b0();
  assert.equal(status(b), "bestellt");
  assert.equal(status({ ...b, bestellt_am: null }), "entwurf");
  b = { ...b, lieferungen: [{ id: "l1", datum: "2027-01-15", lieferschein: "LS-77", mengen: { xps: 300, bahn: 60 } }] };
  assert.deepEqual(offeneMengen(b), { xps: 200, bahn: 0 });
  assert.equal(status(b), "teilgeliefert");
  assert.equal(ueberfaellig(b, "2027-01-21"), true);
  assert.equal(ueberfaellig(b, "2027-01-19"), false);
  assert.deepEqual(neueLieferung(b).mengen, { xps: 200, bahn: 0 });
  b.lieferungen.push({ id: "l2", mengen: { xps: 210 } });
  assert.equal(geliefert(b).get("xps"), 510);
  assert.deepEqual(lieferstand(b).ueber, ["xps"]);
  assert.equal(status(b), "geliefert");
});

test("Rechnungsprüfung: Menge über Lieferung, Preis über Bestellung, nicht bestellt, Kopfsumme", () => {
  const b = { ...b0(), lieferungen: [{ id: "l1", mengen: { xps: 300, bahn: 60 } }] };
  const r = { id: "r1", nummer: "RE-1", datum: "2027-01-31", netto: 11218.9, ust_satz: 19, positionen: [
    { key: "xps", menge: 320, ep: 24.01 },          // 20 m² mehr als geliefert, Preis = 24,50 × 0,98 = 24,01
    { key: "bahn", menge: 60, ep: 61.5 },           // Preis über 59,78
    { key: null, text: "Frachtpauschale", menge: 1, ep: 85 },
  ] };
  const p = rechnungPruefen(b, r);
  const xps = p.zeilen.find(z => z.key === "xps"), bahn = p.zeilen.find(z => z.key === "bahn");
  assert.deepEqual(xps.abweichungen, ["20 m2 mehr als geliefert"]);
  assert.equal(xps.anerkannt, 7203);                // 300 × 24,01
  assert.equal(bahn.epSoll, 59.78);
  assert.match(bahn.abweichungen[0], /^Preis 61,50 statt 59,78/);
  assert.equal(bahn.anerkannt, 3586.8);             // 60 × 59,78
  assert.deepEqual(p.zeilen.find(z => !z.key).abweichungen, ["nicht bestellt"]);
  assert.equal(p.gefordert, 11218.9);               // 7683,20 + 3690 + 85 = 11458,20 ≠ Kopf → Hinweis
  assert.match(p.hinweise[0], /passt nicht zur Summe/);
  assert.equal(p.anerkannt, 10789.8);
  assert.equal(p.kuerzung, 429.1);
  assert.equal(p.stimmt, false);
});

test("Saubere Rechnung stimmt; zweite Rechnung über dieselbe Menge wird erkannt", () => {
  let b = { ...b0(), lieferungen: [{ id: "l1", mengen: { xps: 500, bahn: 60 } }] };
  const r1 = rechnungAusLieferungen(b, { nummer: "RE-1" });
  assert.equal(r1.netto, 15591.8);
  const p1 = rechnungPruefen(b, r1);
  assert.equal(p1.stimmt, true);
  b = rechnungFreigeben({ ...b, rechnungen: [r1] }, r1.id, { jetzt: "T" });
  assert.equal(b.rechnungen[0].status, "freigegeben");
  assert.equal(b.rechnungen[0].kuerzung, 0);
  assert.equal(status(b), "abgerechnet");
  const r2 = { id: "r2", nummer: "re-1", netto: 735, positionen: [{ key: "xps", menge: 30, ep: 24.5 }] };
  const p2 = rechnungPruefen({ ...b, rechnungen: [...b.rechnungen, r2] }, r2);
  assert.deepEqual(p2.zeilen[0].abweichungen, ["schon vollständig berechnet", "Preis 24,50 statt 24,01"]);
  assert.equal(p2.anerkannt, 0);
  assert.ok(p2.hinweise.some(h => /schon erfasst/.test(h)));
  assert.equal(rechnungAusLieferungen(b).positionen.length, 0);
});

test("E-Rechnung: Zuordnung über Artikelnummer und Text", () => {
  const b = { ...b0(), positionen: [{ key: "xps", artikelnummer: "4711-200", text: "XPS Dämmplatte 200 mm", menge: 500, einheit: "m2", ep: 24.5 },
    { key: "bahn", artikelnummer: "", text: "Bitumen Oberlagsbahn beschiefert", menge: 60, einheit: "Rolle", ep: 61 }] };
  const e = { nummer: "R-9", datum: "2027-02-01", summen: { netto: 100, brutto: 119 }, steuern: [{ satz: 19 }], positionen: [
    { artikel: "4711 200", text: "Dämmplatte", menge: 10, ep: 5, einheit: "m2" },
    { artikel: "99", text: "Oberlagsbahn Bitumen beschiefert grau", menge: 1, ep: 50 },
    { artikel: "x", text: "Palettenpfand", menge: 2, ep: 0 },
  ] };
  const r = rechnungAusERechnung(b, e);
  assert.deepEqual(r.positionen.map(p => p.key), ["xps", "bahn", null]);
  assert.equal(r.nummer, "R-9"); assert.equal(r.ust_satz, 19); assert.equal(r.quelle, "e-rechnung");
});

test("Eingangsrechnung für die Finanzen, Übersicht, Texte", () => {
  const b = { ...b0(), lieferungen: [{ id: "l1", mengen: { xps: 100 } }], rechnungen: [{ id: "r", nummer: "RE-5", datum: "2027-02-01", netto: 2500, ust_satz: 19, status: "freigegeben", anerkannt: 2401, kuerzung: 99, positionen: [] }] };
  const e = eingangsrechnungAus(b, b.rechnungen[0], { baustelleId: 7 });
  assert.deepEqual([e.projekt_id, e.lieferant, e.netto, e.brutto, e.skonto_prozent], [7, "Baustoff Nord GmbH", 2401, 2857.19, 3]);
  assert.match(e.notiz, /B-003.*gekürzt um 99,00 €/);
  const u = uebersicht([b, { ...neueBestellung(), rechnungen: [{ status: "offen", positionen: [] }] }], "2027-01-25");
  assert.deepEqual(u, { offenBestellt: 13190.8, ueberfaellig: 1, zuPruefen: 1, gekuerzt: 99 });   // 400 × 24,01 + 60 × 59,78
  const t = bestellText(b, { projekt: { name: "Halle Nord" }, firma: { name: "Dachbau" } });
  assert.equal(t.betreff, "Bestellung B-003 – Halle Nord");
  assert.match(t.text, /- 500 m2 XPS 200 mm à 24,50 €/);
  assert.match(bestellungHtml({ ...b, lieferant: { name: "A & B" } }), /A &amp; B/);
  const r = { id: "q", nummer: "RE-6", datum: "2027-02-02", netto: 3000, positionen: [{ key: "xps", menge: 120, ep: 25 }] };
  assert.match(pruefText(b, r, rechnungPruefen(b, r)).text, /20 m2 mehr als geliefert/);
});

test("Gekürzte Menge darf nach der Restlieferung noch berechnet werden", () => {
  let b = { ...b0(), lieferungen: [{ id: "l1", mengen: { xps: 300 } }] };
  const r1 = { id: "r1", nummer: "RE-1", netto: 7683.2, positionen: [{ key: "xps", menge: 320, ep: 24.01 }] };
  b = rechnungFreigeben({ ...b, rechnungen: [r1] }, "r1");
  assert.equal(b.rechnungen[0].positionen[0].anerkannt_menge, 300);
  assert.equal(b.rechnungen[0].kuerzung, 480.2);
  b = { ...b, lieferungen: [...b.lieferungen, { id: "l2", mengen: { xps: 200 } }] };
  const r2 = { id: "r2", nummer: "RE-2", netto: 4802, positionen: [{ key: "xps", menge: 200, ep: 24.01 }] };
  const p = rechnungPruefen({ ...b, rechnungen: [...b.rechnungen, r2] }, r2);
  assert.equal(p.stimmt, true);
  assert.equal(p.anerkannt, 4802);
});

test("Ist-Kosten aus freigegebenen Rechnungen nach Kostenart, ohne Nachunternehmer", () => {
  const b = { ...b0(), positionen: [{ key: "xps", menge: 500, ep: 24.5, kostenart: "material" }, { key: "kran", menge: 2, ep: 500, kostenart: "geraet" }], nachlass: 0,
    rechnungen: [
      { id: "r1", status: "freigegeben", datum: "2027-01-31", netto: 3450, anerkannt: 3350, positionen: [{ key: "xps", menge: 100, anerkannt_menge: 100, ep: 24.5 }, { key: "kran", menge: 2, anerkannt_menge: 2, ep: 500 }] },
      { id: "r2", status: "offen", datum: "2027-01-31", netto: 999, positionen: [{ key: "xps", menge: 1, ep: 1 }] },
      { id: "r3", status: "freigegeben", datum: "2027-02-28", netto: 245, anerkannt: 245, positionen: [{ key: "xps", menge: 10, anerkannt_menge: 10, ep: 24.5 }] },
    ] };
  // 3350 im Verhältnis 2450 : 1000 verteilt
  assert.deepEqual(kostenAusBestellungen([b], { bis: "2027-01-31" }), { material: 2378.99, geraet: 971.01, sonstiges: 0, rechnungen: 1 });
  assert.equal(kostenAusBestellungen([b]).material, 2623.99);
  const nu = { ...b, positionen: b.positionen.map(p => ({ ...p, kostenart: "fremd" })) };
  assert.equal(kostenAusBestellungen([nu]), null);
  assert.equal(kostenAusBestellungen([{ ...b, storniert: true }]), null);
  assert.equal(bestellungAusVergabe(vergabe).positionen[0].kostenart, "material");
});

test("Wareneingang: Baustelle sieht keine Preise; Meldung wird geprüft", () => {
  const b = b0();
  const f = fuerBaustelle(b);
  assert.equal(JSON.stringify(f).includes("24.5"), false);
  assert.deepEqual(f.positionen.map(p => [p.key, p.offen]), [["xps", 500], ["bahn", 60]]);
  const l = wareneingangLieferung(b, { datum: "2099-01-01", lieferschein: " LS-1 ", mengen: { xps: "120", bahn: 0 } }, { name: "Kaya", jetzt: "2027-01-15" });
  assert.deepEqual([l.datum, l.lieferschein, l.mengen, l.quelle, l.erfasst_name], ["2027-01-15", "LS-1", { xps: 120 }, "baustelle", "Kaya"]);
  assert.throws(() => wareneingangLieferung(b, { mengen: { fremd: 1 } }), /Unbekannte Position/);
  assert.throws(() => wareneingangLieferung(b, { mengen: { xps: 0 } }), /mindestens eine/);
  assert.throws(() => wareneingangLieferung(b, { mengen: { xps: -1 } }), /ungültig/);
});
