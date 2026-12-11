// DWG-Zeichnung (als DwgDatabase von libredwg-web, siehe server/dwg-dienst.mjs)
// in Planobjekte umwandeln – dieselbe Form wie dxfPlanObjekte: linien,
// flaechen, texte, kreise, umrisse in Metern. Läuft ohne Abhängigkeiten,
// damit es auf dem Server und im Test gleich arbeitet.
//
// Gelesen wird der Modellbereich mit allen Blockreferenzen (verschachtelt,
// mit Einfügepunkt, Skalierung und Drehung). Bemaßungen, Ansichtsfenster und
// Bilder werden übersprungen. Blocknamen werden mitgeliefert, weil Revit dort
// Bauteile benennt (z. B. „Durchbruch BD-DD – DD“).

import { EINHEIT_IN_M, kreisAusPunkten, mtextBereinigen, planObjekteInMeter } from "./dxf.js";

const ID = [1, 0, 0, 1, 0, 0];
const OEFFNUNG_BLOCK = /lichtkuppel|lamilux|\blk\b|dachausstieg|ausstieg|\brwa\b|dachfenster|velux|lichtband/i; // a b c d e f: x' = a x + c y + e, y' = b x + d y + f
const mal = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const anw = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const skal = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function bogen(c, r, a1, a2, segmente = 16) {
  if (a2 < a1) a2 += Math.PI * 2;
  const n = Math.max(2, Math.ceil(segmente * (a2 - a1) / (Math.PI * 2)) + 1);
  return Array.from({ length: n + 1 }, (_, i) => { const a = a1 + (a2 - a1) * i / n; return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }; });
}
function bulgePunkte(p1, p2, bulge) {
  if (!bulge) return [];
  const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!d) return [];
  const theta = 4 * Math.atan(bulge), r = d / (2 * Math.sin(theta / 2));
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  const h = r * Math.cos(theta / 2), nx = -(p2.y - p1.y) / d, ny = (p2.x - p1.x) / d;
  const c = { x: mx + nx * h, y: my + ny * h };
  const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  return Array.from({ length: 7 }, (_, i) => { const a = a1 + theta * (i + 1) / 8; return { x: c.x + Math.abs(r) * Math.cos(a), y: c.y + Math.abs(r) * Math.sin(a) }; });
}

// Textmitte aus Einfügepunkt und Ausrichtung (MTEXT attachmentPoint 1–9)
function mtextMitte(e) {
  const p = e.insertionPoint || { x: 0, y: 0 };
  const w = e.extentsWidth || e.rectWidth || 0, h = e.extentsHeight || e.textHeight || 0;
  const a = Number(e.attachmentPoint) || 1, spalte = (a - 1) % 3, zeile = Math.floor((a - 1) / 3);
  return { x: p.x + (0.5 - spalte * 0.5) * w, y: p.y + (zeile * 0.5 - 0.5) * h };
}
function textPunkt(e) {
  const ausgerichtet = (Number(e.halign) || Number(e.valign) || Number(e.horizontalAlignment) || Number(e.verticalAlignment)) && (e.endPoint || e.alignmentPoint);
  return (ausgerichtet ? (e.endPoint || e.alignmentPoint) : (e.startPoint || e.insertionPoint)) || { x: 0, y: 0 };
}

