// Bausteine der Handy-App (Werkplan-Optik wie die Office-Version):
// Seitenkopf, Unterseiten-Kopf, untere Navigation je Rolle, Blätter und Zeilen.
import { useEffect, useRef } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X, Plus } from "lucide-react";

export const KARTE = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12 };

// Kürzel für den Ich-Knopf: „Tom Kaiser“ → „TK“
export function kuerzel(profil) {
  const k = [profil?.vorname, profil?.nachname].filter(Boolean).map(s => s.trim()[0]).join("");
  return (k || "?").toUpperCase().slice(0, 2);
}

export function IchKnopf({ profil, onClick }) {
  return (
    <button onClick={onClick} aria-label="Ich: Profil, Abwesenheit, Hilfe, Abmelden"
      style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 22, border: "1px solid var(--border2)",
        background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 500,
        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {kuerzel(profil)}
    </button>
  );
}

// Kopf einer Hauptseite: Datum oder Kontext klein, Titel groß, rechts „Ich“
export function SeitenKopf({ ueber, titel, unter, onTitel, rechts }) {
  const Titel = onTitel ? "button" : "div";
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        {ueber && <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--muted)" }}>{ueber}</div>}
        {/* Seitentitel als Überschrift, damit Vorlese-Apps die Seite benennen */}
        <h1 style={{ margin: 0, font: "inherit", minWidth: 0 }}>
          <Titel onClick={onTitel} aria-label={onTitel ? `${titel}, Baustelle wechseln` : undefined}
            style={{ all: "unset", cursor: onTitel ? "pointer" : "default", display: "flex", alignItems: "center", gap: 4, maxWidth: "100%", minHeight: 44 }}>
            <span style={{ fontSize: 24, lineHeight: "32px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{titel}</span>
            {onTitel && <ChevronDown size={20} strokeWidth={1.5} color="var(--text2)" style={{ flexShrink: 0 }} />}
          </Titel>
        </h1>
        {unter && <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>{unter}</div>}
      </div>
      {rechts}
    </div>
  );
}

// Kopf einer Unterseite: zurück, Titel
export function UnterKopf({ titel, onZurueck }) {
  return (
    <div data-navigation style={{ display: "flex", alignItems: "center", gap: 4, height: 56, padding: "0 8px",
      paddingTop: "env(safe-area-inset-top)", boxSizing: "content-box", background: "var(--bg)",
      borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
      <button onClick={onZurueck} aria-label="Zurück"
        style={{ width: 44, height: 44, border: "none", background: "none", color: "var(--text)", cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8 }}>
        <ChevronLeft size={24} strokeWidth={1.5} />
      </button>
      <h1 style={{ margin: 0, fontSize: 18, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{titel}</h1>
    </div>
  );
}

// eintraege: [{ id, label, Icon, zahl? }], id "erfassen" = runder Knopf in der Mitte.
// Der Knopf steht immer in der Bildschirmmitte: Reiter davor teilen sich die linke,
// Reiter danach die rechte Hälfte (bei 2 + 1 Reitern sonst nach rechts verrutscht).
export function AppNav({ eintraege, aktiv, onWahl }) {
  const mitte = eintraege.findIndex(e => e.id === "erfassen");
  const haelfte = liste => (
    <div style={{ flex: "1 1 0", minWidth: 0, display: "grid", gridTemplateColumns: `repeat(${Math.max(liste.length, 1)}, minmax(0, 1fr))` }}>
      {liste.map(knopf)}
    </div>
  );
  function knopf(e) {
    if (e.id === "erfassen") return (
      <button key={e.id} className="tipp-rund" onClick={() => onWahl(e.id)} aria-label="Erfassen"
        style={{ flex: 1, border: "none", background: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ width: 56, height: 56, borderRadius: 28, background: "var(--akzent)", display: "flex",
          alignItems: "center", justifyContent: "center", color: "var(--auf-akzent)" }}>
          <Plus size={28} strokeWidth={2} />
        </span>
      </button>
    );
    const an = e.id === aktiv;
    return (
      <button key={e.id} onClick={() => onWahl(e.id)} aria-current={an ? "page" : undefined}
        style={{ border: "none", background: "none", cursor: "pointer", fontFamily: "inherit", display: "flex",
          flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 48,
          color: an ? "var(--text)" : "var(--muted)", fontSize: 12, fontWeight: an ? 500 : 400 }}>
        <span style={{ position: "relative", display: "flex" }}>
          <e.Icon size={24} strokeWidth={1.5} />
          {e.zahl > 0 && <span className="num" style={{ position: "absolute", top: -4, left: 16, minWidth: 20, height: 20,
            padding: "0 4px", boxSizing: "border-box", borderRadius: 10, background: "var(--text)", color: "var(--surface)",
            fontSize: 12, fontWeight: 500, lineHeight: "20px", textAlign: "center" }}>{e.zahl}</span>}
        </span>
        {e.label}
      </button>
    );
  }
  const rahmen = { flexShrink: 0, background: "var(--surface)", borderTop: "1px solid var(--border)", padding: "8px 4px",
    paddingBottom: "max(8px, calc(env(safe-area-inset-bottom) - 8px))", minHeight: 64 };
  if (mitte < 0) return (
    <nav aria-label="Hauptnavigation" data-navigation
      style={{ ...rahmen, display: "grid", gridTemplateColumns: `repeat(${eintraege.length}, minmax(0, 1fr))` }}>
      {eintraege.map(knopf)}
    </nav>
  );
  return (
    <nav aria-label="Hauptnavigation" data-navigation style={{ ...rahmen, display: "flex", alignItems: "stretch" }}>
      {haelfte(eintraege.slice(0, mitte))}
      <div style={{ flex: "0 0 72px", display: "flex" }}>{knopf(eintraege[mitte])}</div>
      {haelfte(eintraege.slice(mitte + 1))}
    </nav>
  );
}

// Unteres Blatt mit Abdunklung; schließt mit Escape, Tipp daneben oder X
export function Blatt({ titel, onSchliessen, children }) {
  const ref = useRef(null);
  const schliessen = useRef(onSchliessen); schliessen.current = onSchliessen;
  useEffect(() => {
    // Fokus ins Blatt, Tab bleibt darin, beim Schließen zurück zum Auslöser
    const vorher = document.activeElement;
    ref.current?.focus();
    const t = e => {
      if (e.key === "Escape") { schliessen.current(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const f = ref.current.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!f.length) return;
      const erstes = f[0], letztes = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === erstes || document.activeElement === ref.current)) { e.preventDefault(); letztes.focus(); }
      else if (!e.shiftKey && document.activeElement === letztes) { e.preventDefault(); erstes.focus(); }
    };
    window.addEventListener("keydown", t);
    return () => { window.removeEventListener("keydown", t); vorher?.focus?.(); };
  }, []);
  return (
    <div onClick={onSchliessen} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(22,24,29,0.40)",
      display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={titel} onClick={e => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 480, maxHeight: "85dvh", overflowY: "auto", background: "var(--surface)",
          borderRadius: "16px 16px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))",
          animation: "blatt-auf 160ms ease-out" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 8px 0 16px", minHeight: 56 }}>
          <span style={{ fontSize: 18, fontWeight: 500 }}>{titel}</span>
          <button onClick={onSchliessen} aria-label="Schließen"
            style={{ width: 44, height: 44, border: "none", background: "none", color: "var(--text2)", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8 }}>
            <X size={22} strokeWidth={1.5} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Listenzeile, 56 hoch, Symbol links, Pfeil rechts
export function Zeile({ Icon, titel, unter, onClick, ende, erste }) {
  return (
    <button className="tipp" onClick={onClick}
      style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", width: "100%", display: "flex", alignItems: "center",
        gap: 12, minHeight: 56, padding: "8px 16px", borderTop: erste ? "none" : "1px solid var(--border)", color: "var(--text)" }}>
      {Icon && <Icon size={20} strokeWidth={1.5} color="var(--text2)" style={{ flexShrink: 0 }} />}
      <span style={{ flexGrow: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 16, lineHeight: "20px" }}>{titel}</span>
        {unter && <span style={{ display: "block", fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>{unter}</span>}
      </span>
      {ende !== undefined ? ende : <ChevronRight size={20} strokeWidth={1.5} color="var(--muted)" style={{ flexShrink: 0 }} />}
    </button>
  );
}

export function Knopf({ children, haupt, onClick, disabled, Icon, ...rest }) {
  return (
    <button className="tipp" onClick={onClick} disabled={disabled} {...rest}
      style={{ width: "100%", height: 48, borderRadius: 8, fontFamily: "inherit", fontSize: 16, fontWeight: 500,
        display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1, boxSizing: "border-box",
        ...(haupt ? { background: "var(--text)", color: "var(--surface)", border: "none" }
                  : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border2)" }) }}>
      {Icon && <Icon size={20} strokeWidth={1.5} />}{children}
    </button>
  );
}
