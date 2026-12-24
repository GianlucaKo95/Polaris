import { useState } from "react";
import { FileText } from "lucide-react";
import { Spinner } from "./Spinner.jsx";
import { DocxVorschauModal } from "./DocxVorschauModal.jsx";
import { erzeugeBerichtDocx } from "../lib/tagebuchVorlage.js";

export function WordExportButton({ bericht, projekt, eigeneFirma, wetter, kolonnen, tagebuchVorlage, kompakt = false }) {
  const [laedt, setLaedt] = useState(false);
  const [blob,  setBlob]  = useState(null);

  async function handleExport() {
    if (laedt) return;
    setLaedt(true);
    try {
      const b = { ...bericht, kolonnen: kolonnen || [] };
      const neuerBlob = await erzeugeBerichtDocx({ bericht: b, projekt, eigeneFirma, wetter, tagebuchVorlage });
      setBlob(neuerBlob);
    } finally {
      setLaedt(false);
    }
  }

  // kompakt (Desktop-Tabelle): leiser Symbolknopf statt gelbem Knopf je Zeile
  if (kompakt) return (
    <>
      <button className="zeilen-knopf" onClick={handleExport} disabled={laedt} title="Als Word-Datei erzeugen" aria-label="Als Word-Datei erzeugen">
        {laedt ? <Spinner size={14} /> : <FileText size={16} strokeWidth={1.5} />}
      </button>
      <DocxVorschauModal blob={blob} dateiname={`Bautagebuch_${bericht.datum}.docx`} eigeneFirma={eigeneFirma} onClose={() => setBlob(null)} />
    </>
  );

  return (
    <>
      <button onClick={handleExport} disabled={laedt}
        style={{ background: "var(--yellow)", color:"var(--auf-haupt)", border:"none",
          borderRadius:8, padding:"8px 16px", fontWeight: 600, cursor: laedt ? "default" : "pointer", fontSize:13,
          display:"flex", alignItems:"center", gap:8 }}>
        {laedt ? <><Spinner size={13} /> Generiere…</> : <><FileText size={13} /> Generieren</>}
      </button>

      <DocxVorschauModal blob={blob} dateiname={`Bautagebuch_${bericht.datum}.docx`} eigeneFirma={eigeneFirma} onClose={() => setBlob(null)} />
    </>
  );
}
