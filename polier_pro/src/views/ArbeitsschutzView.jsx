import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { sbClientMitToken } from "../lib/supabase.js";
import {
  QUALI_ARTEN, qualiLabel, gueltigBisVorschlag, qualiStand, personen, unterweisungsStand, luecken, normName,
} from "../lib/arbeitsschutz.js";
import { GbEditor, UnterweisungZeile, feld, knopf, karte, zahl, datumDe, heuteIso } from "../components/Arbeitsschutz.jsx";

// Arbeitsschutz über alle Baustellen (Büro): Lücken, Qualifikationen je Person,
// Unterweisungen, Gefährdungsbeurteilungen. Logik in lib/arbeitsschutz.js.

// Kolonnen aller Baustellen (wie in der Plantafel)
export function useAlleKolonnen(session, projekte) {
  const [kolonnen, setKolonnen] = useState([]);
  useEffect(() => {
    if (!session?.access_token) {
      let demo = [];
      try { demo = JSON.parse(localStorage.getItem("polaris.kolonnen.demo") || "[]"); } catch { /* leer */ }
      setKolonnen([...projekte.flatMap(p => (p.kolonnen || []).map(k => ({ ...k, projekt_id: k.projekt_id ?? p.id }))), ...demo]);
      return;
    }
    const ids = projekte.map(p => p.id);
    if (!ids.length) return;
    sbClientMitToken(session).from("kolonnen").select("name,vorarbeiter,mitarbeiter,projekt_id").in("projekt_id", ids).then(r => setKolonnen(r.data || []));
  }, [session?.access_token, projekte.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return kolonnen;
}

const FARBE = { abgelaufen: "var(--red)", bald: "var(--akzent)", ok: "var(--green)", fehlt: "var(--red)" };
const BEREICHE = [["luecken", "Übersicht"], ["quali", "Qualifikationen"], ["unterweisungen", "Unterweisungen"], ["gb", "Gefährdungsbeurteilungen"]];

export function ArbeitsschutzView({ session, projekte = [], api, firmaName = "", darfBearbeiten = false }) {
  const heute = heuteIso();
  const kolonnen = useAlleKolonnen(session, projekte);
  const { quali, unter, gb } = api;
  const [bereich, setBereich] = useState("luecken");
  const [qualiDialog, setQualiDialog] = useState(null);
  const [gbBaustelle, setGbBaustelle] = useState(null);
  const aktive = projekte.filter(p => !p.archiviert);
  const projekt = id => projekte.find(p => String(p.id) === String(id));
  const ps = useMemo(() => personen({ kolonnen, qualifikationen: quali.zeilen, unterweisungen: unter.zeilen }), [kolonnen, quali.zeilen, unter.zeilen]);
  const stand = useMemo(() => unterweisungsStand(ps, unter.zeilen, heute), [ps, unter.zeilen, heute]);
  const liste = useMemo(() => luecken({ baustellen: projekte, kolonnen, qualifikationen: quali.zeilen, unterweisungen: unter.zeilen, gefaehrdungen: gb.zeilen, heute }),
    [projekte, kolonnen, quali.zeilen, unter.zeilen, gb.zeilen, heute]);
  const fehler = quali.fehler || unter.fehler || gb.fehler;

  return (
    <div>
      <div style={{ display: "flex", gap: 4, marginBottom: 16, flexWrap: "wrap" }}>
        {BEREICHE.map(([id, l]) => <button key={id} onClick={() => setBereich(id)} aria-pressed={bereich === id}
          style={{ ...knopf(false), height: 34, border: "none", background: bereich === id ? "var(--surface2)" : "none", fontWeight: bereich === id ? 500 : 400 }}>
          {l}{id === "luecken" && liste.filter(x => x.schwer).length ? <span style={{ ...zahl, color: "var(--red)", marginLeft: 6 }}>{liste.filter(x => x.schwer).length}</span> : null}</button>)}
      </div>
      {fehler && <div role="alert" style={{ color: "var(--red)", background: "var(--rbg)", borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 13 }}>
        {/fehlt noch|does not exist|schema cache/i.test(fehler) ? `Supabase findet die Tabellen für den Arbeitsschutz nicht. Falls supabase-arbeitsschutz.sql schon ausgeführt ist, im SQL-Editor „notify pgrst, 'reload schema';“ ausführen und die Seite neu laden. ${fehler.split("Meldung von Supabase: ")[1] ? `Meldung: ${fehler.split("Meldung von Supabase: ")[1]}` : ""}` : fehler}</div>}

      {bereich === "luecken" && (
        <div style={karte}>
          <div style={{ fontWeight: 500, marginBottom: 8 }}>Was fehlt oder bald abläuft</div>
          {!liste.length ? <div style={{ color: "var(--text2)" }}>Keine Lücken. Alle Personen in den Kolonnen sind unterwiesen, Nachweise gültig, jede besetzte Baustelle hat eine freigegebene Gefährdungsbeurteilung und einen Ersthelfer.</div>
            : liste.map((x, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "12px minmax(0,1fr) minmax(0,1.6fr) auto", gap: 12, alignItems: "center", padding: "10px 0", borderTop: i ? "1px solid var(--border)" : "none", fontSize: 14 }}>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: x.schwer ? "var(--red)" : "var(--akzent)" }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.wer}</span>
                <span style={{ color: "var(--text2)" }}>{x.text}</span>
                {x.art === "gb" && darfBearbeiten ? <button style={{ ...knopf(), height: 32 }} onClick={() => { setGbBaustelle(x.baustelle); setBereich("gb"); }}>Öffnen</button>
                  : x.art === "quali" && darfBearbeiten ? <button style={{ ...knopf(), height: 32 }} onClick={() => setBereich("quali")}>Nachweise</button> : <span />}
              </div>
            ))}
          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 10 }}>Berücksichtigt werden Personen, die in einer Kolonne stehen. Unterweisungen führt der Polier auf der Baustelle im Reiter „Arbeitsschutz“ durch.</div>
        </div>
      )}

      {bereich === "quali" && (
        <div style={karte}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
            <div style={{ fontWeight: 500, flex: 1 }}>Qualifikationen und Nachweise</div>
            {darfBearbeiten && <button style={knopf(true)} onClick={() => setQualiDialog({ person: "", art: "ersthelfer", erworben_am: heute, gueltig_bis: gueltigBisVorschlag("ersthelfer", heute), notiz: "" })}><Plus size={16} /> Nachweis</button>}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr style={{ color: "var(--text2)", textAlign: "left" }}><th style={{ padding: 8, fontWeight: 400 }}>Person</th><th style={{ padding: 8, fontWeight: 400 }}>Jährliche Unterweisung</th><th style={{ padding: 8, fontWeight: 400 }}>Nachweise</th></tr></thead>
              <tbody>{stand.map(p => {
                const qs = quali.zeilen.filter(q => normName(q.person) === p.schluessel).sort((a, b) => String(a.gueltig_bis || "9").localeCompare(String(b.gueltig_bis || "9")));
                return <tr key={p.schluessel} style={{ borderTop: "1px solid var(--border)", verticalAlign: "top" }}>
                  <td style={{ padding: 8 }}>{p.name}<div style={{ fontSize: 12.5, color: "var(--muted)" }}>{p.kolonnen.join(", ") || "in keiner Kolonne"}</div></td>
                  <td style={{ padding: 8, color: FARBE[p.stand] }}>{p.stand === "fehlt" ? "fehlt" : `${datumDe(p.letzte)}, fällig ${datumDe(p.faellig)}`}</td>
                  <td style={{ padding: 8 }}>{qs.length ? qs.map(q => {
                    const st = qualiStand(q, heute);
                    return <button key={q.id} onClick={() => darfBearbeiten && setQualiDialog(q)} style={{ all: "unset", cursor: darfBearbeiten ? "pointer" : "default", display: "block", fontSize: 13.5, padding: "2px 0" }}>
                      <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 4, background: FARBE[st], marginRight: 6 }} aria-hidden="true" />
                      {qualiLabel(q.art, q.bezeichnung)}<span style={{ color: st === "ok" ? "var(--muted)" : FARBE[st] }}>{q.gueltig_bis ? ` · bis ${datumDe(q.gueltig_bis)}` : ""}</span></button>;
                  }) : <span style={{ color: "var(--muted)" }}>–</span>}
                    {darfBearbeiten && <button style={{ all: "unset", cursor: "pointer", fontSize: 13, color: "var(--text2)", marginTop: 4 }}
                      onClick={() => setQualiDialog({ person: p.name, art: "ersthelfer", erworben_am: heute, gueltig_bis: gueltigBisVorschlag("ersthelfer", heute), notiz: "" })}>+ Nachweis</button>}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {!stand.length && <div style={{ color: "var(--text2)", marginTop: 8 }}>Noch keine Personen. Sie kommen aus den Kolonnen der Baustellen oder über „Nachweis“.</div>}
        </div>
      )}

      {bereich === "unterweisungen" && (
        <div style={karte}>
          <div style={{ fontWeight: 500, marginBottom: 4 }}>Unterweisungen</div>
          <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 8 }}>Durchgeführt werden sie auf der Baustelle im Reiter „Arbeitsschutz“; die Teilnehmer unterschreiben auf dem Handy oder Tablet.</div>
          {!unter.zeilen.length ? <div style={{ color: "var(--muted)" }}>Noch keine Unterweisung erfasst.</div>
            : [...unter.zeilen].sort((a, b) => String(b.datum || "").localeCompare(String(a.datum || ""))).map(u => <UnterweisungZeile key={u.id} u={u} baustelle={projekt(u.projekt_id)?.name || ""} firma={firmaName} />)}
        </div>
      )}

      {bereich === "gb" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 280px) 1fr", gap: 16, alignItems: "start" }}>
          <div style={karte}>
            {aktive.map(p => {
              const g = gb.zeilen.filter(x => String(x.projekt_id) === String(p.id)).sort((a, b) => String(b.created_at || b.id).localeCompare(String(a.created_at || a.id)))[0];
              return <button key={p.id} onClick={() => setGbBaustelle(p.id)} style={{ all: "unset", cursor: "pointer", display: "block", width: "100%", padding: "8px 10px", borderRadius: 8, boxSizing: "border-box",
                background: String(gbBaustelle) === String(p.id) ? "var(--surface2)" : "none" }}>
                <div>{p.name}</div><div style={{ fontSize: 12.5, color: g?.status === "freigegeben" ? "var(--green)" : g ? "var(--akzent)" : "var(--muted)" }}>{g ? (g.status === "freigegeben" ? `freigegeben ${datumDe(g.freigegeben_am)}` : "Entwurf") : "keine"}</div>
              </button>;
            })}
            {!aktive.length && <div style={{ color: "var(--muted)" }}>Keine aktiven Baustellen.</div>}
          </div>
          <div>{gbBaustelle != null ? <GbFuerBaustelle key={gbBaustelle} projekt={projekt(gbBaustelle)} gbApi={gb} darfBearbeiten={darfBearbeiten} firma={firmaName} />
            : <div style={{ ...karte, color: "var(--text2)" }}>Baustelle wählen. Jede besetzte Baustelle braucht eine Gefährdungsbeurteilung (§ 5 ArbSchG); die Vorlagen enthalten typische Tätigkeiten im Dachbau.</div>}</div>
        </div>
      )}

      {qualiDialog && <QualiDialog q={qualiDialog} personenNamen={ps.map(p => p.name)} onSchliessen={() => setQualiDialog(null)}
        onSpeichern={async q => { await quali.speichern(q); setQualiDialog(null); }} onLoeschen={qualiDialog.id ? async () => { await quali.loeschen(qualiDialog.id); setQualiDialog(null); } : null} />}
    </div>
  );
}