export function dwgPlanObjekte(db) {
  const roh = { linien: [], flaechen: [], texte: [], kreise: [], umrisse: [] };
  const bloecke = [];
  const records = db?.tables?.BLOCK_RECORD?.entries || [];
  const nachName = new Map(records.map(b => [b.name, b]));
  const modell = records.find(b => /^\*model_space$/i.test(b.name));
  const start = modell?.entities?.length ? modell.entities : (db.entities || []).filter(e => !modell || e.ownerBlockRecordSoftId === modell.handle);

  const linie = (m, a, b, layer) => roh.linien.push({ layer, p1: anw(m, a), p2: anw(m, b) });
  const zug = (m, pts, geschlossen, layer) => {
    const w = pts.map(p => anw(m, p));
    const k = geschlossen ? kreisAusPunkten(w) : null;
    if (k) { roh.kreise.push(k); return; }
    const n = geschlossen ? w.length : w.length - 1;
    for (let i = 0; i < n; i++) roh.linien.push({ layer, p1: w[i], p2: w[(i + 1) % w.length] });
    if (geschlossen && w.length >= 3) { roh.flaechen.push({ layer, punkte: w }); if (w.length <= 24) roh.umrisse.push(w); }
  };
  const text = (m, p, t, h, layer) => { const s = String(t || "").trim(); if (s) roh.texte.push({ text: s, ...anw(m, p), h: (h || 0) * skal(m), layer }); };

  const gehe = (liste, m, tiefe) => {
    if (tiefe > 12) return;
    for (const e of liste || []) {
      if (e.isVisible === false) continue;
      const layer = e.layer || "0";
      switch (e.type) {
        case "LINE": linie(m, e.startPoint, e.endPoint, layer); break;
        case "LWPOLYLINE": {
          const v = e.vertices || [], g = (Number(e.flag) & 1) === 1;
          const pts = [];
          v.forEach((p, i) => { pts.push(p); const q = v[i + 1] || (g ? v[0] : null); if (q && p.bulge) pts.push(...bulgePunkte(p, q, p.bulge)); });
          zug(m, pts, g, layer); break;
        }
        case "POLYLINE2D": case "POLYLINE": {
          const v = e.vertices || [];
          zug(m, v.map(p => p.point || p), (Number(e.flag) & 1) === 1, layer); break;
        }
        case "ARC": { const pts = bogen(e.center, e.radius, e.startAngle, e.endAngle); for (let i = 1; i < pts.length; i++) linie(m, pts[i - 1], pts[i], layer); break; }
        case "CIRCLE": { const c = anw(m, e.center); roh.kreise.push({ ...c, r: e.radius * skal(m) }); break; }
        case "SPLINE": { const pts = (e.fitPoints?.length ? e.fitPoints : e.controlPoints) || []; for (let i = 1; i < pts.length; i++) linie(m, pts[i - 1], pts[i], layer); break; }
        case "MTEXT": text(m, mtextMitte(e), mtextBereinigen(e.text), e.textHeight, layer); break;
        case "TEXT": case "ATTRIB": text(m, textPunkt(e), e.text, e.textHeight, layer); break;
        case "HATCH": {
          for (const pfad of e.boundaryPaths || []) {
            const pts = pfad.vertices?.length ? pfad.vertices : (pfad.edges || []).flatMap(k => (k.type === 1 ? [k.start] : k.type === 2 && k.center ? bogen(k.center, k.radius, k.startAngle, k.endAngle, 8).slice(0, -1) : k.start ? [k.start] : []));
            if (pts.length >= 3) roh.flaechen.push({ layer, punkte: pts.map(p => anw(m, p)), fuellung: true, muster: e.patternName || "" });
          }
          break;
        }
        case "INSERT": {
          const b = nachName.get(e.name);
          const ip = e.insertionPoint || { x: 0, y: 0 }, bp = b?.basePoint || { x: 0, y: 0 };
          const r = Number(e.rotation) || 0, sx = e.xScale ?? 1, sy = e.yScale ?? 1;
          const t = [Math.cos(r) * sx, Math.sin(r) * sx, -Math.sin(r) * sy, Math.cos(r) * sy, ip.x, ip.y];
          const mb = mal(m, mal(t, [1, 0, 0, 1, -bp.x, -bp.y]));
          const vorher = roh.linien.length;
          if (b) gehe(b.entities, mb, tiefe + 1);
          // Ausdehnung der Blockgeometrie: dient als Umriss für Bauteile wie Lichtkuppeln
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let i = vorher; i < roh.linien.length; i++) for (const q of [roh.linien[i].p1, roh.linien[i].p2]) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
          bloecke.push({ name: e.name, ...anw(m, ip), layer, ...(x1 > x0 ? { huelle: [x0, y0, x1, y1] } : {}) });
          for (const a of e.attribs || []) text(m, textPunkt(a), a.text, a.textHeight, a.layer || layer);
          break;
        }
        default: break; // DIMENSION, VIEWPORT, IMAGE, SOLID …
      }
    }
  };
  gehe(start, ID, 0);

  // Bauteile mit Öffnung (Lichtkuppel, Ausstieg, RWA) aus dem Blocknamen:
  // Umriss = Ausdehnung des Blocks, dazu eine Beschriftung mit Nennmaß.
  for (const b of bloecke) {
    if (!b.huelle || !OEFFNUNG_BLOCK.test(b.name)) continue;
    const [x0, y0, x1, y1] = b.huelle;
    const a = (x1 - x0) * (y1 - y0);
    if (a < 0.05 || a > 50) continue;
    roh.umrisse.push([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    const mass = [...b.name.matchAll(/(?=(?:^|\D)(\d{2,3})\s*[_x×]\s*(\d{2,3})(?!\d))/gi)].find(x => Number(x[1]) >= 40 && Number(x[2]) >= 40);
    const art = /ausstieg/i.test(b.name) ? "Dachausstieg" : /rwa/i.test(b.name) ? "RWA" : /fenster/i.test(b.name) ? "Dachfenster" : "Lichtkuppel";
    roh.texte.push({ text: mass ? `${art} ${mass[1]} x ${mass[2]}` : art, x: (x0 + x1) / 2, y: (y0 + y1) / 2, h: 0, layer: b.layer, ausBlock: true });
  }

  const code = Number(db?.header?.INSUNITS);
  const plan = planObjekteInMeter(roh, a => (EINHEIT_IN_M[code] ? { faktor: EINHEIT_IN_M[code], quelle: "INSUNITS" } : { faktor: a > 500 ? 0.001 : 1, quelle: "geschätzt" }));
  const f = plan.einheit.faktor;
  return { ...plan, bloecke: bloecke.map(b => ({ ...b, x: b.x * f, y: b.y * f })) };
}
