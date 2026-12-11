// E-Rechnung nach EN 16931 im Format XRechnung 3.0 (UN/CEFACT CII).
// Seit 2025 müssen Unternehmen E-Rechnungen empfangen können, ab 2027/2028
// auch ausstellen (§ 14 UStG). Die XML wird aus derselben Momentaufnahme
// erzeugt wie die PDF-Rechnung (kalk_rechnungen.positionen/summen), damit
// beide Beträge auf den Cent übereinstimmen.
//
// Abschläge: Jede Position wird mit der Leistung DIESER Rechnung geführt
// (kumuliert minus Vorrechnung). Nachlass, Sicherheitseinbehalt und die
// Verrechnung mit früheren Abschlägen stehen als ein Abschlag auf
// Belegebene, so dass die Steuerbasis genau dem Netto der Rechnung
// entspricht.

import { rechnungTitel, zaehltAlsVorherig } from "./abrechnung.js";
import { ibanGueltig } from "../utils.js";

export const XRECHNUNG_ID = "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";
const PEPPOL_PROZESS = "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";

// UNTDID 1001: 875 Abschlagsrechnung (Bauleistung), 876 Teilschlussrechnung, 877 Schlussrechnung
export const RECHNUNGSART_CODE = { abschlag: "875", teilschluss: "876", schluss: "877" };

// UN/ECE Rec. 20 für gängige LV-Einheiten
const EINHEITEN = [
  [/^(m2|m²|qm)$/i, "MTK"], [/^(m3|m³|cbm)$/i, "MTQ"], [/^(m|lfm|lfdm|mtr)$/i, "MTR"],
  [/^(st|stk|stck|stück|stueck)$/i, "H87"], [/^(psch|pschl|pauschal|lp)$/i, "LS"],
  [/^(h|std|stunde|stunden)$/i, "HUR"], [/^(t|to)$/i, "TNE"], [/^kg$/i, "KGM"], [/^(l|ltr)$/i, "LTR"],
  [/^(tag|tage|d|at)$/i, "DAY"], [/^(wo|woche|wochen)$/i, "WEE"], [/^(mon|monat|monate|mt)$/i, "MON"],
];
export const einheitCode = e => (EINHEITEN.find(([re]) => re.test(String(e || "").trim().replace(/\.$/, ""))) || [])[1] || "C62";

