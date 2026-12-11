import { test } from "node:test";
import assert from "node:assert/strict";
import { xmlLesen, eRechnungParsen, eRechnungZuordnen, xmlAusPdf } from "./eRechnungLesen.js";
import { rechnungBerechnen } from "./kalk/abrechnung.js";
import { xrechnungCii } from "./kalk/eRechnung.js";
import { zugferdPdf, zugferdXml } from "./kalk/zugferd.js";

// Synthetische Daten
const firma = { name: "Nachunternehmer Dach GmbH", strasse: "Weg 1", plz: "47051", ort: "Duisburg", telefon: "0203 1", email: "info@nu.example", steuernummer: "1/2/3",
  geschaeftsfuehrer: "Nina Nu", rechnung: { ust_id: "DE111111111", iban: "DE02120300000000202051" } };
const empfaenger = { name: "Musterdach GmbH", plz: "47051", ort: "Duisburg", email: "rechnung@musterdach.example", ust_id: "DE222222222" };
const z = (oz, t, e, up, kum) => ({ standId: "s", knotenId: oz, oz, kurztext: t, einheit: e, up, mengeLv: 100, mengeKum: kum, betragKum: Math.round(up * kum * 100) / 100 });
function cii() {
  const r1 = { id: "1", nummer: "NU-1", art: "abschlag", lfd_nr: 1, datum: "2026-11-30", status: "gestellt", ...rechnungBerechnen([z("01.0010", "Dachabdichtung Bitumen", "m²", 40, 30)], {}) };
  const r2 = { id: "2", nummer: "NU-2", art: "abschlag", lfd_nr: 2, datum: "2026-12-10", leistung_bis: "2026-12-10", status: "gestellt",
    ...rechnungBerechnen([z("01.0010", "Dachabdichtung Bitumen", "m²", 40, 80), z("01.0020", "Attikaabdeckung Alu", "m", 60, 10)], { einbehaltProzent: 5, vorherige: [r1] }) };
  return { r2, xml: xrechnungCii(r2, { firma, empfaenger, alle: [r1, r2] }) };
}

