import { useState, useRef } from "react";
import { Users, CircleX, Link, Copy } from "lucide-react";
import { sbClientMitToken, sbBenutzernameVerfuegbar } from "../lib/supabase.js";
import { Label, inputStyle } from "../components/Label.jsx";
import { ROLLEN } from "../config/konstanten.js";

import { linkBasis } from "../lib/plattform.js";
const BENUTZERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;

export function EinladungGenerieren({ session, firmaId, kolonnen }) {
  const [rolle,      setRolle]      = useState("facharbeiter");
  const [kolonneId,  setKolonneId]  = useState("");
  const [zugangsart, setZugangsart] = useState("email");
  const [email,      setEmail]      = useState("");
  // Admin legt den Benutzernamen fest (nicht mehr der Eingeladene selbst,
  // siehe EinladungScreen.jsx) — "Der Admin soll den Benutzernamen
  // festlegen. Der Mitarbeiter dann nur das Passwort."
  const [benutzername,       setBenutzername]       = useState("");
  const [benutzernameStatus, setBenutzernameStatus] = useState(null); // null|"pruefe"|"frei"|"vergeben"
  const [tage,       setTage]       = useState(7);
  const [link,       setLink]       = useState("");
  const [laden,      setLaden]      = useState(false);
  const [fehler,     setFehler]     = useState("");

  const pruefTimer = useRef(null);
  function benutzernameEingegeben(wert) {
    setBenutzername(wert);
    setBenutzernameStatus(null);
    clearTimeout(pruefTimer.current);
    const bereinigt = wert.trim();
    if (bereinigt.length < 3 || !BENUTZERNAME_REGEX.test(bereinigt)) return;
    pruefTimer.current = setTimeout(async () => {
      setBenutzernameStatus("pruefe");
      const frei = await sbBenutzernameVerfuegbar(bereinigt, firmaId);
      setBenutzernameStatus(frei === null ? null : (frei ? "frei" : "vergeben"));
    }, 400);
  }

  async function generieren() {
    if (!firmaId) {
      setFehler("Firma konnte nicht ermittelt werden. Bitte Seite neu laden und erneut versuchen.");
      return;
    }
    const bereinigterBenutzername = benutzername.trim().toLowerCase();
    if (zugangsart === "benutzername") {
      if (bereinigterBenutzername.length < 3 || !BENUTZERNAME_REGEX.test(bereinigterBenutzername)) {
        setFehler("Benutzername muss mindestens 3 Zeichen haben und darf nur Buchstaben, Zahlen, Punkt, Unterstrich und Minus enthalten.");
        return;
      }
      if (benutzernameStatus === "vergeben") {
        setFehler("Dieser Benutzername ist bereits vergeben. Bitte einen anderen wählen.");
        return;
      }
    }
    setLaden(true); setFehler("");
    try {
      const client = sbClientMitToken(session);
      const { data, error } = await client.from("einladungen").insert({
        firma_id:     firmaId,
        rolle,
        kolonne_id:   kolonneId || null,
        zugangsart,
        email:        zugangsart === "email" ? (email || null) : null,
        benutzername: zugangsart === "benutzername" ? bereinigterBenutzername : null,
        läuft_ab_at:  new Date(Date.now() + tage * 86400000).toISOString(),
        max_nutzungen: 1,
      }).select();
      if (error) {
        setFehler(`Einladung konnte nicht erstellt werden: ${error.message?.slice(0,150) || "Unbekannter Fehler"}`);
        setLaden(false);
        return;
      }
      if (data?.[0]?.token) {
        const baseUrl = linkBasis();
        setLink(`${baseUrl}?einladung=${data[0].token}`);
      } else {
        setFehler("Einladung wurde nicht erstellt — keine Rückmeldung vom Server.");
      }
    } catch (e) {
      setFehler("Netzwerkfehler beim Erstellen der Einladung: " + e.message);
    }
    setLaden(false);
  }

  function kopieren() {
    navigator.clipboard.writeText(link);
  }

  return (
    <div style={{ background:"var(--surface)", borderRadius:16, padding:16,
      border:"1.5px solid var(--border)", marginBottom:12 }}>
      <div style={{ fontWeight: 600, fontSize:14, color:"var(--text)",
        marginBottom:12, display:"flex", alignItems:"center", gap:8 }}><Users size={15} /> Mitarbeiter einladen</div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12,
        marginBottom:12 }}>
        <div>
          <Label>Rolle</Label>
          <select value={rolle} onChange={e => setRolle(e.target.value)}
            style={{ ...inputStyle(), padding:"12px 12px" }}>
            {Object.entries(ROLLEN).map(([k,r]) => (
              <option key={k} value={k}>{r.icon} {r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <Label>Gültig (Tage)</Label>
          <select value={tage} onChange={e => setTage(Number(e.target.value))}
            style={{ ...inputStyle(), padding:"12px 12px" }}>
            {[1,3,7,14,30].map(d => (
              <option key={d} value={d}>{d} Tage</option>
            ))}
          </select>
        </div>
      </div>

      {kolonnen?.length > 0 && (rolle === "vorarbeiter" || rolle === "facharbeiter") && (
        <div style={{ marginBottom:12 }}>
          <Label>Kolonne (optional)</Label>
          <select value={kolonneId} onChange={e => setKolonneId(e.target.value)}
            style={{ ...inputStyle(), padding:"12px 12px" }}>
            <option value="">Keine Zuordnung</option>
            {kolonnen.map(k => (
              <option key={k.id} value={k.id}>{k.name}</option>
            ))}
          </select>
        </div>
      )}

      <div style={{ marginBottom:12 }}>
        <Label>Zugangsart</Label>
        <select value={zugangsart} onChange={e => setZugangsart(e.target.value)}
          style={{ ...inputStyle(), padding:"12px 12px" }}>
          <option value="email">E-Mail</option>
          <option value="benutzername">Benutzername (ohne Firmen-E-Mail)</option>
        </select>
        {zugangsart === "benutzername" && (
          <div style={{ color:"var(--muted)", fontSize:12, marginTop:8, lineHeight:1.5 }}>
            Für Mitarbeiter ohne eigene Firmen-Mailadresse — du legst unten den
            Benutzernamen fest, der/die Eingeladene wählt beim Öffnen des Links
            nur noch ein eigenes Passwort. "Passwort vergessen" funktioniert
            dafür nicht; das Passwort muss dann über die Nutzerverwaltung
            zurückgesetzt werden.
          </div>
        )}
      </div>

      {zugangsart === "email" ? (
        <div style={{ marginBottom:12 }}>
          <Label>E-Mail vorausfüllen (optional)</Label>
          <input type="email" value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="mitarbeiter@firma.de" style={inputStyle()} />
        </div>
      ) : (
        <div style={{ marginBottom:12 }}>
          <Label>Benutzername</Label>
          <input type="text" value={benutzername} autoCapitalize="none" autoCorrect="off"
            onChange={e => benutzernameEingegeben(e.target.value)}
            placeholder="z.B. peter.vorarbeiter" style={inputStyle()} />
          {benutzernameStatus === "pruefe" && (
            <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>Prüfe Verfügbarkeit…</div>
          )}
          {benutzernameStatus === "frei" && (
            <div style={{ color:"var(--green)", fontSize:12, marginTop:4 }}>✓ Verfügbar</div>
          )}
          {benutzernameStatus === "vergeben" && (
            <div style={{ color:"var(--red)", fontSize:12, marginTop:4 }}>Bereits vergeben — bitte einen anderen wählen.</div>
          )}
        </div>
      )}

      {fehler && (
        <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
          padding:"8px 16px", marginBottom:8, fontSize:12,
          border:"1px solid var(--red)", display:"flex", alignItems:"center", gap:8 }}>
          <CircleX size={13} /> {fehler}
        </div>
      )}

      <button onClick={generieren} disabled={laden || (zugangsart === "benutzername" && benutzernameStatus === "vergeben")}
        style={{ width:"100%", background:"var(--yellow)", color:"var(--auf-haupt)",
          border:"none", borderRadius:10, padding:12, fontWeight: 600,
          cursor:"pointer", fontFamily:"inherit", fontSize:14,
          display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
        {laden ? "…" : <><Link size={15} /> Einladungslink generieren</>}
      </button>

      {link && (
        <div style={{ marginTop:16 }}>
          <Label>Einladungslink</Label>
          <div style={{ display:"flex", gap:8, marginTop:8 }}>
            <div style={{ flex:1, background:"var(--surface2)",
              borderRadius:10, padding:"8px 12px", fontSize:12,
              color:"var(--text2)", wordBreak:"break-all",
              border:"1px solid var(--border)" }}>
              {link}
            </div>
            <button onClick={kopieren}
              style={{ background:"var(--green)", color:"#fff", border:"none",
                borderRadius:10, padding:"0 16px", cursor:"pointer",
                flexShrink:0, display:"flex", alignItems:"center" }}>
              <Copy size={15} />
            </button>
          </div>
          <div style={{ color:"var(--muted)", fontSize:12, marginTop:8 }}>
            Link per WhatsApp, E-Mail oder QR-Code teilen.
          </div>
        </div>
      )}
    </div>
  );
}