// Gefährdungsbeurteilung einer Baustelle: neueste Fassung, frühere darunter
export function GbFuerBaustelle({ projekt, gbApi, darfBearbeiten, darfAbhaken = false, firma = "" }) {
  const fassungen = gbApi.zeilen.filter(g => String(g.projekt_id) === String(projekt?.id)).sort((a, b) => Number(b.id) - Number(a.id));
  const aktuell = fassungen[0];
  const [arbeitet, setArbeitet] = useState(false);
  if (!projekt) return null;
  const neu = async (basis = null) => {
    setArbeitet(true);
    try { await gbApi.speichern({ projekt_id: projekt.id, datum: heuteIso(), status: "entwurf", taetigkeiten: basis ? basis.taetigkeiten.map(t => ({ ...t })) : [], notiz: basis?.notiz || "" }); }
    finally { setArbeitet(false); }
  };
  if (!aktuell) return (
    <div style={karte}>
      <div style={{ fontWeight: 500, marginBottom: 4 }}>{projekt.name}</div>
      <div style={{ color: "var(--text2)", marginBottom: 12 }}>Noch keine Gefährdungsbeurteilung.</div>
      {darfBearbeiten && <button style={knopf(true)} disabled={arbeitet} onClick={() => neu()}><Plus size={16} /> Anlegen</button>}
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontWeight: 500, fontSize: 16 }}>{projekt.name}</div>
      <GbEditor key={`${aktuell.id}-${aktuell.status}`} gb={aktuell} darfBearbeiten={darfBearbeiten} darfAbhaken={darfAbhaken} baustelle={projekt.name} firma={firma}
        onSpeichern={g => gbApi.speichern({ ...aktuell, taetigkeiten: g.taetigkeiten, notiz: g.notiz })}
        onFreigeben={g => gbApi.speichern({ ...aktuell, taetigkeiten: g.taetigkeiten, status: "freigegeben", freigegeben_am: new Date().toISOString() })}
        onNeueFassung={g => neu(g)}
        onLoeschen={aktuell.status !== "freigegeben" && fassungen.length ? () => window.confirm("Den Entwurf löschen?") && gbApi.loeschen(aktuell.id) : null} />
      {fassungen.length > 1 && <div style={{ fontSize: 13, color: "var(--muted)" }}>Frühere Fassungen: {fassungen.slice(1).map(f => `${datumDe(f.datum)} (${f.status === "freigegeben" ? "freigegeben" : "Entwurf"})`).join(", ")}</div>}
    </div>
  );
}

