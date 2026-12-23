// Word-Ausgabe eines Berichtsmodells (lib/berichte.js) mit der docx-Bibliothek.
// Bilder werden über ein Canvas einheitlich zu JPEG; Plan-Markierungen werden
// dabei eingezeichnet.
import { fussText } from "./berichte.js";

const TEXT = "16181D", GRAU = "555555";

async function bildAufbereiten(src, markierung, maxPx = 1400) {
  const img = await new Promise((ok, nein) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => ok(i); i.onerror = () => nein(new Error("Bild nicht ladbar")); i.src = src;
  });
  const f = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  if (markierung) {
    const r = Math.max(8, c.width / 80);
    g.beginPath(); g.arc(c.width * markierung.x / 100, c.height * markierung.y / 100, r, 0, Math.PI * 2);
    g.fillStyle = "#D92D20"; g.fill(); g.lineWidth = r / 3; g.strokeStyle = "#fff"; g.stroke();
  }
  const url = c.toDataURL("image/jpeg", 0.82);
  const bin = atob(url.split(",")[1]);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  return { bytes, breite: c.width, hoehe: c.height };
}

export async function berichtDocx(m, firma) {
  const d = await import("docx");
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun, Footer, Header, AlignmentType, BorderStyle, HeadingLevel } = d;
  const linie = { style: BorderStyle.SINGLE, size: 4, color: "DDDDDD" };
  const ohne = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const teile = [];

  teile.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: m.titel, bold: true, size: 34, color: TEXT })] }));
  teile.push(new Paragraph({ children: [new TextRun({ text: [m.projekt, m.ort].filter(Boolean).join(", "), color: GRAU, size: 20 })] }));
  teile.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: `Stand ${m.datum}`, color: GRAU, size: 20 })] }));

  for (const a of m.abschnitte) {
    if (a.ueberschrift) teile.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 80 }, children: [new TextRun({ text: a.ueberschrift, bold: true, size: 24, color: TEXT })] }));
    for (const p of a.absaetze || []) {
      teile.push(p
        ? new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: p, size: 21 })] })
        : new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "BBBBBB" } }, spacing: { after: 240 }, children: [] }));
    }
    if (a.tabelle) {
      const t = a.tabelle;
      const zelle = (text, i, kopf) => new TableCell({
        width: { size: t.breiten?.[i] || Math.round(100 / t.kopf.length), type: WidthType.PERCENTAGE },
        borders: { top: ohne, left: ohne, right: ohne, bottom: linie },
        children: [new Paragraph({ children: [new TextRun({ text: String(text ?? ""), size: kopf ? 18 : 20, color: kopf || (t.ohneKopf && i === 0) ? GRAU : TEXT })] })],
      });
      const zeilen = [...(t.ohneKopf ? [] : [new TableRow({ tableHeader: true, children: t.kopf.map((k, i) => zelle(k, i, true)) })]),
        ...t.zeilen.map(z => new TableRow({ children: z.map((c, i) => zelle(c, i, false)) }))];
      teile.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: zeilen }));
    }
    for (const b of a.bilder || []) {
      try {
        const x = await bildAufbereiten(b.src, b.markierung);
        const breite = Math.min(300, x.breite);
        teile.push(new Paragraph({ spacing: { before: 120 }, children: [new ImageRun({ type: "jpg", data: x.bytes, transformation: { width: breite, height: Math.round(breite * x.hoehe / x.breite) } })] }));
        teile.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: b.text || "", size: 17, color: GRAU })] }));
      } catch {
        teile.push(new Paragraph({ children: [new TextRun({ text: `[Bild nicht verfügbar: ${b.text || ""}]`, size: 17, color: GRAU })] }));
      }
    }
    if (a.unterschriften) {
      teile.push(new Paragraph({ spacing: { before: 600 }, children: [] }));
      teile.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: a.unterschriften.map(s => new TableCell({
        width: { size: 50, type: WidthType.PERCENTAGE }, borders: { top: { style: BorderStyle.SINGLE, size: 6, color: TEXT }, left: ohne, right: ohne, bottom: ohne },
        children: [new Paragraph({ children: [new TextRun({ text: `Ort, Datum, Unterschrift ${s}`, size: 17, color: GRAU })] })] })) })] }));
    }
  }

  let kopfBild = null;
  if (firma?.logo) { try { kopfBild = await bildAufbereiten(firma.logo, null, 600); } catch { /* ohne Logo */ } }
  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial" } } } },
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
      headers: kopfBild ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
        children: [new ImageRun({ type: "jpg", data: kopfBild.bytes, transformation: (() => { const w = Math.min(200, Math.round(48 * kopfBild.breite / kopfBild.hoehe)); return { width: w, height: Math.round(w * kopfBild.hoehe / kopfBild.breite) }; })() })] })] }) } : undefined,
      footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: fussText(firma), size: 16, color: "777777" })] })] }) },
      children: teile,
    }],
  });
  return Packer.toBlob(doc);
}
