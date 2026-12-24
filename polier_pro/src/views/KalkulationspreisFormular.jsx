import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Label, inputStyle } from "../components/Label.jsx";
import { useFormularSchutz } from "../hooks/useUngespeichert.js";

const KATEGORIEN = [
  ["lohn", "Lohn"],
  ["material", "Material"],
  ["geraet", "Gerät"],
  ["fremdleistung", "Fremdleistung"],
];

function parsePreis(wert) {
  const n = Number(String(wert).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

// Formular für Kalkulations-Stammdaten (Lohn-/Material-/Geräte-/
// Fremdleistungspreise) — anders als PreisFormular.jsx (fertige Verkaufs-
// Einheitspreise pro Gewerk) sind das Kostenbausteine, aus denen die
// EP-Kalkulation pro Position zusammengesetzt wird.
export function KalkulationspreisFormular({ initial, onSave, onClose }) {
  const [p, setP] = useState(initial || { kategorie:"lohn", bezeichnung:"", einheit:"h", preis:0 });
  // Rückfrage beim Schließen mit ungespeicherten Änderungen (lib/ungespeichert.js)
  const schutz = useFormularSchutz(p, { titel: "Der Kalkulationspreis" });
  const gueltig = p.bezeichnung?.trim() && Number.isFinite(p.preis) && p.preis >= 0;
  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
        marginBottom:12, paddingTop:"calc(8px + env(safe-area-inset-top))",
        position:"sticky", top:0, background:"var(--surface)", zIndex:5 }}>
        <div style={{ color:"var(--yellow)", fontWeight: 600, fontSize:16,
          display:"flex", alignItems:"center", gap:8 }}>
          {initial?.id ? <><Pencil size={15} /> Kalkulationspreis bearbeiten</> : <><Plus size={15} /> Neuer Kalkulationspreis</>}
        </div>
        <button onClick={async () => { if (await schutz.pruefen()) onClose(); }} style={{ background:"none", border:"none",
          color:"var(--muted)", fontSize:24, cursor:"pointer" }}>✕</button>
      </div>

      <div style={{ marginBottom:8 }}>
        <Label>Kategorie</Label>
        <select value={p.kategorie} onChange={e=>setP(x=>({...x,kategorie:e.target.value}))}
          style={{ ...inputStyle(), padding:"12px 12px" }}>
          {KATEGORIEN.map(([k,l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>

      <div style={{ marginBottom:8 }}>
        <Label>Bezeichnung</Label>
        <input value={p.bezeichnung||""} onChange={e=>setP(x=>({...x,bezeichnung:e.target.value}))}
          placeholder="z.B. Facharbeiter, Zement CEM II, Bagger 5t" style={inputStyle()} />
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:12 }}>
        <div>
          <Label>Einheit</Label>
          <select value={p.einheit} onChange={e=>setP(x=>({...x,einheit:e.target.value}))}
            style={{ ...inputStyle(), padding:"12px 12px" }}>
            {["h","Tag","Stk","kg","t","m²","m³","m","pau"].map(u=><option key={u}>{u}</option>)}
          </select>
        </div>
        <div>
          <Label>Preis (€)</Label>
          <input type="number" min="0" step="0.01" value={p.preis||""}
            onChange={e=>setP(x=>({...x,preis:parsePreis(e.target.value)}))}
            placeholder="0" style={inputStyle()} />
        </div>
      </div>

      <div style={{ display:"flex", gap:12 }}>
        <button onClick={async () => { if (await schutz.pruefen()) onClose(); }} style={{ flex:1, background:"var(--surface2)",
          color:"var(--muted)", border:"1.5px solid var(--border)", borderRadius:12,
          padding:12, cursor:"pointer", fontFamily:"inherit" }}>Abbrechen</button>
        <button onClick={() => gueltig && onSave(p)} disabled={!gueltig}
          style={{ flex:2, background: gueltig ? "var(--yellow)" : "var(--surface2)",
            color: gueltig ? "var(--auf-haupt)" : "var(--muted)",
            border:"none", borderRadius:12, padding:12, fontWeight: 600,
            cursor: gueltig ? "pointer" : "default", fontFamily:"inherit" }}>Speichern</button>
      </div>
    </div>
  );
}

export { KATEGORIEN as KALKULATIONSPREIS_KATEGORIEN };
