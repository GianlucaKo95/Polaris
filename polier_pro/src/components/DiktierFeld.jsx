import { useState, useEffect, useRef } from "react";
import { Mic } from "lucide-react";
import { Label } from "./Label.jsx";

export function DiktierFeld({ label, value, rows = 3, onChange }) {
  const [aktiv,      setAktiv]      = useState(false);
  const [unterstuetzt, setUnterstuetzt] = useState(true);
  const [interim,    setInterim]    = useState(""); // Live-Vorschau während Diktat
  const erkennerRef = useRef(null);
  // value UND onChange per Ref statt als Effekt-Dependency: ein Effekt, der
  // bei jeder Änderung von value neu läuft, erzeugte bei laufendem Diktat
  // nach dem ersten erkannten Wort eine KOMPLETT NEUE SpeechRecognition-
  // Instanz (die alte lief im Hintergrund weiter, wurde aber vom
  // Stop-Button nicht mehr erreicht — "Stopp" tat dann nichts mehr). Die
  // Erkenner-Instanz muss über die gesamte Diktat-Dauer stabil bleiben,
  // die Refs halten trotzdem den aktuellen Wert für die Closure in
  // onresult bereit.
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  useEffect(() => { valueRef.current = value; onChangeRef.current = onChange; });

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setUnterstuetzt(false); return; }

    const er = new SR();
    er.lang           = "de-DE";
    er.continuous     = true;   // Läuft bis manuell gestoppt
    er.interimResults = true;   // Live-Vorschau während Sprechen

    er.onresult = (e) => {
      let finalText  = "";
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText  += t;
        else                       interimText += t;
      }
      if (finalText) {
        // Finalen Text anhängen (mit Leerzeichen wenn schon was da ist)
        const bisher = valueRef.current;
        onChangeRef.current((bisher + (bisher && !bisher.endsWith(" ") ? " " : "") + finalText).trimStart());
      }
      setInterim(interimText);
    };

    er.onerror = (e) => {
      if (e.error !== "no-speech") { setAktiv(false); setInterim(""); }
    };

    er.onend = () => {
      // Wenn noch aktiv (z.B. kurze Pause), automatisch neu starten
      if (er._shouldRestart) {
        try { er.start(); } catch {}
      } else {
        setAktiv(false);
        setInterim("");
      }
    };

    erkennerRef.current = er;
    return () => { try { er.stop(); } catch {} };
  }, []);

  function toggleDiktat() {
    const er = erkennerRef.current;
    if (!er) return;
    if (aktiv) {
      er._shouldRestart = false;
      er.stop();
      setAktiv(false);
      setInterim("");
    } else {
      er._shouldRestart = true;
      setAktiv(true);
      try { er.start(); } catch {}
    }
  }

  return (
    <div style={{ marginBottom:12 }}>
      {/* Label + Diktat-Button */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:4 }}>
        <Label>{label}</Label>
        {unterstuetzt && (
          <button onClick={toggleDiktat} className="tipp" aria-pressed={aktiv}
            style={{ background: aktiv ? "var(--red)" : "var(--surface)",
              color: aktiv ? "#fff" : "var(--text)",
              border: `1px solid ${aktiv ? "var(--red)" : "var(--border2)"}`,
              borderRadius:22, minHeight:40, padding:"0 16px", cursor:"pointer", fontFamily:"inherit",
              fontSize:14, fontWeight: aktiv ? 500 : 400,
              display:"flex", alignItems:"center", gap:8,
              transition:"background-color 0.15s, border-color 0.15s" }}>
            {aktiv ? (
              <>
                <span style={{ width:8, height:8, borderRadius:4,
                  background:"#fff", display:"inline-block",
                  animation:"blink 1s infinite" }} />
                Stoppen
              </>
            ) : <><Mic size={16} strokeWidth={1.5} /> Diktieren</>}
          </button>
        )}
      </div>

      {/* Pulsierende Aufnahme-Anzeige */}
      {aktiv && (
        <div role="status" style={{ background:"var(--rbg)", borderRadius:8, padding:"8px 12px",
          marginBottom:8, display:"flex", alignItems:"center", gap:8 }}>
          <div style={{ width:8, height:8, borderRadius:4, background: "var(--red)",
            flexShrink:0, animation:"blink 1s infinite" }} />
          <div style={{ flex:1 }}>
            {interim ? (
              <span style={{ color:"var(--text)", fontSize:14 }}>
                {interim}
              </span>
            ) : (
              <span style={{ color: "var(--text2)", fontSize:14 }}>Jetzt sprechen</span>
            )}
          </div>
        </div>
      )}

      {/* Textarea */}
      <textarea rows={rows} value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={aktiv ? "Diktat läuft…" : "Tippen oder diktieren"}
        style={{ width:"100%", background:"var(--surface)",
          color: "var(--text)",
          border:`1px solid ${aktiv ? "var(--red)" : "var(--border2)"}`,
          borderRadius:8, padding:12, fontSize:16, resize:"none",
          boxSizing:"border-box", transition:"border-color 0.2s, background 0.2s" }} />

      <style>{`
        @keyframes blink {
          0%, 100% { opacity:1; }
          50%       { opacity:0.2; }
        }
      `}</style>
    </div>
  );
}
