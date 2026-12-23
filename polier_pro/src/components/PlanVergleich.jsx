// Vollbild-Vergleich zweier Planstände (Büro und App): Überlagerung mit
// entfallenen Linien rot und neuen grün, oder ein Stand allein.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn, ZoomOut, ChevronLeft, ChevronRight } from "lucide-react";
import { planeVergleichen } from "../lib/planVergleich.js";

export function PlanVergleich({ titel, altText, neuText, altLaden, neuLaden, altName = "", neuName = "", onSchliessen }) {
  const [blobs, setBlobs] = useState(null);
  const [erg, setErg] = useState(null);
  const [modus, setModus] = useState("vergleich");
  const [seite, setSeite] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [fehler, setFehler] = useState("");

  useEffect(() => {
    Promise.all([altLaden(), neuLaden()]).then(setBlobs).catch(e => setFehler(e.message || "Pläne konnten nicht geladen werden."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!blobs) return;
    let ab = false;
    setErg(null);
    planeVergleichen(blobs[0], blobs[1], { altName, neuName, seite }).then(r => { if (!ab) setErg(r); }).catch(e => { if (!ab) setFehler(e.message || "Vergleich nicht möglich."); });
    return () => { ab = true; };
  }, [blobs, seite]); // eslint-disable-line react-hooks/exhaustive-deps

  const rund = { width: 44, height: 44, borderRadius: 22, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)",
    display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 };
  const reiter = (id, t) => (
    <button key={id} onClick={() => setModus(id)} aria-pressed={modus === id}
      style={{ minHeight: 36, padding: "0 12px", borderRadius: 18, fontFamily: "inherit", fontSize: 14, cursor: "pointer",
        border: modus === id ? "none" : "1px solid var(--border2)", background: modus === id ? "var(--text)" : "var(--surface)", color: modus === id ? "var(--surface)" : "var(--text)" }}>{t}</button>
  );
  const bild = erg ? erg[modus] : null;

  return createPortal(
    <div className="voll-overlay" role="dialog" aria-modal="true" aria-label={titel}
      style={{ position: "fixed", inset: 0, zIndex: 960, background: "var(--bg)", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 8px", paddingTop: "env(safe-area-inset-top)", minHeight: 56, boxSizing: "content-box", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        <button onClick={onSchliessen} aria-label="Schließen" style={{ ...rund, border: "none", background: "none" }}><X size={24} strokeWidth={1.5} /></button>
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{titel}</div>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>{altText} → {neuText}{erg ? ` · ${erg.anteil < 0.001 ? "keine sichtbaren Änderungen" : `${Math.max(1, Math.round(erg.anteil * 100))} % der Linien geändert`}` : ""}</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: "8px 16px", flexWrap: "wrap", alignItems: "center", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        {reiter("vergleich", "Vergleich")}{reiter("alt", altText)}{reiter("neu", neuText)}
        {modus === "vergleich" && (
          <span style={{ display: "flex", gap: 12, fontSize: 13, color: "var(--text2)", marginLeft: 4 }}>
            <span><span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "rgb(217,45,32)", marginRight: 4 }} />entfallen</span>
            <span><span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "rgb(3,152,85)", marginRight: 4 }} />neu</span>
          </span>
        )}
      </div>
      {erg?.ungleicheBlattgroesse && <div role="status" style={{ padding: "8px 16px", fontSize: 13, color: "var(--text2)", background: "var(--surface2)" }}>Die Stände haben unterschiedliche Blattformate. Der Vergleich ist nur bedingt aussagekräftig.</div>}
      <div style={{ flexGrow: 1, overflow: "auto", background: "var(--surface2)", WebkitOverflowScrolling: "touch" }}>
        {fehler && <div role="alert" style={{ margin: 16, padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
        {!bild && !fehler && <div style={{ padding: 16, color: "var(--text2)", fontSize: 14 }}>Stände werden verglichen …</div>}
        {bild && <img src={bild} alt={modus === "vergleich" ? "Vergleich der Stände" : modus === "alt" ? altText : neuText} style={{ display: "block", width: `${zoom * 100}%`, maxWidth: "none", background: "#fff" }} />}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, padding: "8px 16px", paddingBottom: "max(8px, env(safe-area-inset-bottom))", borderTop: "1px solid var(--border)", flexShrink: 0 }}>
        {erg?.seiten > 1 && <button style={rund} disabled={seite <= 1} onClick={() => setSeite(s => s - 1)} aria-label="Vorige Seite"><ChevronLeft size={20} strokeWidth={1.5} /></button>}
        <button style={rund} disabled={zoom <= 1} onClick={() => setZoom(z => Math.max(1, z / 1.5))} aria-label="Verkleinern"><ZoomOut size={20} strokeWidth={1.5} /></button>
        <span className="num" style={{ fontSize: 14, color: "var(--text2)", minWidth: 48, textAlign: "center" }}>{Math.round(zoom * 100)} %</span>
        <button style={rund} disabled={zoom >= 8} onClick={() => setZoom(z => Math.min(8, z * 1.5))} aria-label="Vergrößern"><ZoomIn size={20} strokeWidth={1.5} /></button>
        {erg?.seiten > 1 && <button style={rund} disabled={seite >= erg.seiten} onClick={() => setSeite(s => s + 1)} aria-label="Nächste Seite"><ChevronRight size={20} strokeWidth={1.5} /></button>}
      </div>
    </div>, document.body);
}
