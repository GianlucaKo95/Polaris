// Eingehende E-Rechnungen lesen: XRechnung und ZUGFeRD/Factur-X, als
// UN/CEFACT CII oder OASIS UBL (Invoice und CreditNote). Die Daten werden
// exakt aus der XML übernommen, ohne KI. Bei ZUGFeRD-PDFs wird die
// eingebettete XML herausgezogen.

// ── Kleiner XML-Leser (Elemente, Attribute, Text; Präfixe werden ignoriert) ──
const ENTITAETEN = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const entschluesseln = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#"
  ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
  : ENTITAETEN[e] ?? m);

export function xmlLesen(text) {
  const wurzel = { name: "#", kinder: [], attr: {}, text: "" };
  const stapel = [wurzel];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const oben = stapel[stapel.length - 1];
    if (m[1] != null) oben.text += m[1];
    else if (m[2]) { if (stapel.length > 1) stapel.pop(); }
    else if (m[3]) {
      const attr = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attr[a[1].replace(/^.*:/, "")] = entschluesseln(a[2] ?? a[3]);
      const k = { name: m[3].replace(/^.*:/, ""), kinder: [], attr, text: "" };
      oben.kinder.push(k);
      if (!m[5]) stapel.push(k);
    } else if (m[6] != null) oben.text += entschluesseln(m[6]);
  }
  return wurzel.kinder[0] || null;
}
const kind = (k, ...pfad) => pfad.reduce((x, n) => x?.kinder.find(c => c.name === n) || null, k);
const kinder = (k, n) => (k?.kinder || []).filter(c => c.name === n);
const txt = (k, ...pfad) => { const x = kind(k, ...pfad); return x ? x.text.trim() : ""; };
const zahl = s => { const n = Number(String(s ?? "").trim()); return Number.isFinite(n) && String(s ?? "").trim() !== "" ? n : null; };
const datumIso = s => { const t = String(s || "").trim(); return /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null; };

// UNTDID 1001 → Art
const ART = { 380: "rechnung", 384: "korrektur", 389: "gutschrift", 381: "gutschrift", 326: "abschlag", 875: "abschlag", 876: "teilschluss", 877: "schluss", 386: "vorauszahlung" };
// UN/ECE Rec. 20 → lesbare Einheit
const EINHEIT = { MTK: "m²", MTQ: "m³", MTR: "m", H87: "Stk", C62: "Stk", XPP: "Stk", LS: "psch", HUR: "h", TNE: "t", KGM: "kg", LTR: "l", DAY: "Tag", WEE: "Wo", MON: "Mon", SET: "Satz", PR: "Paar" };
export const einheitLesbar = c => EINHEIT[String(c || "").toUpperCase()] || c || "";

