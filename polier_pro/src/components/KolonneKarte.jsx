import { useState } from "react";
import { MapPin, HardHat, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { MitarbeiterZeilen } from "./MitarbeiterZeilen.jsx";
import { SwipeToDelete } from "./SwipeToDelete.jsx";
import { sha256Hex } from "../lib/utils.js";
import { useIstDesktop } from "../hooks/useIstDesktop.js";

export function KolonneKarte({ k, zeitdaten, vonDatum, bisDatum, zeitenGeladen, setKolonnen, darfBearbeiten = true, kannKolonneLoeschen = false }) {
  const desk = useIstDesktop();
  const [expanded, setExpanded] = useState(false);
  const [neuerName, setNeuerName] = useState("");
  const [neuePin,  setNeuePin]  = useState("");
  const [hinzufuegenFehler, setHinzufuegenFehler] = useState("");
  const mas = k.mitarbeiter || [];
  const totalMann = mas.length;

  function kolonneLoeschen() {
    if (!setKolonnen) return;
    setKolonnen(prev => prev.filter(kol => kol.id !== k.id));
  }

  // PIN wird nur gehasht gespeichert (Kolonnen sind für alle Firmenmitglieder
  // lesbar) — Mitarbeiter ohne eigenen Account bestätigen sich damit beim
  // Sammelstempeln selbst, statt dass der Vorarbeiter einfach für sie
  // abhaken kann.
  async function mitarbeiterHinzufuegen() {
    if (!setKolonnen) return;
    setHinzufuegenFehler("");
    if (!neuerName.trim()) { setHinzufuegenFehler("Bitte einen Namen eingeben."); return; }
    if (!/^\d{4}$/.test(neuePin)) { setHinzufuegenFehler("Bitte eine 4-stellige PIN eingeben."); return; }
    const neu = { id: Date.now(), name: neuerName.trim(), pinHash: await sha256Hex(neuePin) };
    setKolonnen(prev => prev.map(kol =>
      kol.id === k.id ? { ...kol, mitarbeiter: [...(kol.mitarbeiter||[]), neu] } : kol
    ));
    setNeuerName(""); setNeuePin("");
  }

  function mitarbeiterEntfernen(id) {
    if (!setKolonnen) return;
    setKolonnen(prev => prev.map(kol =>
      kol.id === k.id ? { ...kol, mitarbeiter: (kol.mitarbeiter||[]).filter(m => m.id !== id) } : kol
    ));
  }

  // Stunden dieser Kolonne aus Zeitdaten
  const kolonneH = zeitdaten.filter(z => {
    if (!mas.length) return false;
    return mas.some(ma => {
      if (ma.erfasstIdent) return z.person?.ident === ma.erfasstIdent;
      const vn = (z.person?.formattedName || "").toLowerCase();
      return vn.includes(ma.name.split(" ")[0].toLowerCase()) ||
             vn.includes(ma.name.split(" ").pop().toLowerCase());
    });
  }).reduce((s, z) => s + (z.hours||0) + (z.minutes||0)/60, 0);

  const anwesend = mas.filter(ma => zeitdaten.some(z => {
    if (ma.erfasstIdent) return z.person?.ident === ma.erfasstIdent;
    const vn = (z.person?.formattedName || "").toLowerCase();
    return vn.includes(ma.name.split(" ")[0].toLowerCase()) ||
           vn.includes(ma.name.split(" ").pop().toLowerCase());
  })).length;

  return (
    <div style={{ marginBottom:8 }}>
      {/* Kolonne Header — nach links wischen legt den Löschen-Button frei */}
      {(() => {
        // Desktop: kein Wisch-Löschen (mit der Maus nicht bedienbar, und die
        // eckige Wischfläche schnitt die runden Kartenecken an) – stattdessen
        // ein Löschen-Knopf im Kopf.
        const karte = (
      <div style={{ background: "var(--surface)", borderRadius: expanded ? "12px 12px 0 0" : 12,
        padding:"12px 16px", border:`1px solid ${'var(--border)'}`,
        borderBottom: expanded ? "none" : undefined }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
          <div style={{ flex:1 }}>
            <div style={{ color: "var(--text)", fontWeight: 600, fontSize:16 }}>{k.name}</div>
            <div style={{ color: "var(--muted)", fontSize:12, marginTop:2,
              display:"flex", alignItems:"center", gap:4 }}><MapPin size={11} /> {k.einsatz}</div>
            {k.vorarbeiter && (
              <div style={{ color: "var(--muted)", fontSize:12, marginTop:2,
                display:"flex", alignItems:"center", gap:4 }}><HardHat size={11} /> VA: {k.vorarbeiter}</div>
            )}
          </div>
          <div style={{ textAlign:"right" }}>
            {zeitenGeladen && kolonneH > 0 ? (
              <div style={{ color: "var(--yellow)", fontWeight: 600, fontSize:18 }}>{kolonneH.toFixed(1)}h</div>
            ) : (
              <div style={{ color: "var(--yellow)", fontSize:13,
                display:"flex", alignItems:"center", gap:4, justifyContent:"flex-end" }}><HardHat size={13} /> {totalMann} Mann</div>
            )}
            {zeitenGeladen && (
              <div style={{ color: "var(--muted)", fontSize:12 }}>
                {anwesend}/{totalMann} anwesend
              </div>
            )}
          </div>
            {desk && kannKolonneLoeschen && setKolonnen && (
              <button className="zeilen-knopf loeschen" onClick={() => { if (window.confirm(`Kolonne „${k.name}“ von der Baustelle entfernen?`)) kolonneLoeschen(); }}
                aria-label="Kolonne entfernen" title="Kolonne entfernen" style={{ marginLeft:8, marginTop:-4 }}><Trash2 size={16} strokeWidth={1.5} /></button>
            )}
        </div>

        {/* Fortschrittsbalken Anwesenheit */}
        {zeitenGeladen && totalMann > 0 && (
          <div style={{ marginTop:12 }}>
            <div style={{ background: "var(--border)", borderRadius:4, height:5 }}>
              <div style={{ background: anwesend === totalMann ? "var(--green)" : "var(--yellow)",
                width:`${(anwesend/totalMann)*100}%`, height:"100%", borderRadius:4, transition:"width 0.4s" }} />
            </div>
          </div>
        )}

        {/* MA-Vorschau: Kürzel nebeneinander (nicht überlappend, sonst unlesbar) */}
        <div style={{ display:"flex", alignItems:"center", marginTop:12, gap:8 }}>
          {/* Kürzel dürfen verdeckt werden, der Knopf rechts nie (kleine iPhones) */}
          <div style={{ display:"flex", gap:4, minWidth:0, overflow:"hidden" }}>
            {mas.slice(0,5).map(ma => (
              <div key={ma.id} title={ma.name} style={{ width:28, height:28, borderRadius:14, background:"var(--surface2)",
                display:"flex", alignItems:"center", justifyContent:"center", color:"var(--text2)", fontSize:12, fontWeight:500 }}>
                {ma.name.split(" ").map(n=>n[0]).join("").slice(0,2).toUpperCase()}
              </div>
            ))}
            {mas.length > 5 && (
              <div style={{ width:28, height:28, borderRadius:14, background:"var(--surface2)",
                display:"flex", alignItems:"center", justifyContent:"center", color:"var(--text2)", fontSize:12 }}>+{mas.length-5}</div>
            )}
          </div>
          <button onClick={() => setExpanded(e => !e)} aria-expanded={expanded} className="tipp"
            style={{ marginLeft:"auto", flexShrink:0, whiteSpace:"nowrap", background:"var(--surface)", border:"1px solid var(--border2)", color:"var(--text)",
              borderRadius:8, padding:"0 12px", height: desk ? 32 : 40, cursor:"pointer", fontSize: desk ? 13 : 14, fontFamily:"inherit",
              display:"flex", alignItems:"center", gap:8 }}>
            {expanded ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}{expanded ? "Zuklappen" : `${mas.length} Mitarbeiter`}
          </button>
        </div>
      </div>
        );
        return desk ? karte : (
          <SwipeToDelete onDelete={kannKolonneLoeschen && setKolonnen ? kolonneLoeschen : undefined}>{karte}</SwipeToDelete>
        );
      })()}

      {/* Aufgeklappte MA-Liste */}
      {expanded && (
        <div style={{ background: "var(--surface2)", borderRadius:"0 0 12px 12px",
          border:`1px solid ${'var(--border)'}`, borderTop:"none", padding:"8px 12px" }}>
          {mas.map(ma => (
            <SwipeToDelete key={ma.id}
              onDelete={darfBearbeiten && setKolonnen ? () => mitarbeiterEntfernen(ma.id) : undefined}>
              <MitarbeiterZeilen
                ma={ma}
                zeitdaten={zeitdaten}
                vonDatum={vonDatum}
                bisDatum={bisDatum}
              />
            </SwipeToDelete>
          ))}

          {/* Mitarbeiter hinzufügen */}
          {darfBearbeiten && setKolonnen && (
            <div style={{ marginTop:12 }}>
              <div style={{ display:"flex", gap:8 }}>
                <input value={neuerName}
                  onChange={e=>{ setNeuerName(e.target.value); setHinzufuegenFehler(""); }}
                  placeholder="Name des Mitarbeiters"
                  style={{ flex:1, background:"var(--surface)", color:"var(--text)",
                    border:"1px solid var(--border)", borderRadius:8,
                    padding:"8px 12px", fontSize:12, fontFamily:"inherit" }} />
                <input value={neuePin}
                  onChange={e=>{ setNeuePin(e.target.value.replace(/\D/g,"").slice(0,4)); setHinzufuegenFehler(""); }}
                  placeholder="PIN" type="password" inputMode="numeric" maxLength={4}
                  onKeyDown={e => e.key==="Enter" && mitarbeiterHinzufuegen()}
                  style={{ width:64, background:"var(--surface)", color:"var(--text)",
                    border:"1px solid var(--border)", borderRadius:8,
                    padding:"8px 12px", fontSize:12, fontFamily:"inherit", textAlign:"center" }} />
              </div>
              <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>
                4-stellige PIN (Pflichtfeld), mit der sich {neuerName.trim() || "die Person"} beim Sammelstempeln selbst bestätigt.
              </div>
              {hinzufuegenFehler && (
                <div style={{ color:"var(--red)", fontSize:12, marginTop:4, fontWeight:600 }}>
                  {hinzufuegenFehler}
                </div>
              )}
              <button onClick={mitarbeiterHinzufuegen}
                style={{ width:"100%", marginTop:8,
                  background: "var(--yellow)", color:"var(--auf-haupt)",
                  border:"none", borderRadius:8, padding:"8px 16px",
                  cursor:"pointer", fontSize:12,
                  fontWeight: 600, fontFamily:"inherit" }}>
                + Hinzufügen
              </button>
            </div>
          )}

          {/* Kolonnen-Summe */}
          {zeitenGeladen && kolonneH > 0 && (
            <div style={{ display:"flex", justifyContent:"space-between",
              background: "var(--border)", borderRadius:8, padding:"8px 12px", marginTop:8 }}>
              <div style={{ color: "var(--muted)", fontSize:12 }}>Kolonne gesamt</div>
              <div style={{ color: "var(--yellow)", fontWeight: 600, fontSize:16 }}>{kolonneH.toFixed(1)} h</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
