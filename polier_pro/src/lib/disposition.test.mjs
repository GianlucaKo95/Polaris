import test from "node:test";
import assert from "node:assert/strict";
import { wochen } from "./planung.js";
import {
  tageText, maske, auswahlAusBereich, zuweisenTage, laeufe, auslastung, vorgangKolonnen, bedarfAusTerminplaenen, abgleich, nuZeilen,
  feldVon, ausfuehrungVorschlagen, eintragAmTag,
} from "./disposition.js";

const ws = wochen("2027-01-04", 3);   // KW 1–3 2027
const kol = { schluessel: "kolonne:dach", art: "kolonne", name: "Dach" };

test("Tage: Text, alte Zeilen ganze Woche", () => {
  assert.equal(tageText(31), "Mo–Fr");
  assert.equal(tageText(7), "Mo–Mi");
  assert.equal(tageText(24), "Do, Fr");
  assert.equal(tageText(21), "Mo, Mi, Fr");
  assert.equal(maske({}), 31);
});

test("Auswahl über Wochen: Do KW1 bis Di KW2", () => {
  assert.deepEqual(auswahlAusBereich(ws, 6, 3), [{ montag: "2027-01-04", tage: 24 }, { montag: "2027-01-11", tage: 3 }]);
});

test("Zuweisen: Woche teilen, kürzen, freigeben, zusammenfassen", () => {
  let plan = [{ id: 1, art: "kolonne", ressource: kol.schluessel, projekt_id: 10, woche: "2027-01-04" }];  // alte Zeile: ganze Woche
  const r = zuweisenTage(plan, kol, 20, [{ montag: "2027-01-04", tage: 24 }]);
  assert.deepEqual(r.loeschen, []);
  assert.deepEqual(r.kuerzen.map(z => [z.id, z.tage]), [[1, 7]]);
  assert.deepEqual(r.speichern.map(z => [z.projekt_id, z.tage]), [[20, 24]]);
  plan = [{ ...plan[0], tage: 7 }, { id: 2, ...r.speichern[0] }];
  assert.equal(eintragAmTag(plan, kol.schluessel, "2027-01-04", 3).projekt_id, 20);
  // Baustelle 20 um den Mittwoch erweitern: 10 verliert Mi, 20 wird Mi–Fr
  const r2 = zuweisenTage(plan, kol, 20, [{ montag: "2027-01-04", tage: 4 }]);
  assert.deepEqual(r2.kuerzen.map(z => [z.id, z.tage]), [[1, 3]]);
  assert.deepEqual(r2.speichern.map(z => [z.id, z.tage]), [[2, 28]]);
  // Freigeben Mo–Fr löscht beide
  assert.deepEqual(zuweisenTage(plan, kol, null, [{ montag: "2027-01-04", tage: 31 }]).loeschen, [1, 2]);
  // Gleiches noch einmal zuweisen ändert nichts
  assert.deepEqual(zuweisenTage(plan, kol, 20, [{ montag: "2027-01-04", tage: 8 }]), { loeschen: [], kuerzen: [], speichern: [] });
});

test("Balken laufen über das Wochenende, Auslastung in Tagen", () => {
  const plan = [
    { art: "kolonne", ressource: kol.schluessel, projekt_id: 10, woche: "2027-01-04", tage: 24 },
    { art: "kolonne", ressource: kol.schluessel, projekt_id: 10, woche: "2027-01-11", tage: 3 },
    { art: "kolonne", ressource: kol.schluessel, projekt_id: 20, woche: "2027-01-11", tage: 4 },
  ];
  assert.deepEqual(laeufe(plan, kol.schluessel, ws), [{ projekt_id: 10, anfang: 3, ende: 6 }, { projekt_id: 20, anfang: 7, ende: 7 }]);
  assert.deepEqual(auslastung(plan, [kol, { schluessel: "kolonne:x" }], "2027-01-11"), { tage: 3, moeglich: 10, quote: 0.3 });
});

test("Kolonnenbedarf je Vorgang aus Stunden und Dauer", () => {
  const plan = { kolonne: 3, stundenProTag: 8 };
  assert.equal(vorgangKolonnen({ stunden: 240, dauer: 5 }, plan), 2);     // 240 h / (5 × 24) = 2
  assert.equal(vorgangKolonnen({ stunden: 240, dauer: 5, kolonnen: 3 }, plan), 3);
  assert.equal(vorgangKolonnen({ stunden: 240, dauer: 5, ausfuehrung: "nu" }, plan), 0);
  assert.equal(vorgangKolonnen({ dauer: 5 }, plan), 1);
});