const xml = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const betrag = c => (c / 100).toFixed(2);
const cent = x => Math.round((Number(x) || 0) * 100);
const menge = x => String(Math.round((Number(x) || 0) * 1000) / 1000);
const datum102 = d => String(d || "").slice(0, 10).replace(/-/g, "");
const tagePlus = (d, n) => { const t = new Date(`${String(d).slice(0, 10)}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const leer = s => !String(s ?? "").trim();
const ohneLeer = s => String(s || "").replace(/\s+/g, "").toUpperCase();

// Was für eine gültige XRechnung fehlt. Fehler verhindern die Erzeugung.
export function eRechnungPruefen(r, { firma = {}, empfaenger = {} } = {}) {
  const fehler = [], hinweise = [];
  const s = r?.summen || {};
  const rd = firma.rechnung || {};
  if (!r || r.status === "entwurf") fehler.push("Die Rechnung ist noch ein Entwurf. Erst stellen, dann als E-Rechnung ausgeben.");
  if (leer(r?.nummer)) fehler.push("Rechnungsnummer fehlt.");
  if (cent(r?.netto) < 0) fehler.push("Negative Beträge gehen als Gutschrift, nicht als Rechnung.");
  if (leer(firma.name)) fehler.push("Eigener Firmenname fehlt (Unternehmen › Eigenes Unternehmen).");
  if (leer(firma.strasse) || leer(firma.plz) || leer(firma.ort)) fehler.push("Eigene Anschrift (Straße, PLZ, Ort) fehlt.");
  if (leer(rd.ust_id) && leer(firma.steuernummer)) fehler.push("Eigene USt-IdNr. oder Steuernummer fehlt.");
  if (leer(rd.ansprechpartner || firma.geschaeftsfuehrer)) fehler.push("Ansprechpartner für Rückfragen fehlt (Rechnungsdaten).");
  if (leer(firma.telefon)) fehler.push("Eigene Telefonnummer fehlt.");
  if (leer(rd.email || firma.email)) fehler.push("Eigene E-Mail-Adresse fehlt.");
  if (leer(rd.iban)) fehler.push("IBAN fehlt (Rechnungsdaten).");
  else if (!ibanGueltig(rd.iban)) fehler.push("Die IBAN ist ungültig.");
  if (leer(empfaenger.name)) fehler.push("Rechnungsempfänger: Name fehlt.");
  if (leer(empfaenger.plz) || leer(empfaenger.ort)) fehler.push("Rechnungsempfänger: PLZ und Ort fehlen.");
  if (leer(empfaenger.email)) fehler.push("Rechnungsempfänger: E-Mail-Adresse für den E-Rechnungsempfang fehlt.");
  if (s.umkehr) {
    if (leer(rd.ust_id)) fehler.push("Bei § 13b braucht die Rechnung die eigene USt-IdNr.");
    if (leer(empfaenger.ust_id)) fehler.push("Bei § 13b braucht die Rechnung die USt-IdNr. des Auftraggebers.");
  }
  if (leer(empfaenger.leitweg_id) && leer(empfaenger.bestellnummer)) hinweise.push("Ohne Leitweg-ID oder Bestellnummer wird die Projektnummer als Käuferreferenz verwendet. Öffentliche Auftraggeber verlangen die Leitweg-ID.");
  if (!r?.leistung_bis) hinweise.push("Leistungszeitraum fehlt.");
  return { fehler, hinweise, ok: !fehler.length };
}

function partei(rolle, p) {
  const adresse = `<ram:PostalTradeAddress><ram:PostcodeCode>${xml(p.plz)}</ram:PostcodeCode>${p.strasse ? `<ram:LineOne>${xml(p.strasse)}</ram:LineOne>` : ""}<ram:CityName>${xml(p.ort)}</ram:CityName><ram:CountryID>${xml(p.land || "DE")}</ram:CountryID></ram:PostalTradeAddress>`;
  const kontakt = p.kontakt ? `<ram:DefinedTradeContact><ram:PersonName>${xml(p.kontakt.name)}</ram:PersonName><ram:TelephoneUniversalCommunication><ram:CompleteNumber>${xml(p.kontakt.telefon)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication><ram:EmailURIUniversalCommunication><ram:URIID>${xml(p.kontakt.email)}</ram:URIID></ram:EmailURIUniversalCommunication></ram:DefinedTradeContact>` : "";
  const steuer = [p.ust_id && `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xml(ohneLeer(p.ust_id))}</ram:ID></ram:SpecifiedTaxRegistration>`,
    p.steuernummer && `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${xml(p.steuernummer)}</ram:ID></ram:SpecifiedTaxRegistration>`].filter(Boolean).join("");
  return `<ram:${rolle}><ram:Name>${xml(p.name)}</ram:Name>${kontakt}${adresse}<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${xml(p.email)}</ram:URIID></ram:URIUniversalCommunication>${steuer}</ram:${rolle}>`;
}

// Zeilen dieser Rechnung (Leistung kumuliert minus Vorrechnung) und der Ausgleich zum Netto.
export function eRechnungZeilen(r) {
  const zeilen = (r.positionen || []).map(p => ({
    oz: p.oz, text: p.nachtrag ? `${p.kurztext} (Nachtrag ${p.nachtrag.nummer})` : p.kurztext, einheit: einheitCode(p.einheit),
    preisC: cent(p.up), mengeDelta: (Number(p.mengeKum) || 0) - (Number(p.mengeVorher) || 0), betragC: cent(p.betragKum) - cent(p.betragVorher),
  })).filter(z => z.betragC !== 0 || z.mengeDelta !== 0);
  const summeC = zeilen.reduce((a, z) => a + z.betragC, 0);
  return { zeilen, summeC, ausgleichC: summeC - cent(r.netto) };
}

export function xrechnungCii(r, { firma = {}, empfaenger = {}, projekt = {}, alle = [], zahlungszielTage = 21 } = {}) {
  const pruefung = eRechnungPruefen(r, { firma, empfaenger });
  if (!pruefung.ok) throw Object.assign(new Error(pruefung.fehler[0]), { nutzerText: pruefung.fehler.join(" "), fehler: pruefung.fehler });
  const s = r.summen || {};
  const rd = firma.rechnung || {};
  const umkehr = !!s.umkehr;
  const satz = umkehr ? 0 : Number(s.mwst ?? r.mwst ?? 19);
  const kat = umkehr ? "AE" : (satz === 0 ? "Z" : "S");
  const steuerKat = `<ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${kat}</ram:CategoryCode><ram:RateApplicablePercent>${satz}</ram:RateApplicablePercent>`;
  const { zeilen, summeC, ausgleichC } = eRechnungZeilen(r);
  const nettoC = cent(r.netto);
  const steuerC = umkehr ? 0 : Math.round(nettoC * satz / 100);
  const titel = rechnungTitel(r, alle);
  const vorherige = (alle || []).filter(x => x.id !== r.id && zaehltAlsVorherig(x) && (x.lfd_nr < r.lfd_nr || String(x.datum) < String(r.datum)))
    .sort((a, b) => (a.lfd_nr - b.lfd_nr) || String(a.datum).localeCompare(String(b.datum)));
  const faellig = tagePlus(r.datum, r.art === "schluss" ? 30 : zahlungszielTage);

  const gruende = [];
  if (cent(s.nachlass)) gruende.push(`Nachlass ${s.nachlassProzent} %`);
  if (cent(s.einbehalt)) gruende.push(`Sicherheitseinbehalt ${s.einbehaltProzent} %`);
  if (vorherige.length) gruende.push(`Verrechnung mit ${vorherige.map(v => v.nummer).join(", ")}`);
  const grund = gruende.length ? gruende.join(", ") : "Ausgleich zur Abrechnungssumme";
  const ausgleich = ausgleichC === 0 ? "" : `<ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>${ausgleichC < 0}</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>${betrag(Math.abs(ausgleichC))}</ram:ActualAmount><ram:Reason>${xml(grund)}</ram:Reason><ram:CategoryTradeTax>${steuerKat}</ram:CategoryTradeTax></ram:SpecifiedTradeAllowanceCharge>`;

  const notiz = [
    `${titel}${projekt.name ? ` – ${projekt.name}` : ""}`,
    `Leistung kumuliert ${betrag(cent(s.leistung))} EUR${cent(s.nachlass) ? `, Nachlass ${betrag(cent(s.nachlass))} EUR` : ""}${cent(s.einbehalt) ? `, Sicherheitseinbehalt ${betrag(cent(s.einbehalt))} EUR` : ""}${vorherige.length ? `, abzüglich ${vorherige.map(v => `${v.nummer} vom ${String(v.datum).slice(0, 10)} (${betrag(cent(v.netto))} EUR netto)`).join(", ")}` : ""}.`,
    umkehr ? "Steuerschuldnerschaft des Leistungsempfängers nach § 13b UStG." : "",
  ].filter(Boolean).map(t => `<ram:IncludedNote><ram:Content>${xml(t)}</ram:Content></ram:IncludedNote>`).join("");

  const positionen = zeilen.map((z, i) => `<ram:IncludedSupplyChainTradeLineItem>
<ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct>${z.oz ? `<ram:SellerAssignedID>${xml(z.oz)}</ram:SellerAssignedID>` : ""}<ram:Name>${xml(z.text || z.oz || "Position")}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${betrag(Math.abs(z.preisC))}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${z.einheit}">${menge(z.preisC < 0 ? -z.mengeDelta : z.mengeDelta)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax>${steuerKat}</ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${betrag(z.betragC)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
</ram:IncludedSupplyChainTradeLineItem>`).join("\n");

  const verkaeufer = partei("SellerTradeParty", {
    name: firma.name, strasse: firma.strasse, plz: firma.plz, ort: firma.ort, email: rd.email || firma.email,
    ust_id: rd.ust_id, steuernummer: rd.ust_id ? "" : firma.steuernummer,
    kontakt: { name: rd.ansprechpartner || firma.geschaeftsfuehrer, telefon: firma.telefon, email: rd.email || firma.email },
  });
  const kaeufer = partei("BuyerTradeParty", { name: empfaenger.name, strasse: empfaenger.strasse, plz: empfaenger.plz, ort: empfaenger.ort, land: empfaenger.land, email: empfaenger.email, ust_id: empfaenger.ust_id });
  const referenz = empfaenger.leitweg_id || empfaenger.bestellnummer || projekt.nummer || r.nummer;
  const zeitraum = r.leistung_bis ? `<ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">${datum102(r.leistung_von || r.leistung_bis)}</udt:DateTimeString></ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">${datum102(r.leistung_bis)}</udt:DateTimeString></ram:EndDateTime></ram:BillingSpecifiedPeriod>` : "";
  const letzte = vorherige.at(-1);
  const istZulage = ausgleichC < 0;

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>${PEPPOL_PROZESS}</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${XRECHNUNG_ID}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>${xml(r.nummer)}</ram:ID><ram:TypeCode>${RECHNUNGSART_CODE[r.art] || "380"}</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">${datum102(r.datum)}</udt:DateTimeString></ram:IssueDateTime>${notiz}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${positionen}
<ram:ApplicableHeaderTradeAgreement><ram:BuyerReference>${xml(referenz)}</ram:BuyerReference>${verkaeufer}${kaeufer}${empfaenger.bestellnummer ? `<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${xml(empfaenger.bestellnummer)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>` : ""}${empfaenger.vertragsnummer ? `<ram:ContractReferencedDocument><ram:IssuerAssignedID>${xml(empfaenger.vertragsnummer)}</ram:IssuerAssignedID></ram:ContractReferencedDocument>` : ""}${projekt.name || projekt.nummer ? `<ram:SpecifiedProcuringProject><ram:ID>${xml(projekt.nummer || projekt.name)}</ram:ID><ram:Name>${xml(projekt.name || projekt.nummer)}</ram:Name></ram:SpecifiedProcuringProject>` : ""}</ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery/>
<ram:ApplicableHeaderTradeSettlement><ram:PaymentReference>${xml(r.nummer)}</ram:PaymentReference><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${xml(ohneLeer(rd.iban))}</ram:IBANID>${rd.kontoinhaber || firma.name ? `<ram:AccountName>${xml(rd.kontoinhaber || firma.name)}</ram:AccountName>` : ""}</ram:PayeePartyCreditorFinancialAccount>${rd.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${xml(ohneLeer(rd.bic))}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ""}</ram:SpecifiedTradeSettlementPaymentMeans>
<ram:ApplicableTradeTax><ram:CalculatedAmount>${betrag(steuerC)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${umkehr ? "<ram:ExemptionReason>Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)</ram:ExemptionReason>" : ""}<ram:BasisAmount>${betrag(nettoC)}</ram:BasisAmount><ram:CategoryCode>${kat}</ram:CategoryCode>${umkehr ? "<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>" : ""}<ram:RateApplicablePercent>${satz}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
${zeitraum}${ausgleich}
<ram:SpecifiedTradePaymentTerms><ram:Description>${xml(r.art === "schluss" ? "Zahlbar gemäß § 16 Abs. 3 VOB/B ohne Abzug" : `Zahlbar innerhalb von ${zahlungszielTage} Tagen ohne Abzug`)}</ram:Description><ram:DueDateDateTime><udt:DateTimeString format="102">${datum102(faellig)}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${betrag(summeC)}</ram:LineTotalAmount><ram:ChargeTotalAmount>${betrag(istZulage ? -ausgleichC : 0)}</ram:ChargeTotalAmount><ram:AllowanceTotalAmount>${betrag(istZulage ? 0 : ausgleichC)}</ram:AllowanceTotalAmount><ram:TaxBasisTotalAmount>${betrag(nettoC)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${betrag(steuerC)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${betrag(nettoC + steuerC)}</ram:GrandTotalAmount><ram:DuePayableAmount>${betrag(nettoC + steuerC)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
${letzte ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${xml(letzte.nummer)}</ram:IssuerAssignedID><ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${datum102(letzte.datum)}</qdt:DateTimeString></ram:FormattedIssueDateTime></ram:InvoiceReferencedDocument>` : ""}
</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}

export const eRechnungDateiname = r => `${String(r.nummer || "Rechnung").replace(/[^\w.-]+/g, "_")}_XRechnung.xml`;