function ciiLesen(w) {
  const doc = kind(w, "ExchangedDocument"), tx = kind(w, "SupplyChainTradeTransaction");
  const ag = kind(tx, "ApplicableHeaderTradeAgreement"), st = kind(tx, "ApplicableHeaderTradeSettlement");
  const summe = kind(st, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const partei = p => p && ({
    name: txt(p, "Name"), strasse: txt(p, "PostalTradeAddress", "LineOne"), plz: txt(p, "PostalTradeAddress", "PostcodeCode"), ort: txt(p, "PostalTradeAddress", "CityName"),
    ust_id: kinder(p, "SpecifiedTaxRegistration").map(r => kind(r, "ID")).find(i => i?.attr.schemeID === "VA")?.text.trim() || "",
    steuernummer: kinder(p, "SpecifiedTaxRegistration").map(r => kind(r, "ID")).find(i => i?.attr.schemeID === "FC")?.text.trim() || "",
    email: txt(p, "URIUniversalCommunication", "URIID") || txt(p, "DefinedTradeContact", "EmailURIUniversalCommunication", "URIID"),
  });
  const steuern = kinder(st, "ApplicableTradeTax").map(t => ({ kategorie: txt(t, "CategoryCode"), satz: zahl(txt(t, "RateApplicablePercent")) ?? 0, basis: zahl(txt(t, "BasisAmount")), betrag: zahl(txt(t, "CalculatedAmount")), grund: txt(t, "ExemptionReason") }));
  const zm = kind(st, "SpecifiedTradeSettlementPaymentMeans");
  return {
    format: "CII", profil: txt(w, "ExchangedDocumentContext", "GuidelineSpecifiedDocumentContextParameter", "ID"),
    nummer: txt(doc, "ID"), typ: txt(doc, "TypeCode"), datum: datumIso(txt(doc, "IssueDateTime", "DateTimeString")),
    notizen: kinder(doc, "IncludedNote").map(n => txt(n, "Content")).filter(Boolean),
    verkaeufer: partei(kind(ag, "SellerTradeParty")), kaeufer: partei(kind(ag, "BuyerTradeParty")),
    kaeuferReferenz: txt(ag, "BuyerReference"), bestellnummer: txt(ag, "BuyerOrderReferencedDocument", "IssuerAssignedID"),
    vertragsnummer: txt(ag, "ContractReferencedDocument", "IssuerAssignedID"), projekt: txt(ag, "SpecifiedProcuringProject", "Name") || txt(ag, "SpecifiedProcuringProject", "ID"),
    vorrechnung: txt(st, "InvoiceReferencedDocument", "IssuerAssignedID"),
    waehrung: txt(st, "InvoiceCurrencyCode") || "EUR",
    leistungVon: datumIso(txt(st, "BillingSpecifiedPeriod", "StartDateTime", "DateTimeString")), leistungBis: datumIso(txt(st, "BillingSpecifiedPeriod", "EndDateTime", "DateTimeString")),
    faellig: datumIso(txt(st, "SpecifiedTradePaymentTerms", "DueDateDateTime", "DateTimeString")), zahlungsbedingung: txt(st, "SpecifiedTradePaymentTerms", "Description"),
    iban: txt(zm, "PayeePartyCreditorFinancialAccount", "IBANID"), bic: txt(zm, "PayeeSpecifiedCreditorFinancialInstitution", "BICID"),
    steuern,
    zuAbschlaege: kinder(st, "SpecifiedTradeAllowanceCharge").map(a => ({ zuschlag: txt(a, "ChargeIndicator", "Indicator") === "true", betrag: zahl(txt(a, "ActualAmount")), grund: txt(a, "Reason") })),
    summen: { positionen: zahl(txt(summe, "LineTotalAmount")), netto: zahl(txt(summe, "TaxBasisTotalAmount")), steuer: zahl(kinder(summe, "TaxTotalAmount")[0]?.text), brutto: zahl(txt(summe, "GrandTotalAmount")), vorausbezahlt: zahl(txt(summe, "TotalPrepaidAmount")), zahlbetrag: zahl(txt(summe, "DuePayableAmount")) },
    positionen: kinder(tx, "IncludedSupplyChainTradeLineItem").map(p => {
      const menge = kind(p, "SpecifiedLineTradeDelivery", "BilledQuantity");
      const preis = kind(p, "SpecifiedLineTradeAgreement", "NetPriceProductTradePrice");
      const basis = zahl(kind(preis, "BasisQuantity")?.text) || 1;
      return { nr: txt(p, "AssociatedDocumentLineDocument", "LineID"), artikel: txt(p, "SpecifiedTradeProduct", "SellerAssignedID"), kundenArtikel: txt(p, "SpecifiedTradeProduct", "BuyerAssignedID"),
        text: txt(p, "SpecifiedTradeProduct", "Name"), beschreibung: txt(p, "SpecifiedTradeProduct", "Description"),
        menge: zahl(menge?.text), einheit: einheitLesbar(menge?.attr.unitCode), ep: zahl(txt(preis, "ChargeAmount")) == null ? null : zahl(txt(preis, "ChargeAmount")) / basis,
        betrag: zahl(txt(p, "SpecifiedLineTradeSettlement", "SpecifiedTradeSettlementLineMonetarySummation", "LineTotalAmount")),
        steuersatz: zahl(txt(p, "SpecifiedLineTradeSettlement", "ApplicableTradeTax", "RateApplicablePercent")) };
    }),
  };
}

function ublLesen(w) {
  const gutschrift = w.name === "CreditNote";
  const partei = p => { const x = kind(p, "Party"); return x && ({
    name: txt(x, "PartyLegalEntity", "RegistrationName") || txt(x, "PartyName", "Name"), strasse: txt(x, "PostalAddress", "StreetName"), plz: txt(x, "PostalAddress", "PostalZone"), ort: txt(x, "PostalAddress", "CityName"),
    ust_id: kinder(x, "PartyTaxScheme").find(s => txt(s, "TaxScheme", "ID") === "VAT") ? txt(kinder(x, "PartyTaxScheme").find(s => txt(s, "TaxScheme", "ID") === "VAT"), "CompanyID") : "",
    steuernummer: kinder(x, "PartyTaxScheme").find(s => txt(s, "TaxScheme", "ID") !== "VAT") ? txt(kinder(x, "PartyTaxScheme").find(s => txt(s, "TaxScheme", "ID") !== "VAT"), "CompanyID") : "",
    email: txt(x, "EndpointID") || txt(x, "Contact", "ElectronicMail"),
  }); };
  const summe = kind(w, "LegalMonetaryTotal");
  const steuer = kind(w, "TaxTotal");
  const zeilen = kinder(w, gutschrift ? "CreditNoteLine" : "InvoiceLine");
  return {
    format: "UBL", profil: txt(w, "CustomizationID"), nummer: txt(w, "ID"), typ: txt(w, gutschrift ? "CreditNoteTypeCode" : "InvoiceTypeCode") || (gutschrift ? "381" : "380"), datum: datumIso(txt(w, "IssueDate")),
    notizen: kinder(w, "Note").map(n => n.text.trim()).filter(Boolean),
    verkaeufer: partei(kind(w, "AccountingSupplierParty")), kaeufer: partei(kind(w, "AccountingCustomerParty")),
    kaeuferReferenz: txt(w, "BuyerReference"), bestellnummer: txt(w, "OrderReference", "ID"), vertragsnummer: txt(w, "ContractDocumentReference", "ID"), projekt: txt(w, "ProjectReference", "ID"),
    vorrechnung: txt(w, "BillingReference", "InvoiceDocumentReference", "ID"), waehrung: txt(w, "DocumentCurrencyCode") || "EUR",
    leistungVon: datumIso(txt(w, "InvoicePeriod", "StartDate")), leistungBis: datumIso(txt(w, "InvoicePeriod", "EndDate")),
    faellig: datumIso(txt(w, "DueDate") || txt(w, "PaymentMeans", "PaymentDueDate")), zahlungsbedingung: txt(w, "PaymentTerms", "Note"),
    iban: txt(w, "PaymentMeans", "PayeeFinancialAccount", "ID"), bic: txt(w, "PaymentMeans", "PayeeFinancialAccount", "FinancialInstitutionBranch", "ID"),
    steuern: kinder(steuer, "TaxSubtotal").map(t => ({ kategorie: txt(t, "TaxCategory", "ID"), satz: zahl(txt(t, "TaxCategory", "Percent")) ?? 0, basis: zahl(txt(t, "TaxableAmount")), betrag: zahl(txt(t, "TaxAmount")), grund: txt(t, "TaxCategory", "TaxExemptionReason") })),
    zuAbschlaege: kinder(w, "AllowanceCharge").map(a => ({ zuschlag: txt(a, "ChargeIndicator") === "true", betrag: zahl(txt(a, "Amount")), grund: txt(a, "AllowanceChargeReason") })),
    summen: { positionen: zahl(txt(summe, "LineExtensionAmount")), netto: zahl(txt(summe, "TaxExclusiveAmount")), steuer: zahl(txt(steuer, "TaxAmount")), brutto: zahl(txt(summe, "TaxInclusiveAmount")), vorausbezahlt: zahl(txt(summe, "PrepaidAmount")), zahlbetrag: zahl(txt(summe, "PayableAmount")) },
    positionen: zeilen.map(p => {
      const menge = kind(p, gutschrift ? "CreditedQuantity" : "InvoicedQuantity");
      const preis = kind(p, "Price"), basis = zahl(txt(preis, "BaseQuantity")) || 1;
      return { nr: txt(p, "ID"), artikel: txt(p, "Item", "SellersItemIdentification", "ID"), kundenArtikel: txt(p, "Item", "BuyersItemIdentification", "ID"),
        text: txt(p, "Item", "Name"), beschreibung: txt(p, "Item", "Description"), menge: zahl(menge?.text), einheit: einheitLesbar(menge?.attr.unitCode),
        ep: zahl(txt(preis, "PriceAmount")) == null ? null : zahl(txt(preis, "PriceAmount")) / basis, betrag: zahl(txt(p, "LineExtensionAmount")),
        steuersatz: zahl(txt(p, "Item", "ClassifiedTaxCategory", "Percent")) };
    }),
  };
}

export function eRechnungParsen(xmlText) {
  const w = xmlLesen(String(xmlText || "").replace(/^﻿/, ""));
  if (!w) throw new Error("Keine XML-Daten gefunden.");
  let r;
  if (w.name === "CrossIndustryInvoice") r = ciiLesen(w);
  else if (w.name === "Invoice" || w.name === "CreditNote") r = ublLesen(w);
  else throw new Error(`Unbekanntes Format (${w.name}). Erwartet wird eine XRechnung oder ZUGFeRD-Rechnung.`);
  r.art = ART[r.typ] || "rechnung";
  r.gutschrift = r.art === "gutschrift";
  r.umkehr = r.steuern.some(s => s.kategorie === "AE");
  r.steuersatz = r.steuern.length === 1 ? r.steuern[0].satz : Math.max(0, ...r.steuern.map(s => s.satz));
  r.hinweise = eRechnungPlausibel(r);
  return r;
}

// Rechenregeln der EN 16931 nachrechnen; Abweichungen als Hinweis, nicht als Fehler.
export function eRechnungPlausibel(r) {
  const h = [];
  const c = x => Math.round((Number(x) || 0) * 100);
  const s = r.summen;
  if (!r.nummer) h.push("Rechnungsnummer fehlt.");
  if (!r.datum) h.push("Rechnungsdatum fehlt.");
  if (!r.verkaeufer?.name) h.push("Rechnungssteller fehlt.");
  if (s.positionen != null && r.positionen.length && Math.abs(r.positionen.reduce((a, p) => a + c(p.betrag), 0) - c(s.positionen)) > 1) h.push("Die Positionssumme stimmt nicht mit der Summe im Kopf überein.");
  if (s.netto != null && s.steuer != null && s.brutto != null && Math.abs(c(s.netto) + c(s.steuer) - c(s.brutto)) > 1) h.push("Netto + Steuer ergibt nicht den Bruttobetrag.");
  const steuerSumme = r.steuern.reduce((a, t) => a + c(t.betrag), 0);
  if (s.steuer != null && r.steuern.length && Math.abs(steuerSumme - c(s.steuer)) > 1) h.push("Die Steuerbeträge je Satz ergeben nicht die Steuersumme.");
  for (const t of r.steuern) if (t.basis != null && t.betrag != null && Math.abs(Math.round(c(t.basis) * t.satz / 100) - c(t.betrag)) > 1) h.push(`Steuer zu ${t.satz} % ist falsch berechnet.`);
  return h;
}

// ── Datei erkennen: XML direkt, PDF mit eingebetteter XML (ZUGFeRD/Factur-X) ──
const XML_NAMEN = /^(factur-x|zugferd-invoice|xrechnung|ZUGFeRD-invoice|order-x)\.xml$/i;
export async function eRechnungAusDatei(datei) {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const anfang = new TextDecoder("latin1").decode(bytes.slice(0, 1024)).replace(/^﻿|^ï»¿/, "").trimStart();
  if (anfang.startsWith("<")) return { ...eRechnungParsen(new TextDecoder("utf-8").decode(bytes)), quelle: "xml" };
  if (anfang.startsWith("%PDF")) {
    const xml = await xmlAusPdf(bytes);
    return xml ? { ...eRechnungParsen(xml), quelle: "pdf" } : null;
  }
  return null;
}

export async function xmlAusPdf(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } = await import("pdf-lib");
  let doc;
  try { doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); } catch { return null; }
  const dateien = [];
  const specLesen = spec => {
    if (!(spec instanceof PDFDict)) return;
    const name = (spec.lookup(PDFName.of("UF")) || spec.lookup(PDFName.of("F")))?.decodeText?.() || "";
    const ef = spec.lookup(PDFName.of("EF"));
    const strom = ef instanceof PDFDict ? (ef.lookup(PDFName.of("F")) || ef.lookup(PDFName.of("UF"))) : null;
    if (strom instanceof PDFRawStream) dateien.push({ name, strom });
  };
  const baum = knoten => {
    if (!(knoten instanceof PDFDict)) return;
    const namen = knoten.lookup(PDFName.of("Names"));
    if (namen instanceof PDFArray) for (let i = 1; i < namen.size(); i += 2) specLesen(namen.lookup(i));
    const kids = knoten.lookup(PDFName.of("Kids"));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) baum(kids.lookup(i));
  };
  const names = doc.catalog.lookup(PDFName.of("Names"));
  if (names instanceof PDFDict) baum(names.lookup(PDFName.of("EmbeddedFiles")));
  const af = doc.catalog.lookup(PDFName.of("AF"));
  if (af instanceof PDFArray) for (let i = 0; i < af.size(); i++) specLesen(af.lookup(i));
  const treffer = dateien.find(d => XML_NAMEN.test(d.name)) || dateien.find(d => /\.xml$/i.test(d.name));
  if (!treffer) return null;
  return new TextDecoder("utf-8").decode(decodePDFRawStream(treffer.strom).decode());
}

