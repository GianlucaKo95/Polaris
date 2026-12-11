import { test } from "node:test";
import assert from "node:assert/strict";
import { rechnungBerechnen } from "./abrechnung.js";
import { xrechnungCii, eRechnungPruefen, einheitCode, RECHNUNGSART_CODE } from "./eRechnung.js";

// Synthetische Daten
const firma = { name: "Musterdach GmbH", strasse: "Hauptstr. 1", plz: "47051", ort: "Duisburg", telefon: "+49 203 123456", email: "info@musterdach.example",
  steuernummer: "134/5678/9012", geschaeftsfuehrer: "Max Muster", rechnung: { ust_id: "DE123456789", iban: "DE02120300000000202051", bic: "BYLADEM1001" } };
const empfaenger = { name: "Test GU GmbH", strasse: "Bauweg 5", plz: "21502", ort: "Geesthacht", email: "rechnung@testgu.example", ust_id: "DE987654321", bestellnummer: "B-4711" };
const z = (oz, e, up, kum) => ({ standId: "s", knotenId: oz, oz, kurztext: `Position ${oz}`, einheit: e, up, mengeLv: 100, mengeKum: kum, betragKum: Math.round(up * kum * 100) / 100 });

function rechnungen() {
  const a = rechnungBerechnen([z("1", "m²", 42.17, 30.333), z("2", "m", 68, 11), z("3", "Stk", 310, 1)], { einbehaltProzent: 5, nachlassProzent: 3 });
  const r1 = { id: "1", nummer: "AR-1", art: "abschlag", lfd_nr: 1, datum: "2026-11-30", leistung_von: "2026-11-01", leistung_bis: "2026-11-30", status: "gestellt", ...a };
  const b = rechnungBerechnen([z("1", "m²", 42.17, 90), z("2", "m", 68, 11), z("3", "Stk", 310, 3), z("4", "psch", 1500, 1)], { einbehaltProzent: 5, nachlassProzent: 3, vorherige: [r1] });
  const r2 = { id: "2", nummer: "AR-2", art: "abschlag", lfd_nr: 2, datum: "2026-12-11", leistung_bis: "2026-12-11", status: "gestellt", ...b };
  return { r1, r2 };
}

// EN 16931 Rechenregeln, direkt am erzeugten XML geprüft
const zahl = (x, tag) => Number((x.match(new RegExp(`<ram:${tag}[^>]*>([^<]+)</ram:${tag}>`)) || [])[1]);
const alle = (x, tag) => [...x.matchAll(new RegExp(`<ram:${tag}[^>]*>([^<]+)</ram:${tag}>`, "g"))].map(m => Number(m[1]));
const c = n => Math.round(n * 100);
function rechenregeln(x) {
  const zeilen = alle(x, "LineTotalAmount");
  const kopf = zeilen.pop(); // letzte = Summe im Kopf
  assert.equal(c(kopf), zeilen.reduce((s, n) => s + c(n), 0), "BR-CO-10");
  const basis = zahl(x, "TaxBasisTotalAmount");
  assert.equal(c(basis), c(kopf) - c(zahl(x, "AllowanceTotalAmount")) + c(zahl(x, "ChargeTotalAmount")), "BR-CO-13");
  const steuer = zahl(x, "TaxTotalAmount"), satz = zahl(x, "RateApplicablePercent");
  assert.equal(c(steuer), Math.round(c(basis) * satz / 100), "BR-CO-17");
  assert.equal(c(zahl(x, "GrandTotalAmount")), c(basis) + c(steuer), "BR-CO-15");
  assert.equal(c(zahl(x, "DuePayableAmount")), c(zahl(x, "GrandTotalAmount")), "BR-CO-16");
  for (const t of ["BuyerReference", "PersonName", "CompleteNumber", "IBANID", "DueDateDateTime"]) assert.match(x, new RegExp(`<ram:${t}`), `Pflichtangabe ${t}`);
  assert.equal((x.match(/schemeID="EM"/g) || []).length, 2, "BT-34 und BT-49");
  for (const p of alle(x, "ChargeAmount")) assert.ok(p >= 0, "BR-27 Preis nicht negativ");
}

