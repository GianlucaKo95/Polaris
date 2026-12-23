// Berichtsbaukasten einer Baustelle: Art wählen, Inhalt filtern, Vorschau,
// als PDF oder Word ausgeben. Logo und Fußzeile kommen aus den Firmendaten.
import { useMemo, useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { KARTE } from "../components/app/AppHuelle.jsx";
import { inputStyle } from "../components/Label.jsx";
import { BERICHTSARTEN, STANDARD_FILTER, berichtModell, berichtHtml } from "../lib/berichte.js";

const knopf = (haupt = false) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, padding: "0 16px",
  borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 500, border: haupt ? "none" : "1px solid var(--border2)",
  background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });

export function BerichteView({ projekt, aufgaben = [], berichte = [], firma }) {
  const [art, setArt] = useState("maengel");
  const [f, setF] = useState(STANDARD_FILTER);
  const [laeuft, setLaeuft] = useState("");
  const [fehler, setFehler] = useState("");
  const modell = useMemo(() => berichtModell(art, { projekt, aufgaben, berichte, filter: f }), [art, projekt, aufgaben, berichte, f]);
  const html = useMemo(() => berichtHtml(modell, firma), [modell, firma]);
  const zustaendige = [...new Set(aufgaben.map(a => a.zustaendig).filter(Boolean))].sort();
  const name = `${modell.titel} ${projekt?.name || ""} ${modell.datum}`.replace(/[\\/:*?"<>|]/g, "-");

  async function pdf() {
    setLaeuft("pdf"); setFehler("");
    try { const { druckePDF } = await import("../lib/pdf.jsx"); await druckePDF(html, `${name}.pdf`); }
    catch (e) { setFehler(e.message || "PDF fehlgeschlagen."); } finally { setLaeuft(""); }
  }
  async function word() {
    setLaeuft("word"); setFehler("");
    try {
      const { berichtDocx } = await import("../lib/berichtDocx.js");
      const blob = await berichtDocx(modell, firma);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `${name}.docx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (e) { setFehler(e.message || "Word-Datei fehlgeschlagen."); } finally { setLaeuft(""); }
  }

  const feld = { ...inputStyle(), fontSize: 16 };
  const haken = (k, t) => (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, minHeight: 36, cursor: "pointer" }}>
      <input type="checkbox" checked={!!f[k]} onChange={e => setF({ ...f, [k]: e.target.checked })} /> {t}
    </label>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 960 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8 }} role="radiogroup" aria-label="Berichtsart">
        {Object.entries(BERICHTSARTEN).map(([k, b]) => (
          <button key={k} role="radio" aria-checked={art === k} onClick={() => setArt(k)}
            style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", padding: "12px 16px", borderRadius: 12, background: "var(--surface)",
              border: art === k ? "2px solid var(--text)" : "1px solid var(--border)" }}>
            <span style={{ display: "block", fontWeight: 500 }}>{b.label}</span>
            <span style={{ display: "block", fontSize: 13, lineHeight: "18px", color: "var(--text2)", marginTop: 2 }}>{b.text}</span>
          </button>
        ))}
      </div>

      {(art === "maengel" || art === "fotos") && (
        <div style={{ ...KARTE, padding: 16, display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Von<input type="date" value={f.von} onChange={e => setF({ ...f, von: e.target.value })} style={{ ...feld, marginTop: 4 }} /></label>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Bis<input type="date" value={f.bis} onChange={e => setF({ ...f, bis: e.target.value })} style={{ ...feld, marginTop: 4 }} /></label>
            {art === "maengel" && <>
              <label style={{ fontSize: 13, color: "var(--text2)" }}>Status
                <select value={f.status} onChange={e => setF({ ...f, status: e.target.value })} style={{ ...feld, marginTop: 4, padding: "11px 12px" }}>
                  <option value="offen">Offen</option><option value="erledigt">Erledigt</option><option value="alle">Alle</option>
                </select></label>
              <label style={{ fontSize: 13, color: "var(--text2)" }}>Verantwortlich
                <select value={f.zustaendig} onChange={e => setF({ ...f, zustaendig: e.target.value })} style={{ ...feld, marginTop: 4, padding: "11px 12px" }}>
                  <option value="">Alle</option>{zustaendige.map(z => <option key={z} value={z}>{z}</option>)}
                </select></label>
            </>}
          </div>
          {art === "maengel" && <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>{haken("nurMaengel", "Nur Mängel")}{haken("fotos", "Fotos")}{haken("plan", "Lage im Plan")}</div>}
        </div>
      )}

      {fehler && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={knopf(true)} onClick={pdf} disabled={!!laeuft}><FileDown size={18} strokeWidth={1.5} /> {laeuft === "pdf" ? "PDF wird erstellt …" : "Als PDF"}</button>
        <button style={knopf()} onClick={word} disabled={!!laeuft}><FileText size={18} strokeWidth={1.5} /> {laeuft === "word" ? "Word wird erstellt …" : "Als Word"}</button>
      </div>
      <div style={{ fontSize: 13, color: "var(--text2)" }}>Vorschau</div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden", background: "#fff", maxWidth: 800 }}>
        <iframe title="Vorschau des Berichts" srcDoc={html.replace("width: 210mm;", "width: auto;")} sandbox=""
          style={{ width: "100%", height: 640, border: "none", display: "block" }} />
      </div>
    </div>
  );
}