// ── Zuordnung zu Vergabepositionen (NU-Rechnung) ──
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
const ozNorm = s => String(s || "").replace(/\s+/g, "").replace(/^0+(?=\d)/, "").replace(/\.0+(?=\d)/g, ".");
function aehnlich(a, b) {
  const wa = new Set(norm(a).split(" ").filter(w => w.length > 2)), wb = new Set(norm(b).split(" ").filter(w => w.length > 2));
  if (!wa.size || !wb.size) return 0;
  let n = 0; for (const w of wa) if (wb.has(w)) n++;
  return n / Math.max(wa.size, wb.size);
}
const einheitGleich = (a, b) => norm(a).replace(/\s/g, "").replace("qm", "m2").replace("²", "2") === norm(b).replace(/\s/g, "").replace("qm", "m2").replace("²", "2");

// zeilen: [{ key, oz, kurztext, einheit }]; vorherKum: Map key → kumulierte Menge der letzten NU-Rechnung
// Liefert kumulierte Mengen (wie die NU-Prüfung sie erwartet).
export function eRechnungZuordnen(r, zeilen, { vorherKum = new Map() } = {}) {
  const positionen = [], offen = [];
  const nachOz = new Map((zeilen || []).filter(z => z.oz).map(z => [ozNorm(z.oz), z]));
  const vergeben = new Set();
  for (const p of r.positionen) {
    let z = [p.kundenArtikel, p.artikel, p.text.match(/^\s*([\d.]+)\s/)?.[1]].map(ozNorm).map(o => o && nachOz.get(o)).find(Boolean);
    if (!z) {
      const best = (zeilen || []).map(x => ({ x, s: aehnlich(p.text, x.kurztext) + (einheitGleich(p.einheit, x.einheit) ? 0.2 : 0) })).sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 0.5) z = best.x;
    }
    if (!z || p.menge == null || p.ep == null) { offen.push(p); continue; }
    const delta = r.gutschrift ? -p.menge : p.menge;
    const vorhanden = positionen.find(x => x.key === z.key);
    if (vorhanden) { vorhanden.mengeDiese += delta; continue; }
    vergeben.add(z.key);
    positionen.push({ key: z.key, mengeDiese: delta, ep: Math.round(p.ep * 100) / 100 });
  }
  const kumuliert = r.art === "abschlag" || r.art === "teilschluss" || r.art === "schluss";
  return {
    positionen: positionen.map(p => ({ key: p.key, ep: p.ep, menge: Math.round(((kumuliert ? (vorherKum.get(p.key) || 0) : 0) + p.mengeDiese) * 1000) / 1000 })),
    offen,
  };
}
