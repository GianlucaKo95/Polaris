// ZUGFeRD 2 / Factur-X, Profil EN 16931: Rechnung als PDF/A-3b mit der
// eingebetteten Rechnungs-XML (factur-x.xml). Der Empfänger kann das PDF
// lesen wie jede Rechnung, seine Buchhaltung liest die XML.
//
// Die Seiten sind Bilder aus dem bestehenden Rechnungsdruck (html2canvas).
// Damit enthält das PDF keine Schriften, die eingebettet werden müssten.
// PDF/A-3b verlangt außerdem: Farbprofil (OutputIntent), XMP-Metadaten mit
// pdfaid und Factur-X-Erweiterung, Datei-ID im Trailer und die XML als
// zugeordnete Datei (AF) mit AFRelationship.

import { PDFDocument, PDFName, PDFHexString, AFRelationship, pushGraphicsState, popGraphicsState, beginText, endText, setFontAndSize,
  setTextRenderingMode, TextRenderingMode, setTextMatrix, showText, setCharacterSqueeze } from "pdf-lib";
import { XRECHNUNG_ID } from "./eRechnung.js";

export const EN16931_ID = "urn:cen.eu:en16931:2017";
export const FACTURX_DATEI = "factur-x.xml";

// Die XRechnung-XML auf das ZUGFeRD-Profil EN 16931 umstellen (gleicher Inhalt).
export const zugferdXml = cii => cii.replace(XRECHNUNG_ID, EN16931_ID);

// ── sRGB-Farbprofil (ICC v2, Monitor), Gamma 2,2, Primärfarben auf D50 angepasst ──
export function srgbIcc() {
  const s15 = x => { const v = Math.round(x * 65536); return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; };
  const u32 = x => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
  const ascii = s => [...s].map(c => c.charCodeAt(0));
  const pad4 = a => { while (a.length % 4) a.push(0); return a; };
  const xyz = (x, y, z) => [...ascii("XYZ "), 0, 0, 0, 0, ...s15(x), ...s15(y), ...s15(z)];
  const text = "sRGB IEC61966-2.1 (Polaris)";
  const desc = pad4([...ascii("desc"), 0, 0, 0, 0, ...u32(text.length + 1), ...ascii(text), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(67).fill(0)]);
  const cprt = pad4([...ascii("text"), 0, 0, 0, 0, ...ascii("No copyright, use freely"), 0]);
  const kurve = [...ascii("curv"), 0, 0, 0, 0, ...u32(1), 0x02, 0x33, 0, 0]; // Gamma 2,2 (u8Fixed8)
  const tags = [
    ["desc", desc], ["cprt", cprt], ["wtpt", xyz(0.9642, 1, 0.8249)],
    ["rXYZ", xyz(0.4360747, 0.2225045, 0.0139322)], ["gXYZ", xyz(0.3850649, 0.7168786, 0.0971045)], ["bXYZ", xyz(0.1430804, 0.0606169, 0.7141733)],
    ["rTRC", kurve], ["gTRC", kurve], ["bTRC", kurve],
  ];
  const tabelleLaenge = 4 + tags.length * 12;
  let offset = 128 + tabelleLaenge;
  const eintraege = [], daten = [];
  const geteilt = new Map();
  for (const [sig, d] of tags) {
    if (geteilt.has(d)) { eintraege.push([...ascii(sig), ...u32(geteilt.get(d)), ...u32(d.length)]); continue; }
    geteilt.set(d, offset);
    eintraege.push([...ascii(sig), ...u32(offset), ...u32(d.length)]);
    daten.push(...d); offset += d.length;
  }
  const groesse = offset;
  const kopf = [
    ...u32(groesse), 0, 0, 0, 0, 0x02, 0x10, 0, 0, ...ascii("mntr"), ...ascii("RGB "), ...ascii("XYZ "),
    0x07, 0xea, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, // 2026-01-01
    ...ascii("acsp"), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, // Rendering intent
    ...s15(0.9642), ...s15(1), ...s15(0.8249), 0, 0, 0, 0,
  ];
  while (kopf.length < 128) kopf.push(0);
  return Uint8Array.from([...kopf, ...u32(tags.length), ...eintraege.flat(), ...daten]);
}

