import { test } from "node:test";
import assert from "node:assert/strict";
import { sapJournal, SAP_SPALTEN } from "./erpExport.js";

const projekte = [{ id: "p1", nummer: "24-017", name: "Halle Nord" }];
const einst = { buchungskreis: "1000", debitor: "100200", kreditor: "300100", erloeskonto: "800000", erloeskonto13b: "800500", steuerkonto: "175000", aufwandskonto: "620000", pspPraefix: "P-" };
const zeilen = text => text.replace(/^﻿/, "").trim().split("\r\n").map(z => z.split(";"));

test("SAP-Journal: Ausgangsrechnung mit Steuer, § 13b ohne, NU an Kreditor; jeder Beleg ausgeglichen", () => {
  const r = sapJournal({
    projekte,
    rechnungen: [
      { kalk_projekt_id: "p1", nummer: "AR-1", datum: "2026-03-31", status: "gestellt", netto: 10000, brutto: 11900 },
      { kalk_projekt_id: "p1", nummer: "AR-2", datum: "2026-04-30", status: "bezahlt", netto: 5000, brutto: 5000, steuerschuld_umkehr: true },
      { kalk_projekt_id: "p1", nummer: "E-1", datum: "2026-05-01", status: "entwurf", netto: 1, brutto: 1 },
      { kalk_projekt_id: "p1", nummer: "AR-0", datum: "2025-12-31", status: "gestellt", netto: 1, brutto: 1.19 },
    ],
    nuRechnungen: [{ kalk_projekt_id: "p1", vergabe_id: "v1", nummer: "NU-7", datum: "2026-04-10", status: "freigegeben", gefordert: 8200, geprueft: 8000 }],
    vergaben: [{ id: "v1", titel: "Dach", vergeben_an: "b1", bieter: [{ id: "b1", name: "Dach GmbH", sapKreditor: "300777" }] }],
  }, einst, { von: "2026-01-01", bis: "2026-12-31" });
  assert.deepEqual(r.fehler, []);
  assert.equal(r.belege, 3);
  const z = zeilen(r.text);
  assert.deepEqual(z[0], SAP_SPALTEN);
  const i = n => SAP_SPALTEN.indexOf(n);
  const daten = z.slice(1);
  assert.equal(daten.length, 3 + 2 + 2);
  for (const b of [1, 2, 3]) {
    const summe = daten.filter(x => x[i("BELEG")] === String(b)).reduce((s, x) => s + Number(x[i("WRBTR")].replace(",", ".")), 0);
    assert.ok(Math.abs(summe) < 0.005, `Beleg ${b} ausgeglichen (${summe})`);
  }
  assert.equal(daten[0][i("KUNNR")], "100200"); assert.equal(daten[0][i("WRBTR")], "11900");
  assert.equal(daten[1][i("PS_POSID")], "P-24-017"); assert.equal(daten[1][i("MWSKZ")], "A1");
  assert.equal(daten[2][i("HKONT")], "175000"); assert.equal(daten[2][i("WRBTR")], "-1900");
  assert.equal(daten[4][i("HKONT")], "800500"); assert.equal(daten[4][i("MWSKZ")], "A0");
  assert.equal(daten[5][i("BLART")], "KR"); assert.equal(daten[5][i("WRBTR")], "8000");
  assert.equal(daten[6][i("LIFNR")], "300777", "Kreditor des Auftragnehmers vor Standard");
});

test("SAP-Journal: fehlende Einstellungen werden genannt", () => {
  const r = sapJournal({ projekte, rechnungen: [{ kalk_projekt_id: "p1", status: "gestellt", netto: 1, brutto: 1.19, datum: "2026-01-02" }] }, { buchungskreis: "" });
  assert.ok(r.fehler.some(f => /Buchungskreis/.test(f)) && r.fehler.some(f => /Debitor/.test(f)));
});
