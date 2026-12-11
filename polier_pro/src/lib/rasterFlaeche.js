// Fläche per Klick auf gescannten Plänen und Fotos von Plänen.
// Vorgehen wie ein Farbeimer: dunkle Linien sind Grenzen, kleine Lücken
// (Türen, Strichlinien, Scanfehler) werden vorher geschlossen; von der
// Klickstelle aus wird die helle Fläche gefüllt und ihr Umriss als Polygon
// zurückgegeben. Läuft auf einer verkleinerten Kopie (höchstens maxPx).
//
// bild: { width, height, data } (RGBA wie ImageData)

export function graustufen({ width, height, data }) {
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000 | 0;
  return g;
}

// Schwelle nach Otsu, nach unten begrenzt, damit graue Schraffuren hell bleiben
export function schwelleOtsu(g) {
  const h = new Array(256).fill(0);
  for (const v of g) h[v]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
  let sB = 0, wB = 0, best = 0, schwelle = 128;
  for (let t = 0; t < 256; t++) {
    wB += h[t]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sB += t * h[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; schwelle = t; }
  }
  return Math.min(schwelle, 170);
}

// Quadratische Dilatation in zwei Durchgängen (zeilen- und spaltenweise)
export function dilatieren(maske, w, h, r) {
  if (r <= 0) return maske;
  const zw = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let letzte = -Infinity;
    for (let x = 0; x < w; x++) { if (maske[y * w + x]) letzte = x; if (x - letzte <= r) zw[y * w + x] = 1; }
    letzte = Infinity;
    for (let x = w - 1; x >= 0; x--) { if (maske[y * w + x]) letzte = x; if (letzte - x <= r) zw[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let letzte = -Infinity;
    for (let y = 0; y < h; y++) { if (zw[y * w + x]) letzte = y; if (y - letzte <= r) out[y * w + x] = 1; }
    letzte = Infinity;
    for (let y = h - 1; y >= 0; y--) { if (zw[y * w + x]) letzte = y; if (letzte - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

function fuellen(wand, w, h, sx, sy, max) {
  const f = new Uint8Array(w * h);
  const st = [sy * w + sx];
  f[st[0]] = 1;
  let n = 0, rand = false;
  while (st.length) {
    const i = st.pop(); n++;
    if (n > max) return { f, n, rand: true };
    const x = i % w, y = (i / w) | 0;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) rand = true;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !f[j] && !wand[j]) { f[j] = 1; st.push(j); }
    }
  }
  return { f, n, rand };
}

// Außenkontur einer Maske (Moore-Nachbarschaft), Start am obersten linken Pixel
function kontur(m, w, h) {
  let s = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { s = i; break; }
  if (s < 0) return [];
  const dx = [1, 1, 0, -1, -1, -1, 0, 1], dy = [0, 1, 1, 1, 0, -1, -1, -1];
  const an = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x];
  let x = s % w, y = (s / w) | 0, d = 6;
  const pts = [];
  const x0 = x, y0 = y;
  for (let schritte = 0; schritte < 4 * m.length; schritte++) {
    pts.push({ x, y });
    let gefunden = false;
    for (let k = 0; k < 8; k++) {
      const nd = (d + 6 + k) % 8;
      if (an(x + dx[nd], y + dy[nd])) { x += dx[nd]; y += dy[nd]; d = nd; gefunden = true; break; }
    }
    if (!gefunden || (x === x0 && y === y0)) break;
  }
  return pts;
}

export function vereinfachen(pts, eps) {
  if (pts.length < 3) return pts;
  const dp = (a, b) => {
    let maxD = 0, idx = -1;
    const [p, q] = [pts[a], pts[b]], L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((q.x - p.x) * (p.y - pts[i].y) - (p.x - pts[i].x) * (q.y - p.y)) / L;
      if (d > maxD) { maxD = d; idx = i; }
    }
    return maxD > eps ? [...dp(a, idx).slice(0, -1), ...dp(idx, b)] : [pts[a], pts[b]];
  };
  // geschlossener Zug: am weitesten entfernten Punkt teilen
  let fern = 0, dmax = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y); if (d > dmax) { dmax = d; fern = i; } }
  const a = dp(0, fern), b = dp(fern, pts.length - 1);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

const flaeche = pts => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;

// punkt in Bildkoordinaten; luecke in Bildpixeln (Standard: 0,4 % der Bildgröße)
export function flaecheAusBild(bild, punkt, { maxPx = 2000, luecke = null, schwelle = null } = {}) {
  const f = Math.min(1, maxPx / Math.max(bild.width, bild.height));
  const w = Math.max(1, Math.round(bild.width * f)), h = Math.max(1, Math.round(bild.height * f));
  const g0 = graustufen(bild);
  // verkleinern (Minimum je Block, damit dünne Linien erhalten bleiben)
  const g = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < bild.height; y++) for (let x = 0; x < bild.width; x++) {
    const j = Math.min(h - 1, (y * f) | 0) * w + Math.min(w - 1, (x * f) | 0);
    const v = g0[y * bild.width + x]; if (v < g[j]) g[j] = v;
  }
  const t = schwelle ?? schwelleOtsu(g);
  let wand = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) wand[i] = g[i] <= t ? 1 : 0;
  const r = Math.max(1, Math.round((luecke ?? Math.max(w, h) * 0.004) * (luecke == null ? 1 : f)));
  wand = dilatieren(wand, w, h, r);
  const sx = Math.min(w - 1, Math.max(0, Math.round(punkt.x * f))), sy = Math.min(h - 1, Math.max(0, Math.round(punkt.y * f)));
  if (wand[sy * w + sx]) return { fehler: "Die Klickstelle liegt auf einer Linie. Bitte in die Fläche klicken." };
  const { f: fuell, rand } = fuellen(wand, w, h, sx, sy, w * h * 0.6);
  if (rand) return { fehler: "Die Fläche ist nicht geschlossen. Bitte den Umriss mit dem Werkzeug „Fläche“ von Hand setzen." };
  // Dilatation zurücknehmen: gefüllte Fläche um r erweitern (bis zur Innenkante der Linie = lichtes Maß)
  const voll = dilatieren(fuell, w, h, r);
  const pts = vereinfachen(kontur(voll, w, h), 1.2).map(p => ({ x: (p.x + 0.5) / f, y: (p.y + 0.5) / f }));
  if (pts.length < 3) return { fehler: "Keine Fläche erkannt." };
  return { punkte: pts, flaechePx: flaeche(pts), schwelle: t, luecke: r / f };
}