const xmlEsc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isoOhneMs = d => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function xmpMetadaten({ titel, autor, datum }) {
  const d = isoOhneMs(datum);
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(titel)}</rdf:li></rdf:Alt></dc:title>${autor ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(autor)}</rdf:li></rdf:Seq></dc:creator>` : ""}</rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Polaris</xmp:CreatorTool><xmp:CreateDate>${d}</xmp:CreateDate><xmp:ModifyDate>${d}</xmp:ModifyDate><xmp:MetadataDate>${d}</xmp:MetadataDate></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>Polaris (pdf-lib)</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${FACTURX_DATEI}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
<pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
<pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix>
<pdfaSchema:property><rdf:Seq>
<rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description></rdf:li>
<rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE or ORDER</pdfaProperty:description></rdf:li>
<rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description></rdf:li>
<rdf:li rdf:parseType="Resource"><pdfaProperty:name>ConformanceLevel</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description></rdf:li>
</rdf:Seq></pdfaSchema:property>
</rdf:li></rdf:Bag></pdfaExtension:schemas>
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

// seiten: [{ jpeg: Uint8Array, breiteMm, hoeheMm, texte?: [{ text, xMm, yMm, wMm, hMm, groesseMm }] }]
// A4-Seiten, Bild oben bündig. Mit schrift (TTF-Bytes) kommt eine unsichtbare
// Textebene über das Bild (Darstellungsmodus 3): Text ist durchsuchbar und
// markierbar, das Aussehen bleibt das des Rechnungsdrucks. Die Schrift wird
// als Teilmenge eingebettet, wie PDF/A es verlangt.
export async function zugferdPdf({ seiten, xml, titel = "Rechnung", autor = "", datum = new Date(), schrift = null }) {
  if (!seiten?.length) throw new Error("Keine Seiten für das PDF");
  const doc = await PDFDocument.create({ updateMetadata: false });
  const mmZuPt = 72 / 25.4;
  let font = null;
  if (schrift && seiten.some(s => s.texte?.length)) {
    const { default: fontkit } = await import("@pdf-lib/fontkit");
    doc.registerFontkit(fontkit);
    font = await doc.embedFont(schrift, { subset: true });
  }
  for (const s of seiten) {
    const seite = doc.addPage([210 * mmZuPt, 297 * mmZuPt]);
    const bild = await doc.embedJpg(s.jpeg);
    const h = (s.hoeheMm ?? 297) * mmZuPt;
    seite.drawImage(bild, { x: 0, y: 297 * mmZuPt - h, width: (s.breiteMm ?? 210) * mmZuPt, height: h });
    if (font && s.texte?.length) textEbene(seite, font, s.texte, mmZuPt);
  }
  const ctx = doc.context;
  // Info-Verzeichnis passend zu den XMP-Daten
  doc.setTitle(titel); if (autor) doc.setAuthor(autor); doc.setCreator("Polaris"); doc.setProducer("Polaris (pdf-lib)");
  doc.setCreationDate(datum); doc.setModificationDate(datum);
  // XMP (unkomprimiert)
  const xmp = ctx.stream(new TextEncoder().encode(xmpMetadaten({ titel, autor, datum })), { Type: "Metadata", Subtype: "XML" });
  doc.catalog.set(PDFName.of("Metadata"), ctx.register(xmp));
  // Farbprofil
  const icc = ctx.flateStream(srgbIcc(), { N: 3 });
  const intent = ctx.obj({ Type: "OutputIntent", S: "GTS_PDFA1", OutputConditionIdentifier: PDFHexString.fromText("sRGB IEC61966-2.1"), Info: PDFHexString.fromText("sRGB IEC61966-2.1"), DestOutputProfile: ctx.register(icc) });
  doc.catalog.set(PDFName.of("OutputIntents"), ctx.obj([ctx.register(intent)]));
  // Rechnungs-XML als zugeordnete Datei
  await doc.attach(new TextEncoder().encode(xml), FACTURX_DATEI, {
    mimeType: "text/xml", description: "Rechnungsdaten nach EN 16931 (ZUGFeRD/Factur-X)",
    creationDate: datum, modificationDate: datum, afRelationship: AFRelationship.Alternative,
  });
  // Datei-ID im Trailer
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  return doc.save({ useObjectStreams: false });
}

function textEbene(seite, font, texte, mmZuPt) {
  seite.setFont(font);
  const schluessel = seite.fontKey;
  const hoehe = seite.getHeight();
  const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  for (const t of texte) {
    const text = [...String(t.text)].filter(c => { try { font.encodeText(c); return true; } catch { return false; } }).join("");
    if (!text.trim()) continue;
    const groesse = Math.max(1, (t.hMm || t.groesseMm || 3) * 0.8 * mmZuPt);
    const breite = font.widthOfTextAtSize(text, groesse);
    const ziel = (t.wMm || 0) * mmZuPt;
    // Grundlinie etwa bei 80 % der Zeilenbox
    const x = t.xMm * mmZuPt, y = hoehe - (t.yMm + (t.hMm || 3) * 0.8) * mmZuPt;
    ops.push(setFontAndSize(schluessel, groesse), setCharacterSqueeze(breite > 0 && ziel > 0 ? Math.max(10, Math.min(400, ziel / breite * 100)) : 100),
      setTextMatrix(1, 0, 0, 1, x, y), showText(font.encodeText(text)));
  }
  ops.push(endText(), popGraphicsState());
  seite.pushOperators(...ops);
}