const UBL = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
<cbc:ID>2026-0815</cbc:ID><cbc:IssueDate>2026-12-01</cbc:IssueDate><cbc:DueDate>2026-12-31</cbc:DueDate><cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
<cbc:Note>Lieferung Dachbahnen &amp; Zubehör</cbc:Note><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:BuyerReference>B-4711</cbc:BuyerReference>
<cac:AccountingSupplierParty><cac:Party><cbc:EndpointID schemeID="EM">rechnung@handel.example</cbc:EndpointID><cac:PostalAddress><cbc:StreetName>Industriestr. 9</cbc:StreetName><cbc:CityName>Essen</cbc:CityName><cbc:PostalZone>45127</cbc:PostalZone></cac:PostalAddress>
<cac:PartyTaxScheme><cbc:CompanyID>DE333333333</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Dachhandel Essen GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Musterdach GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">1000.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">1190.00</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">1190.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
<cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="XRO">10</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">800.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Bitumen-Schweißbahn V60 S4</cbc:Name><cac:SellersItemIdentification><cbc:ID>100200</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">80.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
<cac:InvoiceLine><cbc:ID>2</cbc:ID><cbc:InvoicedQuantity unitCode="H87">100</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">200.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Dachgullyaufsatz</cbc:Name></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">200.00</cbc:PriceAmount><cbc:BaseQuantity unitCode="H87">100</cbc:BaseQuantity></cac:Price></cac:InvoiceLine>
</Invoice>`;

test("XML-Leser: Präfixe, Attribute, Entitäten, CDATA", () => {
  const w = xmlLesen(`<?xml version="1.0"?><a:x xmlns:a="u"><!-- k --><a:y z="1 &amp; 2">A &lt; B<![CDATA[ <roh> ]]></a:y><a:leer/></a:x>`);
  assert.equal(w.name, "x");
  assert.equal(w.kinder[0].attr.z, "1 & 2");
  assert.equal(w.kinder[0].text, "A < B <roh> ");
  assert.equal(w.kinder[1].name, "leer");
});

test("Eigene XRechnung (CII) wird exakt zurückgelesen", () => {
  const { r2, xml } = cii();
  const r = eRechnungParsen(xml);
  assert.equal(r.format, "CII");
  assert.equal(r.nummer, "NU-2");
  assert.equal(r.art, "abschlag");
  assert.equal(r.datum, "2026-12-10");
  assert.equal(r.verkaeufer.name, "Nachunternehmer Dach GmbH");
  assert.equal(r.verkaeufer.ust_id, "DE111111111");
  assert.equal(r.iban, "DE02120300000000202051");
  assert.equal(r.summen.netto, r2.netto);
  assert.equal(r.summen.steuer, r2.summen.steuer);
  assert.equal(r.vorrechnung, "NU-1");
  assert.deepEqual(r.positionen.map(p => [p.artikel, p.menge, p.einheit, p.ep]), [["01.0010", 50, "m²", 40], ["01.0020", 10, "m", 60]]);
  assert.deepEqual(r.hinweise, []);
});

test("UBL-Rechnung mit Basismenge", () => {
  const r = eRechnungParsen(UBL);
  assert.equal(r.format, "UBL");
  assert.equal(r.verkaeufer.name, "Dachhandel Essen GmbH");
  assert.equal(r.verkaeufer.ust_id, "DE333333333");
  assert.equal(r.faellig, "2026-12-31");
  assert.equal(r.summen.brutto, 1190);
  assert.equal(r.positionen[1].ep, 2, "200 € je 100 Stück");
  assert.equal(r.positionen[0].einheit, "XRO");
  assert.equal(r.notizen[0], "Lieferung Dachbahnen & Zubehör");
  assert.deepEqual(r.hinweise, []);
});

test("Rechenfehler werden gemeldet", () => {
  const r = eRechnungParsen(UBL.replace("<cbc:TaxInclusiveAmount currencyID=\"EUR\">1190.00", "<cbc:TaxInclusiveAmount currencyID=\"EUR\">1200.00"));
  assert.match(r.hinweise.join(" "), /Bruttobetrag/);
  assert.throws(() => eRechnungParsen("<Order/>"), /Unbekanntes Format/);
});

test("ZUGFeRD-PDF: eingebettete XML wird gefunden", async () => {
  const { xml } = cii();
  const jpeg = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="), c => c.charCodeAt(0));
  const pdf = await zugferdPdf({ seiten: [{ jpeg }], xml: zugferdXml(xml), titel: "NU-2" });
  const aus = await xmlAusPdf(pdf);
  assert.equal(eRechnungParsen(aus).nummer, "NU-2");
});

test("Zuordnung zu Vergabepositionen: OZ, Text, kumulierte Menge", () => {
  const { xml } = cii();
  const r = eRechnungParsen(xml);
  const zeilen = [{ key: "a", oz: "1.10", kurztext: "Dachabdichtung Bitumen", einheit: "m²" }, { key: "b", oz: "", kurztext: "Attikaabdeckung aus Alu", einheit: "m" }];
  const e = eRechnungZuordnen(r, zeilen, { vorherKum: new Map([["a", 30]]) });
  assert.deepEqual(e.positionen, [{ key: "a", ep: 40, menge: 80 }, { key: "b", ep: 60, menge: 10 }]);
  assert.equal(e.offen.length, 0);
  // OZ-Schreibweise 01.0010 ↔ 1.10 passt nicht automatisch – dann greift der Text
  const e2 = eRechnungZuordnen(r, [{ key: "x", oz: "9.99", kurztext: "Etwas anderes", einheit: "Stk" }]);
  assert.equal(e2.positionen.length, 0);
  assert.equal(e2.offen.length, 2);
});