const kalk = [
  { id: "k1", name: "Halle", projekt_id: 10, controlling: { terminplan: { start: "2027-01-07", kolonne: 3, stundenProTag: 8, feiertage: [], vorgaenge: [
    { id: "v1", name: "Dachabdichtung", dauer: 4, nach: [], kolonnen: 2, geraete: ["Kran"] },                  // Do 7.1. – Di 12.1.
    { id: "v2", name: "Fassade", dauer: 5, nach: ["v1"], ausfuehrung: "nu", nu: { name: "Fassaden KG" } },      // Mi 13.1. – Di 19.1.
  ] } } },
  { id: "k2", name: "Schule", projekt_id: 20, controlling: { terminplan: { start: "2027-01-18", vorgaenge: [
    { id: "w1", name: "Fassade", dauer: 3, nach: [], ausfuehrung: "nu", nu: { name: "fassaden kg" } },
  ] } } },
  { id: "k3", name: "ohne Baustelle", controlling: { terminplan: { start: "2027-01-04", vorgaenge: [{ id: "x", name: "A", dauer: 5 }] } } },
];

test("Bedarf aus Terminplänen, Abgleich mit Kolonnen und Geräten", () => {
  const b = bedarfAusTerminplaenen(kalk, { von: "2027-01-04", bis: "2027-01-22" });
  assert.deepEqual([...b.baustellen.keys()], [10]);
  const w1 = b.baustellen.get(10).wochen["2027-01-04"];
  assert.equal(w1.kolonnenTage, 4);            // Do + Fr × 2 Kolonnen
  assert.equal(w1.geraete.Kran, 24);
  const plan = [
    { art: "kolonne", ressource: "kolonne:dach", projekt_id: 10, woche: "2027-01-04", tage: 24 },
    { art: "geraet", ressource: "geraet:5", ressource_name: "Autokran 40 t", projekt_id: 10, woche: "2027-01-04", tage: 8 },
  ];
  const a = abgleich(b, plan, [{ id: 5, bezeichnung: "Autokran 40 t", kategorie: "Kran" }], 10, "2027-01-04");
  assert.equal(a.bedarf, 4); assert.equal(a.geplant, 2); assert.equal(a.fehlt, 2);
  assert.deepEqual(a.geraeteFehlen, [{ name: "Kran", tage: 16 }]);      // Freitag fehlt
  assert.deepEqual(abgleich(b, plan, [], 20, "2027-01-04"), { bedarf: 0, geplant: 0, fehlt: 0, geraeteFehlen: [], vorgaenge: [] });
});

test("Nachunternehmer: gleicher NU zur selben Zeit auf zwei Baustellen", () => {
  const b = bedarfAusTerminplaenen(kalk, { von: "2027-01-04", bis: "2027-01-31" });
  const z = nuZeilen(b);
  assert.equal(z.length, 1);
  assert.equal(z[0].einsaetze.length, 2);
  assert.deepEqual(z[0].ueberschneidungen.map(u => [u.von, u.bis]), [["2027-01-18", "2027-01-19"]]);
});

test("Datum zu Tagfeld, Wochenende rückt ein", () => {
  assert.equal(feldVon(ws, "2027-01-07"), 3);
  assert.equal(feldVon(ws, "2027-01-09"), 5);                   // Sa → Mo
  assert.equal(feldVon(ws, "2027-01-09", { bis: true }), 4);    // Sa → Fr
  assert.equal(feldVon(ws, "2026-12-01"), 0);
  assert.equal(feldVon(ws, "2027-03-01"), null);
  assert.equal(feldVon(ws, "2027-03-01", { bis: true }), 14);
});

test("Ausführung vorschlagen aus vergebenen NU-Vergaben", () => {
  const plan = { vorgaenge: [{ id: "a", name: "Dach" }, { id: "b", name: "Fassade" }, { id: "c", name: "fest", ausfuehrung: "eigen" }] };
  const oz = v => ({ a: ["01.0010", "01.0020"], b: ["02.0010"], c: ["02.0010"] }[v.id]);
  const vergaben = [{ id: "g", status: "vergeben", art: "nu", titel: "Fassade", vergeben_an: "x", bieter: [{ id: "x", name: "Fassaden KG" }], zeilen: [{ oz: "02.0010" }] }];
  const r = ausfuehrungVorschlagen(plan, oz, vergaben);
  assert.deepEqual(r.map(v => [v.ausfuehrung, v.nu?.name]), [["eigen", undefined], ["nu", "Fassaden KG"], ["eigen", undefined]]);
});
