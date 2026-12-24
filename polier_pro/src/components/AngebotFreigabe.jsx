import { useState, useEffect } from "react";
import { Link2, Copy, Check, Ban } from "lucide-react";
import { sbAngebotFreigabeLaden, sbAngebotFreigabeErstellen, sbAngebotFreigabeDeaktivieren } from "../lib/supabase.js";

import { linkBasis } from "../lib/plattform.js";
// Verwaltung des Kunden-Annahme-Links für ein Angebot — nur für Rollen,
// die laut RLS (angebot_freigaben_schreiben) überhaupt einen Link anlegen
// dürfen (administrator/geschaeftsfuehrer, deckt sich mit dem Zugriff auf
// den Angebot-Tab selbst). Nach dem Vorbild von KundenportalFreigabe.jsx.
export function AngebotFreigabe({ angebotId, firmaId, session, profil }) {
  const [freigabe, setFreigabe] = useState(null);
  const [laden,    setLaden]    = useState(true);
  const [kopiert,  setKopiert]  = useState(false);
  const [fehler,   setFehler]   = useState("");

  useEffect(() => {
    let aktiv = true;
    sbAngebotFreigabeLaden(angebotId, session).then(f => { if (aktiv) { setFreigabe(f); setLaden(false); } });
    return () => { aktiv = false; };
  }, [angebotId]);

  async function erstellen() {
    setFehler("");
    const { daten, fehler: err } = await sbAngebotFreigabeErstellen(angebotId, firmaId, profil?.id, session);
    if (err) { setFehler(err); return; }
    setFreigabe(daten);
  }

  async function deaktivieren() {
    if (!freigabe) return;
    setFehler("");
    const { ok, fehler: err } = await sbAngebotFreigabeDeaktivieren(freigabe.id, session);
    if (!ok) { setFehler(err || "Konnte nicht deaktiviert werden."); return; }
    setFreigabe(null);
  }

  function kopieren(url) {
    navigator.clipboard?.writeText(url).then(() => {
      setKopiert(true);
      setTimeout(() => setKopiert(false), 2000);
    });
  }

  if (laden) return null;

  const url = freigabe ? `${linkBasis(true)}?angebot=${freigabe.token}` : null;

  return (
    <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12,
      padding:16, marginBottom:16 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, fontWeight: 600, fontSize:13, marginBottom:8 }}>
        <Link2 size={15} />Kunden-Link
      </div>

      {!freigabe ? (
        <>
          <div style={{ color:"var(--muted)", fontSize:12, lineHeight:1.5, marginBottom:12 }}>
            Erstellt einen Link, über den der Kunde dieses Angebot ohne Login ansehen und
            digital annehmen oder ablehnen kann — unterschrieben per Finger/Maus.
          </div>
          <button onClick={erstellen}
            style={{ background:"var(--yellow)", color:"var(--auf-haupt)", border:"none", borderRadius:8,
              padding:"8px 16px", cursor:"pointer", fontWeight: 600, fontSize:13, fontFamily:"inherit" }}>
            Link erstellen
          </button>
        </>
      ) : (
        <>
          <div style={{ display:"flex", gap:8, alignItems:"center" }}>
            <input readOnly value={url}
              style={{ flex:1, minWidth:0, background:"var(--surface2)", color:"var(--text)",
                border:"1px solid var(--border)", borderRadius:8, padding:"8px 12px",
                fontSize:12, fontFamily:"monospace" }} />
            <button onClick={() => kopieren(url)} title="Kopieren"
              style={{ background: kopiert ? "var(--green)" : "var(--surface2)",
                color: kopiert ? "#fff" : "var(--muted)", border:"1px solid var(--border)",
                borderRadius:8, width:34, height:34, flexShrink:0, cursor:"pointer",
                display:"flex", alignItems:"center", justifyContent:"center" }}>
              {kopiert ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <button onClick={deaktivieren}
            style={{ marginTop:8, background:"none", color:"var(--red)", border:"none",
              cursor:"pointer", fontSize:12, fontWeight:600, fontFamily:"inherit",
              display:"flex", alignItems:"center", gap:4, padding:0 }}>
            <Ban size={12} />Link deaktivieren
          </button>
        </>
      )}

      {fehler && (
        <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:8,
          padding:"8px 12px", fontSize:12, marginTop:12 }}>{fehler}</div>
      )}
    </div>
  );
}
