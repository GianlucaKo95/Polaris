// Frei einsprechen statt Felder ausfüllen: Spracherkennung mit Live-Text, nach
// „Fertig“ bekommt onFertig den ganzen Text (z. B. für die KI, die daraus die
// Felder eines Mangels oder einer Bedenkenanmeldung macht). Nutzt die
// Web-Speech-API; in der nativen App ersetzt lib/nativ.js sie durch die
// Spracherkennung des Geräts.
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Spinner } from "./Spinner.jsx";

export function Einsprechen({ titel = "Einsprechen", hinweis, onFertig, laedt = false, laedtText = "Wird ausgewertet" }) {
  const [aktiv, setAktiv] = useState(false);
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [fehler, setFehler] = useState("");
  const er = useRef(null);
  const textRef = useRef("");
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  useEffect(() => () => { if (er.current) { er.current._weiter = false; try { er.current.stop(); } catch { /* schon aus */ } } }, []);

  function start() {
    if (!SR) return;
    setFehler(""); setText(""); setInterim(""); textRef.current = "";
    const e = new SR();
    e.lang = "de-DE"; e.continuous = true; e.interimResults = true; e._weiter = true;
    e.onresult = ev => {
      let fin = "", zw = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) fin += t; else zw += t;
      }
      if (fin) { textRef.current = (textRef.current + (textRef.current ? " " : "") + fin.trim()).trim(); setText(textRef.current); }
      setInterim(zw);
    };
    e.onerror = ev => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { e._weiter = false; setAktiv(false); setFehler("Polaris darf das Mikrofon nicht nutzen. Bitte in den Einstellungen erlauben."); }
    };
    e.onend = () => { if (e._weiter) { try { e.start(); } catch { setAktiv(false); } } else setAktiv(false); };
    er.current = e;
    try { e.start(); setAktiv(true); } catch { setFehler("Die Spracherkennung ließ sich nicht starten."); }
  }

  function stopp() {
    const e = er.current;
    if (e) { e._weiter = false; try { e.stop(); } catch { /* schon aus */ } }
    setAktiv(false);
    // Kurz warten, damit das letzte Ergebnis noch ankommt
    setTimeout(() => {
      const t = (textRef.current + (interim ? " " + interim : "")).trim();
      setInterim("");
      if (t) onFertig?.(t);
      else setFehler("Es wurde nichts erkannt. Bitte noch einmal versuchen.");
    }, 400);
  }

  if (!SR) return null;
  return (
    <div style={{ background: "var(--surface)", border: `1px solid ${aktiv ? "var(--red)" : "var(--border)"}`, borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      {!aktiv && !laedt && (
        <button type="button" onClick={start} className="tipp"
          style={{ minHeight: 52, borderRadius: 10, border: "none", background: "var(--yellow)", color: "var(--auf-haupt)", fontFamily: "inherit",
            fontSize: 16, fontWeight: 500, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <Mic size={20} strokeWidth={1.5} /> {titel}
        </button>
      )}
      {aktiv && (
        <button type="button" onClick={stopp} className="tipp" aria-label="Aufnahme beenden und auswerten"
          style={{ minHeight: 52, borderRadius: 10, border: "none", background: "var(--red)", color: "#fff", fontFamily: "inherit",
            fontSize: 16, fontWeight: 500, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <Square size={16} strokeWidth={2} fill="#fff" /> Fertig
        </button>
      )}
      {laedt && (
        <div role="status" style={{ minHeight: 52, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 14, color: "var(--text2)" }}>
          <Spinner size={16} /> {laedtText}
        </div>
      )}
      {(aktiv || text) && (
        <div aria-live="polite" style={{ fontSize: 14, lineHeight: "20px", color: "var(--text)", minHeight: 20 }}>
          {text}{interim && <span style={{ color: "var(--muted)" }}>{text ? " " : ""}{interim}</span>}
          {aktiv && !text && !interim && <span style={{ color: "var(--text2)" }}>Jetzt sprechen</span>}
        </div>
      )}
      {!aktiv && !text && hinweis && <div style={{ fontSize: 14, lineHeight: "18px", color: "var(--text2)" }}>{hinweis}</div>}
      {fehler && <div role="alert" style={{ fontSize: 14, color: "var(--red)" }}>{fehler}</div>}
    </div>
  );
}
