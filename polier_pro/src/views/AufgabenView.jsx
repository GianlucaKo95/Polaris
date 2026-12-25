import { useState } from "react";
import { Plus, CircleCheck } from "lucide-react";
import { SchnellErstellung } from "./SchnellErstellung.jsx";
import { AufgabenFormular } from "./AufgabenFormular.jsx";
import { leereAufgabe } from "../lib/utils.js";
import { FilterBtn } from "../components/FilterBtn.jsx";
import { AufgabenKarte, AufgabenTabellenKopf } from "../components/AufgabenKarte.jsx";
import { AUFGABEN_STATUS, AUFGABEN_TYPEN } from "../config/konstanten.js";
import { useBackButton } from "../hooks/useBackButton.js";

import { useIstDesktop } from "../hooks/useIstDesktop.js";

export function AufgabenView({ aufgaben, setAufgaben, kolonnen, sbConnected, darfBearbeiten = true, initialFilter = "alle",
  initialEditId = null, kannVorschlagen = false, onVorschlagen, onEntscheiden, darfEntscheiden = darfBearbeiten,
  zeitbuchungen = [], projekt, session, firmaId, profil, startModus = null, onStartEnde }) {
  const istDesktop = useIstDesktop();
  const projektTyp = projekt?.typ;
  const [ansicht,     setAnsicht]     = useState("liste");  // liste | kanban
  const [filter,      setFilter]      = useState(initialFilter);
  // startModus aus „Erfassen“ der App: Formular sofort offen, danach zurück
  const [neuAufgabe,  setNeuAufgabe]  = useState(startModus === "aufgabe" && darfBearbeiten);
  const [neuMangel,   setNeuMangel]   = useState(startModus === "mangel" && darfBearbeiten);
  const ausStart = !!startModus && darfBearbeiten;
  const startEnde = () => { if (ausStart) onStartEnde?.(); };
  // Sprung aus dem Terminplan direkt in eine Aufgabe — initialEditId nur
  // beim ersten Rendern ausgewertet, wie initialFilter auch.
  const [editAufgabe, setEditAufgabe] = useState(() => aufgaben.find(a => a.id === initialEditId) || null);
  useBackButton(neuAufgabe, () => setNeuAufgabe(false));
  useBackButton(neuMangel,  () => setNeuMangel(false));
  useBackButton(editAufgabe, () => setEditAufgabe(null));

  const gefiltert = aufgaben.filter(a => {
    if (filter === "alle")      return true;
    if (filter === "maengel")   return a.ist_mangel;
    if (filter === "offen")     return a.status === "offen";
    if (filter === "kritisch")  return a.prioritaet === "kritisch";
    if (filter === "abgeschlossen") return a.status === "abgeschlossen";
    return a.typ === filter;
  });

  function handleSave(a) {
    if (editAufgabe) {
      setAufgaben(prev => prev.map(x => x.id===a.id ? a : x));
    } else {
      setAufgaben(prev => [a, ...prev]);
    }
    setNeuAufgabe(false);
    setEditAufgabe(null);
    startEnde();
  }

  function handleSchnellSave(neueAufgaben) {
    setAufgaben(prev => [...neueAufgaben, ...prev]);
    setNeuAufgabe(false);
    startEnde();
  }

  function handleDelete(a) {
    setAufgaben(prev => prev.filter(x => x.id !== a.id));
  }

  function handleToggleErledigt(a) {
    const neuerStatus = a.status === "abgeschlossen" ? "offen" : "abgeschlossen";
    setAufgaben(prev => prev.map(x => x.id === a.id ? { ...x, status: neuerStatus } : x));
  }

  if (neuAufgabe) {
    return (
      <SchnellErstellung
        onSave={handleSchnellSave}
        onClose={() => { setNeuAufgabe(false); startEnde(); }}
        projektTyp={projektTyp}
      />
    );
  }

  if (neuMangel) {
    return (
      <AufgabenFormular
        initial={{ ...leereAufgabe(), typ:"mangel", ist_mangel:true }}
        kolonnen={kolonnen}
        alleAufgaben={aufgaben}
        onSave={handleSave}
        onClose={() => { setNeuMangel(false); startEnde(); }}
        projektTyp={projektTyp}
        projektId={projekt?.id} projektName={projekt?.name}
      />
    );
  }

  if (editAufgabe) {
    return (
      <AufgabenFormular
        initial={editAufgabe}
        kolonnen={kolonnen}
        alleAufgaben={aufgaben}
        onSave={handleSave}
        onClose={() => setEditAufgabe(null)}
        projektTyp={projektTyp}
        session={session}
        firmaId={firmaId}
        profil={profil}
        darfEntscheiden={darfEntscheiden}
        onEntscheiden={onEntscheiden}
        nurLesen={!darfBearbeiten}
        projektId={projekt?.id} projektName={projekt?.name}
      />
    );
  }

  const offen         = aufgaben.filter(a => a.status !== "abgeschlossen");
  const stats = {
    gesamt:        aufgaben.length,
    offen:         aufgaben.filter(a=>a.status==="offen").length,
    maengel:       aufgaben.filter(a=>a.ist_mangel && a.status!=="abgeschlossen").length,
    abgeschlossen: aufgaben.filter(a=>a.status==="abgeschlossen").length,
  };

  // Ist-Stunden je Aufgabe: Summe der abgeschlossenen Zeitbuchungen, die
  // beim Stempeln dieser Aufgabe zugeordnet wurden — Grundlage für den
  // Soll/Ist-Produktivitätsvergleich auf der Karte.
  const istStundenProAufgabe = {};
  for (const z of zeitbuchungen) {
    if (!z.aufgabe_id || z.status !== "abgeschlossen" || !z.netto_minuten) continue;
    istStundenProAufgabe[z.aufgabe_id] = (istStundenProAufgabe[z.aufgabe_id] || 0) + z.netto_minuten / 60;
  }

  const zurPruefungListe  = gefiltert.filter(a => a.status === "zur_pruefung");
  const ueberfaelligListe = gefiltert.filter(a => a.status !== "abgeschlossen" && a.status !== "zur_pruefung" && a.faellig_am && String(a.faellig_am).slice(0, 10) < new Date().toLocaleDateString("sv-SE"));
  const offenListe        = gefiltert.filter(a => a.status !== "abgeschlossen" && a.status !== "zur_pruefung" && !ueberfaelligListe.includes(a));
  const erledigtListe     = gefiltert.filter(a => a.status === "abgeschlossen");

  return (
    <div style={{ position:"relative", paddingBottom: istDesktop ? 64 : 0 }}>
      {/* Segment-Reiter über den Gesamtbestand (unabhängig vom Chip-Filter darunter) */}
      <div role={istDesktop ? undefined : "tablist"} aria-label={istDesktop ? undefined : "Aufgaben filtern"}
        style={istDesktop ? { display:"flex", alignItems:"center", gap:4, marginBottom:16 } : { display:"grid", gridTemplateColumns:"repeat(4, minmax(0, 1fr))",
        gap:2, padding:2, background:"var(--surface2)", borderRadius:10, marginBottom:12 }}>
        {[["alle","Alle",stats.gesamt],["offen","Offen",stats.offen],["maengel","Mängel",stats.maengel],["abgeschlossen","Fertig",stats.abgeschlossen]].map(([k,l,v]) => istDesktop ? (
          <button key={k} className="desk-nav" aria-pressed={filter===k} onClick={() => setFilter(k)}
            style={{ height:32, padding:"0 12px", background: filter===k ? "var(--surface2)" : "none", color: filter===k ? "var(--text)" : "var(--text2)",
              border:"none", borderRadius:6, fontSize:14, fontWeight: filter===k ? 500 : 400, cursor:"pointer", fontFamily:"inherit", display:"flex", gap:8 }}>
            {l} <span style={{ fontFamily:"var(--font-zahl)", color:"var(--muted)" }}>{v}</span>
          </button>
        ) : (
          <button key={k} role="tab" aria-selected={filter===k} onClick={() => setFilter(k)}
            style={{ minHeight:44, background: filter===k ? "var(--surface)" : "transparent", color: filter===k ? "var(--text)" : "var(--text2)",
              border:"none", borderRadius:8, boxShadow: filter===k ? "0 1px 2px rgba(22,24,29,0.08)" : "none", textAlign:"center",
              fontSize:14, fontWeight: filter===k ? 500 : 400, cursor:"pointer", fontFamily:"inherit" }}>
            {l} <span className="num" style={{ color:"var(--muted)" }}>{v}</span>
          </button>
        ))}
        {istDesktop && darfBearbeiten && (
          <div style={{ marginLeft:"auto", display:"flex", gap:8 }}>
            <button onClick={() => setNeuMangel(true)} className="desk-nav"
              style={{ height:36, padding:"0 12px", background:"var(--surface)", color:"var(--text)", border:"1px solid var(--border2)", borderRadius:8,
                fontFamily:"inherit", fontSize:14, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
              <Plus size={16} strokeWidth={1.5} /> Mangel
            </button>
            <button onClick={() => setNeuAufgabe(true)}
              style={{ height:36, padding:"0 16px", background:"var(--text)", color:"var(--surface)", border:"none", borderRadius:8,
                fontFamily:"inherit", fontSize:14, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
              <Plus size={16} strokeWidth={1.5} /> Aufgabe
            </button>
          </div>
        )}
      </div>

      {/* Toolbar (Desktop: Gewerke und Liste/Kanban in einer Zeile, leise Segmente) */}
      {istDesktop && (
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:16, marginBottom:16 }}>
          <div className="filter-reiter" style={{ display:"flex" }}>
            {[["alle","Alle Gewerke"],["kritisch","Kritisch"],["beton","Betonage"],["schalung","Schalung"],["bewehrung","Bewehrung"]].map(([k,l]) => (
              <button key={k} aria-pressed={filter===k} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <div className="filter-reiter" style={{ display:"flex" }}>
            {[["liste","Liste"],["kanban","Kanban"]].map(([v,l]) => (
              <button key={v} aria-pressed={ansicht===v} onClick={() => setAnsicht(v)}>{l}</button>
            ))}
          </div>
        </div>
      )}
      {!istDesktop && <>
      {darfBearbeiten && (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(2, minmax(0, 1fr))", gap:8, marginBottom:12 }}>
          {[["Mangel melden", () => setNeuMangel(true)], ["Aufgabe anlegen", () => setNeuAufgabe(true)]].map(([l, fn]) => (
            <button key={l} className="tipp" onClick={fn}
              style={{ height:48, borderRadius:8, border:"1px solid var(--border2)", background:"var(--surface)", color:"var(--text)",
                fontFamily:"inherit", fontSize:16, display:"flex", alignItems:"center", justifyContent:"center", gap:8, cursor:"pointer" }}>
              <Plus size={20} strokeWidth={1.5} /> {l}
            </button>
          ))}
        </div>
      )}
      <div style={{ display:"flex", gap:8, marginBottom:4, overflowX:"auto", margin:"0 -16px 4px", padding:"0 16px" }}>
        {[["alle","Alle Gewerke"],["kritisch","Kritisch"],["beton","Betonage"],["schalung","Schalung"],["bewehrung","Bewehrung"]].map(([k,l]) => (
          <FilterBtn key={k} active={filter===k} onClick={() => setFilter(k)}>{l}</FilterBtn>
        ))}
      </div>
      </>}

      {/* Liste — nach Dringlichkeit gruppiert */}
      {(ansicht === "liste" || !istDesktop) && (
        <div>
          {gefiltert.length === 0 && (
            <div style={{ textAlign:"center", padding:"32px 16px", color:"var(--text2)", fontSize:14 }}>
              <CircleCheck size={32} strokeWidth={1.5} color="var(--muted)" style={{ marginBottom:8 }} />
              <div>{filter === "maengel" ? "Keine Mängel erfasst" : "Keine Aufgaben gefunden"}</div>
            </div>
          )}

          {zurPruefungListe.length > 0 && (
            <>
              <SektionsTitel label="Zur Prüfung" />
              <AufgabenGruppe d={istDesktop}>{zurPruefungListe.map(a => (
                <AufgabenKarte key={a.id} aufgabe={a} kolonnen={kolonnen} istStunden={istStundenProAufgabe[a.id] || 0}
                  onClick={() => (darfBearbeiten || kannVorschlagen) && setEditAufgabe(a)}
                  onDelete={darfBearbeiten ? handleDelete : undefined}
                  onEntscheiden={darfEntscheiden ? onEntscheiden : undefined} />
              ))}</AufgabenGruppe>
            </>
          )}

          {ueberfaelligListe.length > 0 && (
            <>
              <SektionsTitel label="Überfällig" />
              <AufgabenGruppe d={istDesktop}>{ueberfaelligListe.map(a => (
                <AufgabenKarte key={a.id} aufgabe={a} kolonnen={kolonnen} istStunden={istStundenProAufgabe[a.id] || 0}
                  onClick={() => (darfBearbeiten || kannVorschlagen) && setEditAufgabe(a)}
                  onDelete={darfBearbeiten ? handleDelete : undefined}
                  onToggleErledigt={darfBearbeiten ? handleToggleErledigt : undefined}
                  onVorschlagen={kannVorschlagen ? onVorschlagen : undefined} />
              ))}</AufgabenGruppe>
            </>
          )}

          {offenListe.length > 0 && (
            <>
              <SektionsTitel label="Offen" />
              <AufgabenGruppe d={istDesktop}>{offenListe.map(a => (
                <AufgabenKarte key={a.id} aufgabe={a} kolonnen={kolonnen} istStunden={istStundenProAufgabe[a.id] || 0}
                  onClick={() => (darfBearbeiten || kannVorschlagen) && setEditAufgabe(a)}
                  onDelete={darfBearbeiten ? handleDelete : undefined}
                  onToggleErledigt={darfBearbeiten ? handleToggleErledigt : undefined}
                  onVorschlagen={kannVorschlagen ? onVorschlagen : undefined} />
              ))}</AufgabenGruppe>
            </>
          )}

          {erledigtListe.length > 0 && (
            <>
              <SektionsTitel label="Erledigt" />
              <AufgabenGruppe d={istDesktop}>{erledigtListe.map(a => (
                <AufgabenKarte key={a.id} aufgabe={a} kolonnen={kolonnen} istStunden={istStundenProAufgabe[a.id] || 0}
                  onClick={() => (darfBearbeiten || kannVorschlagen) && setEditAufgabe(a)}
                  onDelete={darfBearbeiten ? handleDelete : undefined}
                  onToggleErledigt={darfBearbeiten ? handleToggleErledigt : undefined} />
              ))}</AufgabenGruppe>
            </>
          )}
        </div>
      )}

      {/* Kanban */}
      {istDesktop && ansicht === "kanban" && (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(2,1fr)", gap:12 }}>
          {Object.entries(AUFGABEN_STATUS).map(([statusKey, statusCfg]) => {
            const spalte = gefiltert.filter(a => a.status === statusKey);
            return (
              <div key={statusKey} style={{ background:"var(--surface2)",
                padding:8, border:"1px solid var(--border)" }}>
                <div style={{ display:"flex", justifyContent:"space-between",
                  alignItems:"center", marginBottom:8 }}>
                  <div style={{ color:statusCfg.farbe, fontWeight: 600, fontSize:12 }}>
                    {statusCfg.label}
                  </div>
                  <div style={{ background:statusCfg.bg, color:statusCfg.farbe,
                    padding:"1px 8px", fontSize:12,
                    fontWeight: 600 }}>{spalte.length}</div>
                </div>
                {spalte.map(a => (
                  <div key={a.id} onClick={() => (darfBearbeiten || kannVorschlagen) && setEditAufgabe(a)}
                    style={{ background:"var(--surface)",
                      padding:"8px 12px", marginBottom:8, cursor:"pointer",
                      borderLeft:`3px solid ${AUFGABEN_TYPEN[a.typ]?.farbe || "var(--muted)"}` }}>
                    <div style={{ color:"var(--text)", fontWeight:600, fontSize:12 }}>
                      {a.titel}
                    </div>
                    {a.zustaendig && (
                      <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>
                        {a.zustaendig}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}

// Desktop: Aufgaben einer Gruppe als Tafel mit Kopfzeile; Handy: Karten wie bisher
function AufgabenGruppe({ d, children }) {
  if (!d) return <div className="app-liste" style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, overflow:"hidden" }}>{children}</div>;
  return <div className="listen-gruppe"><AufgabenTabellenKopf />{children}</div>;
}

function SektionsTitel({ label }) {
  if (document.documentElement.dataset.layout === "desktop") return (
    <h2 style={{ margin:"24px 0 12px", fontSize:16, lineHeight:"24px", fontWeight:500, color:"var(--text)" }}>{label}</h2>
  );
  return <h2 style={{ margin:"20px 0 8px", fontSize:16, lineHeight:"24px", fontWeight:500, color:"var(--text)" }}>{label}</h2>;
}
