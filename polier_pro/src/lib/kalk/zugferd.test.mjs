import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { srgbIcc, zugferdPdf, zugferdXml, xmpMetadaten, EN16931_ID } from "./zugferd.js";
import { XRECHNUNG_ID } from "./eRechnung.js";

const JPEG = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKAP/2Q=="), c => c.charCodeAt(0));
const XML = `<?xml version="1.0" encoding="UTF-8"?><rsm:CrossIndustryInvoice><ram:ID>${XRECHNUNG_ID}</ram:ID></rsm:CrossIndustryInvoice>`;

test("ICC-Profil: gültiger Kopf, RGB, Monitorklasse, Länge stimmt", () => {
  const p = srgbIcc();
  const dv = new DataView(p.buffer);
  assert.equal(dv.getUint32(0), p.length);
  const txt = (o, n) => String.fromCharCode(...p.slice(o, o + n));
  assert.equal(txt(12, 4), "mntr");
  assert.equal(txt(16, 4), "RGB ");
  assert.equal(txt(20, 4), "XYZ ");
  assert.equal(txt(36, 4), "acsp");
  assert.equal(dv.getUint32(128), 9);
  for (let i = 0; i < 9; i++) { const off = dv.getUint32(132 + i * 12 + 4), len = dv.getUint32(132 + i * 12 + 8); assert.ok(off + len <= p.length && off % 4 === 0); }
});

test("XML wird auf das Profil EN 16931 umgestellt", () => {
  assert.ok(zugferdXml(XML).includes(`>${EN16931_ID}<`));
  assert.ok(!zugferdXml(XML).includes("xrechnung"));
});

test("XMP: PDF/A-3B und Factur-X-Angaben", () => {
  const x = xmpMetadaten({ titel: "AR-1 & Co", autor: "Musterdach", datum: new Date("2026-12-11T10:00:00Z") });
  assert.match(x, /<pdfaid:part>3<\/pdfaid:part><pdfaid:conformance>B</);
  assert.match(x, /<fx:DocumentFileName>factur-x.xml</);
  assert.match(x, /<fx:ConformanceLevel>EN 16931</);
  assert.match(x, /AR-1 &amp; Co/);
  assert.match(x, /2026-12-11T10:00:00Z/);
});

test("PDF: Seiten, Metadaten, Farbprofil, eingebettete XML, Datei-ID", async () => {
  const bytes = await zugferdPdf({ seiten: [{ jpeg: JPEG, breiteMm: 210, hoeheMm: 297 }, { jpeg: JPEG, breiteMm: 210, hoeheMm: 120 }], xml: zugferdXml(XML), titel: "AR-1", autor: "Musterdach", datum: new Date("2026-12-11T10:00:00Z") });
  const kopf = new TextDecoder("latin1").decode(bytes.slice(0, 20));
  assert.match(kopf, /^%PDF-1\.7/);
  assert.ok([...bytes.slice(9, 15)].filter(b => b > 127).length >= 4, "Binärkommentar");
  const roh = new TextDecoder("latin1").decode(bytes);
  assert.match(roh, /\/ID \[/);
  assert.doesNotMatch(roh, /\/Type \/Font/, "keine Schriften");
  assert.doesNotMatch(roh, /\/Encrypt/);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  assert.equal(doc.getPageCount(), 2);
  const kat = doc.catalog;
  const meta = kat.lookup(PDFName.of("Metadata"));
  assert.ok(!meta.dict.has(PDFName.of("Filter")), "XMP unkomprimiert");
  assert.match(new TextDecoder().decode(meta.contents), /pdfaid:part>3/);
  const oi = kat.lookup(PDFName.of("OutputIntents"), PDFArray).lookup(0, PDFDict);
  assert.equal(oi.get(PDFName.of("S")).toString(), "/GTS_PDFA1");
  const af = kat.lookup(PDFName.of("AF"), PDFArray);
  assert.equal(af.size(), 1);
  const spec = af.lookup(0, PDFDict);
  assert.equal(spec.get(PDFName.of("AFRelationship")).toString(), "/Alternative");
  assert.match(spec.get(PDFName.of("F")).toString(), /factur-x\.xml/);
  const ef = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F"), PDFRawStream);
  assert.equal(ef.dict.get(PDFName.of("Subtype")).toString(), "/text#2Fxml");
  assert.equal(new TextDecoder().decode(decodePDFRawStream(ef).decode()), zugferdXml(XML));
  assert.equal(doc.getTitle(), "AR-1");
  assert.equal(doc.getProducer(), "Polaris (pdf-lib)");
});

test("Unsichtbare Textebene mit eingebetteter Schrift (durchsuchbar)", async () => {
  const { readFileSync } = await import("node:fs");
  const schrift = readFileSync(new URL("../../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf", import.meta.url));
  const texte = [{ text: "Abschlagsrechnung AR-2026-001", xMm: 20, yMm: 20, wMm: 80, hMm: 6 }, { text: "Summe 1.234,56 € · m² ✓", xMm: 20, yMm: 30, wMm: 60, hMm: 4 }];
  const bytes = await zugferdPdf({ seiten: [{ jpeg: JPEG, texte }], xml: "<x/>", titel: "T", schrift: new Uint8Array(schrift) });
  const roh = new TextDecoder("latin1").decode(bytes);
  assert.match(roh, /\/FontFile2/, "Schrift eingebettet");
  assert.match(roh, /\/ToUnicode/);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const seite = await doc.getPage(1);
  const text = (await seite.getTextContent()).items.map(i => i.str).join(" ");
  assert.match(text, /Abschlagsrechnung AR-2026-001/);
  assert.match(text, /1\.234,56 € · m²/);
  const ops = await seite.getOperatorList();
  assert.ok(ops.fnArray.includes(pdfjs.OPS.setTextRenderingMode), "Darstellungsmodus gesetzt");
  assert.ok(ops.argsArray.some((a, i) => ops.fnArray[i] === pdfjs.OPS.setTextRenderingMode && a[0] === 3), "unsichtbar");
  assert.ok(bytes.length < 120000, `Teilmenge statt ganzer Schrift (${bytes.length} Bytes)`);
});
