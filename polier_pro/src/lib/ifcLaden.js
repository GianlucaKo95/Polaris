// Browser-Teil des IFC-Imports: lädt web-ifc (WebAssembly, ~1,5 MB) erst,
// wenn wirklich eine IFC-Datei gewählt wird.
import { mengenAggregieren, mengenAlsText } from "./ifcMengen.js";
import { ifcModellLesen } from "./ifcModell.js";

// Ganzes Modell für den BIM-Dialog: Bauteile, Netze für die 3D-Ansicht, Geschosse
export async function ifcModellAusDatei(datei) {
  const WebIFC = await import("web-ifc");
  const { default: wasmUrl } = await import("web-ifc/web-ifc.wasm?url");
  const api = new WebIFC.IfcAPI();
  await api.Init(() => wasmUrl, true);
  const modelID = api.OpenModel(new Uint8Array(await datei.arrayBuffer()));
  try {
    const typen = Object.fromEntries(Object.keys(WebIFC).filter(k => /^IFC[A-Z]+$/.test(k)).map(k => [k, WebIFC[k]]));
    return await ifcModellLesen(api, modelID, typen);
  } finally {
    api.CloseModel(modelID);
  }
}

// Mengen als Text für den KI-Assistenten (Anhang)
export async function ifcMengenAusDatei(datei) {
  const { elemente, geschosse } = await ifcModellAusDatei(datei);
  const gruppen = mengenAggregieren(elemente, "material", { geschosse });
  const { co2AusModell } = await import("./co2.js");
  const co2 = co2AusModell(gruppen).filter(g => g.co2 != null);
  const co2Text = co2.length ? `\nCO₂ Herstellung (Richtwerte): ${co2.map(g => `${g.bauteil}${g.material ? ` · ${g.material}` : ""} ≈ ${(g.co2 / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} t`).join("; ")}` : "";
  return { gruppen, text: mengenAlsText(gruppen, datei.name) + co2Text };
}

// Modell für "Mengen nach Achsabschnitt" (lib/ifcRaster.js, lib/achsraster.js).
export async function ifcRasterAusDatei(datei) {
  const WebIFC = await import("web-ifc");
  const { default: wasmUrl } = await import("web-ifc/web-ifc.wasm?url");
  const { ifcRasterModell } = await import("./ifcRaster.js");
  const api = new WebIFC.IfcAPI();
  await api.Init(() => wasmUrl, true);
  const modelID = api.OpenModel(new Uint8Array(await datei.arrayBuffer()));
  try {
    const typen = Object.fromEntries(Object.keys(WebIFC).filter(k => /^IFC[A-Z]+$/.test(k)).map(k => [k, WebIFC[k]]));
    return await ifcRasterModell(api, modelID, typen);
  } finally {
    api.CloseModel(modelID);
  }
}
