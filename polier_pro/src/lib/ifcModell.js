// Ganzes IFC-Modell für den BIM-Dialog: Bauteile mit Mengen, Material, Typ,
// Geschoss und Geometrie-Kennwerten, dazu die Dreiecksnetze für die
// 3D-Ansicht (components/ModellAnsicht.jsx). web-ifc liefert Meter, Y oben.
import { BAUTEILARTEN, ifcEinheiten, mengenUndMaterial } from "./ifcMengen.js";
import { geschosseLesen } from "./ifcRaster.js";
import { netzKennwerte, geometrieMengen } from "./ifcGeometrie.js";

function netzeLesen(api, m) {
  const netze = new Map(); // expressID → { pos: number[], idx: number[], farbe: [r,g,b,a] }
  api.StreamAllMeshes(m, mesh => {
    const n = netze.get(mesh.expressID) || { pos: [], idx: [], farbe: null };
    for (let i = 0; i < mesh.geometries.size(); i++) {
      const pg = mesh.geometries.get(i);
      const g = api.GetGeometry(m, pg.geometryExpressID);
      const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
      const idx = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
      const t = pg.flatTransformation;
      const basis = n.pos.length / 3;
      for (let k = 0; k < v.length; k += 6) {
        const x = v[k], y = v[k + 1], z = v[k + 2];
        n.pos.push(t[0] * x + t[4] * y + t[8] * z + t[12], t[1] * x + t[5] * y + t[9] * z + t[13], t[2] * x + t[6] * y + t[10] * z + t[14]);
      }
      for (let k = 0; k < idx.length; k++) n.idx.push(basis + idx[k]);
      if (!n.farbe && pg.color) n.farbe = [pg.color.x, pg.color.y, pg.color.z, pg.color.w];
      g.delete?.();
    }
    netze.set(mesh.expressID, n);
  });
  return netze;
}

// Dachflächen: IfcSlab mit PredefinedType ROOF und Teile eines IfcRoof gelten
// als "Dächer"; ein IfcRoof mit Teilen zählt nicht selbst (sonst doppelt).
function dachTeile(api, m, typen) {
  const dachIds = new Set(), teile = new Set(), mitTeilen = new Set();
  const roofs = api.GetLineIDsWithType(m, typen.IFCROOF);
  for (let i = 0; i < roofs.size(); i++) dachIds.add(roofs.get(i));
  const agg = api.GetLineIDsWithType(m, typen.IFCRELAGGREGATES);
  for (let i = 0; i < agg.size(); i++) {
    const r = api.GetLine(m, agg.get(i), false);
    if (!dachIds.has(r?.RelatingObject?.value)) continue;
    mitTeilen.add(r.RelatingObject.value);
    for (const e of r.RelatedObjects || []) teile.add(e.value);
  }
  return { teile, mitTeilen };
}

// Fenster/Tür → Wand, in der sie sitzt (IfcRelFillsElement + IfcRelVoidsElement)
function wirtWaende(api, m, typen) {
  const wandVonOeffnung = new Map(), wirt = new Map();
  const voids = api.GetLineIDsWithType(m, typen.IFCRELVOIDSELEMENT);
  for (let i = 0; i < voids.size(); i++) {
    const r = api.GetLine(m, voids.get(i), false);
    if (r?.RelatedOpeningElement?.value) wandVonOeffnung.set(r.RelatedOpeningElement.value, r.RelatingBuildingElement?.value);
  }
  const fills = api.GetLineIDsWithType(m, typen.IFCRELFILLSELEMENT);
  for (let i = 0; i < fills.size(); i++) {
    const r = api.GetLine(m, fills.get(i), false);
    const w = wandVonOeffnung.get(r?.RelatingOpeningElement?.value);
    if (w && r?.RelatedBuildingElement?.value) wirt.set(r.RelatedBuildingElement.value, w);
  }
  return wirt;
}

// Räume (IfcSpace) für den Ausbau: Mengen aus dem Export und aus der Geometrie
async function raeumeLesen(api, m, typen, roh, vonElement, einheiten) {
  const raeume = [];
  const ids = api.GetLineIDsWithType(m, typen.IFCSPACE);
  for (let i = 0; i < ids.size(); i++) {
    const id = ids.get(i);
    const z = api.GetLine(m, id, false);
    const n = roh.get(id);
    const { mengen } = await mengenUndMaterial(api, m, id, einheiten);
    raeume.push({ id, name: z?.LongName?.value || z?.Name?.value || "", nummer: z?.Name?.value || "", geschoss: vonElement.get(id) || "",
      mengen, geo: n?.idx.length ? netzKennwerte(n.pos, n.idx) : null });
  }
  return raeume;
}

export async function ifcModellLesen(api, modelID, typen, { mitNetzen = true } = {}) {
  const einheiten = ifcEinheiten(api, modelID, typen);
  const dach = dachTeile(api, modelID, typen);
  const wirt = wirtWaende(api, modelID, typen);
  const { vonElement, geschosse } = geschosseLesen(api, modelID, typen);
  const roh = mitNetzen ? netzeLesen(api, modelID) : new Map();
  const elemente = [], netze = new Map();
  for (const [name, typNr] of Object.entries(typen)) {
    if (!BAUTEILARTEN[name]) continue;
    const ids = api.GetLineIDsWithType(modelID, typNr);
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i);
      if (dach.mitTeilen.has(id)) continue;
      const n = roh.get(id);
      const geo = n?.idx.length ? netzKennwerte(n.pos, n.idx) : null;
      const zeile = api.GetLine(modelID, id, false);
      const bauteil = dach.teile.has(id) || (name === "IFCSLAB" && zeile?.PredefinedType?.value === "ROOF") ? "Dächer" : BAUTEILARTEN[name];
      const masse = name === "IFCWINDOW" || name === "IFCDOOR"
        ? { breite: (Number(zeile?.OverallWidth?.value) || 0) * einheiten.laenge, hoehe: (Number(zeile?.OverallHeight?.value) || 0) * einheiten.laenge, wand: wirt.get(id) ?? null } : {};
      elemente.push({ typ: name, bauteil, id, name: zeile?.Name?.value || "", geschoss: vonElement.get(id) || "", predef: zeile?.PredefinedType?.value || "",
        ...(await mengenUndMaterial(api, modelID, id, einheiten)), geoMengen: geometrieMengen(bauteil, geo), geo, ...masse });
      if (n?.idx.length) netze.set(id, { pos: Float32Array.from(n.pos), idx: Uint32Array.from(n.idx), farbe: n.farbe });
    }
  }
  const raeume = await raeumeLesen(api, modelID, typen, roh, vonElement, einheiten);
  return { elemente, netze, geschosse, raeume };
}