test("Einheiten und Rechnungsart", () => {
  assert.equal(einheitCode("m²"), "MTK");
  assert.equal(einheitCode("lfm"), "MTR");
  assert.equal(einheitCode("Stk."), "H87");
  assert.equal(einheitCode("psch"), "LS");
  assert.equal(einheitCode("xyz"), "C62");
  assert.equal(RECHNUNGSART_CODE.schluss, "877");
});

test("Pflichtangaben werden vor der Erzeugung geprüft", () => {
  const { r1 } = rechnungen();
  assert.equal(eRechnungPruefen(r1, { firma, empfaenger }).ok, true);
  assert.match(eRechnungPruefen({ ...r1, status: "entwurf" }, { firma, empfaenger }).fehler.join(" "), /Entwurf/);
  assert.match(eRechnungPruefen(r1, { firma: { ...firma, rechnung: { ...firma.rechnung, iban: "DE00 1234" } }, empfaenger }).fehler.join(" "), /IBAN ist ungültig/);
  assert.match(eRechnungPruefen(r1, { firma, empfaenger: { ...empfaenger, email: "" } }).fehler.join(" "), /E-Mail/);
  assert.throws(() => xrechnungCii(r1, { firma, empfaenger: {} }), /Name fehlt/);
});

test("1. Abschlag mit Nachlass und Einbehalt: Beträge wie in der PDF", () => {
  const { r1 } = rechnungen();
  const x = xrechnungCii(r1, { firma, empfaenger, projekt: { name: "Halle Nord", nummer: "T1" }, alle: [r1] });
  rechenregeln(x);
  assert.equal(c(zahl(x, "TaxBasisTotalAmount")), c(r1.netto));
  assert.equal(c(zahl(x, "TaxTotalAmount")), c(r1.summen.steuer));
  assert.match(x, /<ram:TypeCode>875<\/ram:TypeCode>/);
  assert.match(x, /xrechnung_3\.0/);
  assert.match(x, /Nachlass 3 %, Sicherheitseinbehalt 5 %/);
});

test("2. Abschlag: nur die neue Leistung, Verweis auf die Vorrechnung", () => {
  const { r1, r2 } = rechnungen();
  const x = xrechnungCii(r2, { firma, empfaenger: { ...empfaenger, leitweg_id: "991-12345-67" }, alle: [r1, r2] });
  rechenregeln(x);
  assert.equal(c(zahl(x, "TaxBasisTotalAmount")), c(r2.netto));
  assert.match(x, /<ram:BuyerReference>991-12345-67</);
  assert.match(x, /<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>AR-1</);
  assert.match(x, /Verrechnung mit AR-1/);
  // Position 2 unverändert → keine Zeile
  assert.doesNotMatch(x, /<ram:SellerAssignedID>2</);
});

test("Schlussrechnung nach § 13b", () => {
  const b = rechnungBerechnen([z("1", "m²", 42.17, 118.5), z("2", "m", 68, 44)], { umkehr: true });
  const r = { id: "9", nummer: "SR-1", art: "schluss", lfd_nr: 1, datum: "2026-12-11", status: "gestellt", ...b };
  const x = xrechnungCii(r, { firma, empfaenger, alle: [r] });
  rechenregeln(x);
  assert.match(x, /<ram:CategoryCode>AE<\/ram:CategoryCode>/);
  assert.match(x, /VATEX-EU-AE/);
  assert.equal(zahl(x, "TaxTotalAmount"), 0);
  assert.match(eRechnungPruefen(r, { firma, empfaenger: { ...empfaenger, ust_id: "" } }).fehler.join(" "), /13b/);
});

test("Sonderzeichen werden maskiert", () => {
  const { r1 } = rechnungen();
  const x = xrechnungCii(r1, { firma: { ...firma, name: "Dach & Co <GmbH>" }, empfaenger });
  assert.match(x, /Dach &amp; Co &lt;GmbH&gt;/);
});