function QualiDialog({ q, personenNamen, onSchliessen, onSpeichern, onLoeschen }) {
  const [f, setF] = useState(q);
  const art = QUALI_ARTEN.find(a => a.art === f.art);
  return (
    <div onMouseDown={onSchliessen} style={{ position: "fixed", inset: 0, background: "rgba(22,24,29,0.32)", zIndex: 300, display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "10vh" }}>
      <div role="dialog" aria-label="Nachweis" onMouseDown={e => e.stopPropagation()} style={{ ...karte, width: 480, maxWidth: "calc(100vw - 32px)", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontWeight: 500, fontSize: 16 }}>{q.id ? "Nachweis bearbeiten" : "Neuer Nachweis"}</div>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Person
          <input list="as-personen" style={{ ...feld, marginTop: 4 }} value={f.person} onChange={e => setF({ ...f, person: e.target.value })} />
          <datalist id="as-personen">{personenNamen.map(n => <option key={n} value={n} />)}</datalist></label>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Art
          <select style={{ ...feld, marginTop: 4 }} value={f.art} onChange={e => setF({ ...f, art: e.target.value, gueltig_bis: gueltigBisVorschlag(e.target.value, f.erworben_am) })}>
            {QUALI_ARTEN.map(a => <option key={a.art} value={a.art}>{a.label}</option>)}</select></label>
        {f.art === "sonstiges" && <label style={{ fontSize: 13, color: "var(--text2)" }}>Bezeichnung<input style={{ ...feld, marginTop: 4 }} value={f.bezeichnung || ""} onChange={e => setF({ ...f, bezeichnung: e.target.value })} /></label>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label style={{ fontSize: 13, color: "var(--text2)" }}>Erworben / zuletzt am<input type="date" style={{ ...feld, marginTop: 4 }} value={f.erworben_am || ""}
            onChange={e => setF({ ...f, erworben_am: e.target.value, gueltig_bis: gueltigBisVorschlag(f.art, e.target.value) ?? f.gueltig_bis })} /></label>
          <label style={{ fontSize: 13, color: "var(--text2)" }}>Gültig bis<input type="date" style={{ ...feld, marginTop: 4 }} value={f.gueltig_bis || ""} onChange={e => setF({ ...f, gueltig_bis: e.target.value || null })} /></label>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{art?.monate ? `Vorschlag: ${art.monate} Monate gültig. Maßgeblich sind Bescheinigung und Vorgaben eurer Fachkraft für Arbeitssicherheit.` : "Ohne festen Ablauf; jährliche Unterweisung trotzdem nötig."}</div>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Notiz<input style={{ ...feld, marginTop: 4 }} value={f.notiz || ""} onChange={e => setF({ ...f, notiz: e.target.value })} /></label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {onLoeschen && <button style={{ ...knopf(), marginRight: "auto" }} onClick={() => window.confirm("Nachweis löschen?") && onLoeschen()}><Trash2 size={16} /> Löschen</button>}
          <button style={knopf()} onClick={onSchliessen}>Abbrechen</button>
          <button style={knopf(true)} disabled={!f.person.trim()} onClick={() => onSpeichern({ ...f, person: f.person.trim() })}>Speichern</button>
        </div>
      </div>
    </div>
  );
}

