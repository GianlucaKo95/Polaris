// Mengen aus der Geometrie eines IFC-Bauteils, wenn der CAD-Export keine
// Mengenangaben (Qto) mitliefert, und als Gegenprobe zu den exportierten
// Mengen. Arbeitet auf dem Dreiecksnetz von web-ifc in Weltkoordinaten
// (Meter, Y nach oben). Ohne WebAssembly testbar.

import { konvexeHuelle } from "./achsraster.js";

const dreieck = (p, a, b, c) => {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  return { flaeche: l / 2, nx: l ? nx / l : 0, ny: l ? ny / l : 0, nz: l ? nz / l : 0 };
};

function weitesterPunkt(p, von) {
  let best = 0, d = -1;
  for (let i = 0; i < p.length; i += 3) {
    const q = (p[i] - von[0]) ** 2 + (p[i + 1] - von[1]) ** 2 + (p[i + 2] - von[2]) ** 2;
    if (q > d) { d = q; best = i; }
  }
  return [[p[best], p[best + 1], p[best + 2]], Math.sqrt(d)];
}

// pos: Float32Array/Array xyz, idx: Dreiecksindizes
// flaecheOben: wahre Fläche der nach oben zeigenden Dreiecke (Decke, Dach, auch geneigt)
// flaecheSeite: eine Ansichtsseite (Wand, Fenster): größte Richtung senkrechter Flächen, halbiert
// laenge: größte Ausdehnung (Stütze, Träger, Wandlänge näherungsweise)
// flaecheSenkrecht: alle senkrechten Flächen (Schalung von Stützen, Raum-Wandflächen)
// grundriss: konvexe Hülle in der Draufsicht (x, y = −z), yMin/yMax: Höhenlage
export function netzKennwerte(pos, idx) {
  let vol = 0, oben = 0, senkrecht = 0;
  const richtung = new Array(36).fill(0); // 5°-Schritte, gegenüberliegende Seiten zusammen
  for (let k = 0; k + 2 < idx.length; k += 3) {
    const a = idx[k], b = idx[k + 1], c = idx[k + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const d = dreieck(pos, a, b, c);
    if (d.ny > 0.1) oben += d.flaeche;
    else if (Math.abs(d.ny) < 0.3) {
      senkrecht += d.flaeche;
      let w = Math.atan2(d.nz, d.nx) * 180 / Math.PI;
      if (w < 0) w += 180;
      richtung[Math.floor(w / 5) % 36] += d.flaeche;
    }
  }
  let seite = 0;
  for (let i = 0; i < 36; i++) seite = Math.max(seite, richtung[i] + Math.max(richtung[(i + 35) % 36], richtung[(i + 1) % 36]));
  let laenge = 0;
  if (pos.length >= 6) {
    const [a] = weitesterPunkt(pos, [pos[0], pos[1], pos[2]]);
    laenge = weitesterPunkt(pos, a)[1];
  }
  let yMin = Infinity, yMax = -Infinity;
  const punkte = [];
  for (let i = 0; i < pos.length; i += 3) {
    yMin = Math.min(yMin, pos[i + 1]); yMax = Math.max(yMax, pos[i + 1]);
    punkte.push({ x: pos[i], y: -pos[i + 2] });
  }
  return { volumen: Math.abs(vol), flaecheOben: oben, flaecheSeite: seite / 2, flaecheSenkrecht: senkrecht, laenge,
    yMin, yMax, grundriss: punkte.length ? konvexeHuelle(punkte) : [] };
}

// Welche Geometriemenge je Bauteilart als Fläche bzw. Länge gilt
const FLAECHE_AUS = { "Wände": "flaecheSeite", "Vorhangfassaden": "flaecheSeite", "Fenster": "flaecheSeite", "Türen": "flaecheSeite",
  "Decken/Platten": "flaecheOben", "Dächer": "flaecheOben", "Bekleidungen/Beläge": "flaecheOben", "Fundamente": "flaecheOben", "Rampen": "flaecheOben" };
const LAENGE_AUS = new Set(["Wände", "Stützen", "Unterzüge/Träger", "Pfähle"]);

export function geometrieMengen(bauteil, geo) {
  if (!geo) return {};
  const r = {};
  if (geo.volumen > 1e-6) r.volumen = geo.volumen;
  if (FLAECHE_AUS[bauteil] && geo[FLAECHE_AUS[bauteil]] > 1e-6) r.flaeche = geo[FLAECHE_AUS[bauteil]];
  if (LAENGE_AUS.has(bauteil) && geo.laenge > 1e-6) r.laenge = geo.laenge;
  return r;
}
