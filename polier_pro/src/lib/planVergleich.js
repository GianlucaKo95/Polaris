// Zwei Planstände übereinanderlegen: unverändert grau, nur im alten Stand rot
// (entfallen), nur im neuen Stand grün (neu). Funktioniert für Bilder und die
// erste bzw. gewählte Seite einer PDF; beide Stände werden auf dieselbe Größe
// gebracht, gleiche Blattgröße vorausgesetzt.

export const FARBEN = { gleich: [120, 124, 132], alt: [217, 45, 32], neu: [3, 152, 85] };
const SCHWELLE = 170;          // Helligkeit, ab der ein Pixel als Linie zählt

// Kern ohne Browser, testbar: zwei RGBA-Puffer gleicher Größe → Ergebnis-RGBA
export function differenz(a, b, breite, hoehe) {
  const aus = new Uint8ClampedArray(breite * hoehe * 4);
  let entfallen = 0, neu = 0, linien = 0;
  for (let i = 0; i < breite * hoehe * 4; i += 4) {
    const la = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const lb = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
    const da = la < SCHWELLE && a[i + 3] > 0, db = lb < SCHWELLE && b[i + 3] > 0;
    let f = null;
    if (da && db) { f = FARBEN.gleich; linien++; }
    else if (da) { f = FARBEN.alt; entfallen++; linien++; }
    else if (db) { f = FARBEN.neu; neu++; linien++; }
    if (f) { aus[i] = f[0]; aus[i + 1] = f[1]; aus[i + 2] = f[2]; aus[i + 3] = 255; }
    else { aus[i] = 255; aus[i + 1] = 255; aus[i + 2] = 255; aus[i + 3] = 255; }
  }
  return { daten: aus, entfallen, neu, anteil: linien ? (entfallen + neu) / linien : 0 };
}

const istPdf = (blob, name = "") => /pdf/i.test(blob?.type || "") || /\.pdf$/i.test(name);

// Blob (Bild oder PDF) → Canvas mit weißem Hintergrund
export async function planCanvas(blob, { name = "", seite = 1, maxPx = 2400 } = {}) {
  let quelle, seiten = 1;
  if (istPdf(blob, name)) {
    const { pdfSeiteRendern } = await import("./pdfPlan.js");
    const r = await pdfSeiteRendern(blob, seite, maxPx);
    seiten = r.seiten;
    quelle = await bildLaden(r.url);
  } else {
    const url = URL.createObjectURL(blob);
    try { quelle = await bildLaden(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const f = Math.min(1, maxPx / Math.max(quelle.width, quelle.height));
  const c = document.createElement("canvas");
  c.width = Math.round(quelle.width * f); c.height = Math.round(quelle.height * f);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(quelle, 0, 0, c.width, c.height);
  return { canvas: c, seiten };
}

function bildLaden(src) {
  return new Promise((ok, nein) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => nein(new Error("Plan konnte nicht gelesen werden.")); i.src = src; });
}

// Vergleichsbild als Daten-URL plus Kennzahlen
export async function planeVergleichen(altBlob, neuBlob, { altName = "", neuName = "", seite = 1, maxPx = 2400 } = {}) {
  const [alt, neu] = await Promise.all([planCanvas(altBlob, { name: altName, seite, maxPx }), planCanvas(neuBlob, { name: neuName, seite, maxPx })]);
  const breite = neu.canvas.width, hoehe = neu.canvas.height;
  const bringen = c => {
    const x = document.createElement("canvas"); x.width = breite; x.height = hoehe;
    const g = x.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, breite, hoehe);
    g.drawImage(c, 0, 0, breite, hoehe);
    return g.getImageData(0, 0, breite, hoehe).data;
  };
  const r = differenz(bringen(alt.canvas), bringen(neu.canvas), breite, hoehe);
  const aus = document.createElement("canvas"); aus.width = breite; aus.height = hoehe;
  aus.getContext("2d").putImageData(new ImageData(r.daten, breite, hoehe), 0, 0);
  const ungleich = Math.abs(alt.canvas.width / alt.canvas.height - breite / hoehe) > 0.02;
  return {
    vergleich: aus.toDataURL("image/png"), alt: alt.canvas.toDataURL("image/jpeg", 0.85), neu: neu.canvas.toDataURL("image/jpeg", 0.85),
    seiten: Math.min(alt.seiten, neu.seiten), anteil: r.anteil, ungleicheBlattgroesse: ungleich,
  };
}

// Plan als Bild für die Mangel-Verortung (erste Seite, JPEG)
export async function planAlsBild(blob, name = "") {
  const { canvas } = await planCanvas(blob, { name, maxPx: 1800 });
  return canvas.toDataURL("image/jpeg", 0.8);
}
