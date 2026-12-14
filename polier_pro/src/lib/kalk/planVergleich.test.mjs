import { test } from "node:test";
import assert from "node:assert/strict";
import { leistungVerstehen, lvErzeugen } from "./lvAusPlan.js";
import { planVergleich, nachtragAusVergleich, auftragsGrundlage, profileImLv, begruendungText, zeilenSchluessel } from "./planVergleich.js";

const M = (id, menge) => ({ id, name: id, menge, bezug: { art: "flaeche", teile: [] } });
const basis = { dach: 300, feld: 270, rand: 30, randgrenze: 66, rand_mitte: 68, attika_innen: 70, attika_aussen: 75, attika_mitte: 72, attika_ecken: 4,
  oeffnungen: 1, oeffnungen_umfang: 4.8, anschluss_gesamt: 74.8, df_sw: 3, seil_2m: 54 };
const mengen = o => Object.entries({ ...basis, ...o }).map(([id, m]) => M(id, m));
const TEXT = "Warmdach, Bitumen zweilagig, EPS 20 cm, Attika mit Zinkabdeckung";
const werte = leistungVerstehen("flachdach", TEXT, basis).werte;

function auftrag() {
  const lv = lvErzeugen("flachdach", werte, mengen());
  // so wie der Dialog übernimmt: Grundlage am Titel, eine Menge von Hand angepasst
  return lv.knoten.map((k, i) => k.typ === "titel" ? { ...k, extra: { ausPlan: { profil: "flachdach", werte, text: TEXT } } }
    : { ...k, ep: 10 + i, extra: { ...k.extra } });
}

test("Grundlage und Profil aus dem Auftrags-LV", () => {
  const a = auftrag();
  assert.deepEqual(profileImLv(a), ["flachdach"]);
  assert.equal(auftragsGrundlage(a, "flachdach").text, TEXT);
  assert.equal(auftragsGrundlage(a, "rohbau"), null);
});

test("Gleicher Plan: keine Änderungen", () => {
  const a = auftrag();
  const v = planVergleich(a, lvErzeugen("flachdach", werte, mengen()).knoten, "flachdach");
  assert.equal(v.geaendert.length, 0);
  assert.ok(v.anzahl.gleich > 5);
});

test("Größere Dachfläche: Mehrmengen, angepasste Auftragsmenge zählt mit ihrer Plan-Menge", () => {
  const a = auftrag();
  const p = a.find(k => k.typ === "position" && k.extra.ausPlan.mengeId === "dach");
  p.extra.ausPlan = { ...p.extra.ausPlan, quelle: "angepasst", planMenge: p.menge };
  p.menge = p.menge * 1.03; // Verschnitt von Hand
  const v = planVergleich(a, lvErzeugen("flachdach", werte, mengen({ dach: 345, feld: 310, rand: 35 })).knoten, "flachdach");
  const z = v.zeilen.find(x => x.auftrag?.id === p.id);
  assert.equal(z.art, "mehr");
  assert.equal(z.delta, 45);
  assert.equal(Math.round(z.prozent * 100), 15);
  assert.ok(v.ueber10 >= 1);
  assert.equal(v.anzahl.neu + v.anzahl.entfaellt, 0);
});

test("Geänderte Leistung: alte Position entfällt, neue kommt dazu; Nachtrag mit Preisfortschreibung", () => {
  const a = auftrag();
  const ans = a.filter(k => k.typ === "position").map((k, i) => ({ id: `a${i}`, knoten_id: k.id, sort: 1, kostenart: "material", menge_je_me: 1, faktor: 1, preis: 5, stand_id: "auftrag" }));
  const w2 = leistungVerstehen("flachdach", "Warmdach, Bitumen zweilagig, EPS 24 cm, Attika mit Zinkabdeckung", basis).werte;
  const v = planVergleich(a, lvErzeugen("flachdach", w2, mengen({ dach: 320 })).knoten, "flachdach");
  assert.ok(v.anzahl.neu >= 1 && v.anzahl.entfaellt >= 1, JSON.stringify(v.anzahl));
  const neuZ = v.zeilen.find(z => z.art === "neu");
  assert.match(neuZ.neu.kurztext, /24/);
  const r = nachtragAusVergleich(v, ans, { datei: "Dach_B.pdf" });
  const pos = r.knoten.filter(k => k.typ === "position");
  assert.equal(pos.length, v.geaendert.length);
  const weg = pos.find(k => k.extra.planVergleich.art === "entfaellt");
  assert.ok(weg.menge < 0 && weg.ep > 0);
  assert.equal(r.zuKalkulieren, v.anzahl.neu);
  assert.ok(r.ansaetze.every(x => pos.some(k => k.id === x.knoten_id) && !("stand_id" in x)));
  assert.equal(pos.find(k => k.extra.planVergleich.art === "neu").ep, 0);
  assert.deepEqual(r.knoten.filter(k => k.typ === "titel").map(k => k.kurztext).slice(-2), ["Neue Leistungen", "Entfallene Leistungen"]);
  // Auswahl: nur die neuen Leistungen
  const nur = new Set(v.geaendert.filter(z => z.art === "neu").map(zeilenSchluessel));
  assert.equal(nachtragAusVergleich(v, ans, { auswahl: nur }).positionen, v.anzahl.neu);
  assert.match(begruendungText(v, { datei: "Dach_B.pdf", datum: "15.12.2026" }), /Dach_B\.pdf vom 15\.12\.2026[\s\S]*entfällt/);
});

test("Positionen ohne Plan-Herkunft werden nicht verglichen", () => {
  const a = [...auftrag(), { id: "frei", typ: "position", kurztext: "Baustelleneinrichtung", einheit: "psch", menge: 1, extra: {} }];
  const v = planVergleich(a, lvErzeugen("flachdach", werte, mengen()).knoten, "flachdach");
  assert.equal(v.nichtVerglichen, 1);
  assert.ok(!v.geaendert.some(z => z.auftrag?.id === "frei"));
});
