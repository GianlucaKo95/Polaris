// „Heute“ der Handy-App: je Rolle das, was heute auf der Baustelle zählt.
// Baustellen-Rollen sehen Stempeln mit Tagesleiste, heutige Aufgaben und
// (Polier) das Bautagebuch; Bauleitung und Geschäftsführung ihre Baustellen.
import { useEffect, useState, useCallback } from "react";
import { Users, NotebookPen, MapPin } from "lucide-react";
import { KARTE, SeitenKopf, Zeile, Knopf, Blatt } from "../components/app/AppHuelle.jsx";
import { Tagesleiste } from "../components/app/Tagesleiste.jsx";
import { taetigkeitAnzeige } from "../config/konstanten.js";
import { heutigeBuchungenLaden, pauseStarten, pauseBeenden, ausstempeln, nettoMinuten, dauerText, uhrzeit } from "../lib/stempeln.js";

// Datum nach Ortszeit, z. B. „2026-12-22“ (toISOString wäre UTC und kippt nach Mitternacht)
const heuteLokal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const datumHeute = () => new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
const ortZeile = p => [p?.ort || p?.adresse, p?.projektnummer].filter(Boolean).join(" · ");

function bloeckeAus(buchungen, jetzt) {
  const b = [];
  for (const x of buchungen) {
    const ende = x.ausgestempelt_at || jetzt;
    if (x.pause_start_at) {
      b.push({ von: x.eingestempelt_at, bis: x.pause_start_at });
      if (x.pause_ende_at) b.push({ von: x.pause_ende_at, bis: ende });
    } else b.push({ von: x.eingestempelt_at, bis: ende });
  }
  return b;
}

function Stempelkarte({ profil, session, projekt, onStempeluhr }) {
  const [buchungen, setBuchungen] = useState([]);
  const [jetzt, setJetzt] = useState(new Date());
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState("");
  const [frage, setFrage] = useState(false);
  // null = lädt noch, "fehler" = Stand unbekannt (offline), sonst geladen
  const [stand, setStand] = useState(null);
  const token = session?.access_token;

  const laden = useCallback(async () => {
    try { const b = await heutigeBuchungenLaden(profil?.id, token); if (b === null) return; setBuchungen(b); setStand("ok"); }
    catch { setStand(s => s === "ok" ? "ok" : "fehler"); }
  }, [profil?.id, token]);
  useEffect(() => { laden(); }, [laden]);
  useEffect(() => { const t = setInterval(() => setJetzt(new Date()), 30000); return () => clearInterval(t); }, []);

  const aktiv = buchungen.find(b => b.status === "aktiv" || b.status === "pause");
  const summe = buchungen.reduce((s, b) => s + nettoMinuten(b, jetzt), 0);
  const letzte = buchungen[buchungen.length - 1];

  async function schritt(fn) {
    if (laeuft || !aktiv) return;
    setLaeuft(true); setFehler("");
    try { await fn(aktiv, token); await laden(); }
    catch { setFehler("Das hat nicht geklappt. Bitte Verbindung prüfen und noch einmal tippen."); }
    finally { setLaeuft(false); setFrage(false); }
  }

  const punkt = aktiv?.status === "aktiv" ? "var(--green)" : aktiv?.status === "pause" ? "var(--akzent)" : "var(--muted)";
  const status = aktiv?.status === "aktiv" ? `Eingestempelt seit ${uhrzeit(aktiv.eingestempelt_at)}`
    : aktiv?.status === "pause" ? `Pause seit ${uhrzeit(aktiv.pause_start_at)}`
    : stand === null ? "Stand wird geladen"
    : stand === "fehler" ? "Stand nicht abrufbar, keine Verbindung"
    : letzte ? `Ausgestempelt um ${uhrzeit(letzte.ausgestempelt_at || letzte.eingestempelt_at)}`
    : "Noch nicht eingestempelt";
  const taetigkeit = aktiv?.taetigkeit && taetigkeitAnzeige(aktiv.taetigkeit)?.label;

  return (
    <div style={{ ...KARTE, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: punkt, flexShrink: 0 }} />{status}
        </span>
        {taetigkeit && <span style={{ color: "var(--text)" }}>{taetigkeit}</span>}
      </div>
      <div className="num" style={{ fontSize: 32, lineHeight: "40px", fontWeight: 500 }}>
        {dauerText(summe)} <span style={{ fontSize: 16, fontWeight: 400, color: "var(--text2)" }}>Std. heute</span>
      </div>
      <Tagesleiste bloecke={bloeckeAus(buchungen, jetzt)} jetzt={jetzt} />
      {fehler && <div role="alert" style={{ fontSize: 14, color: "var(--red)" }}>{fehler}</div>}
      {!aktiv && <Knopf haupt onClick={onStempeluhr}>Einstempeln</Knopf>}
      {aktiv && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
          {aktiv.status === "pause"
            ? <Knopf haupt disabled={laeuft} onClick={() => schritt(pauseBeenden)}>Pause beenden</Knopf>
            : <Knopf disabled={laeuft || !!aktiv.pause_start_at} onClick={() => schritt(pauseStarten)}
              >{aktiv.pause_start_at ? "Pause erfasst" : "Pause"}</Knopf>}
          <Knopf disabled={laeuft} onClick={() => setFrage(true)}>Ausstempeln</Knopf>
        </div>
      )}
      {frage && aktiv && (
        <Blatt titel={`Ausstempeln um ${uhrzeit(new Date().toISOString())}`} onSchliessen={() => setFrage(false)}>
          <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ fontSize: 16, lineHeight: "24px", color: "var(--text2)" }}>
              Heute {dauerText(summe)} Std.{projekt?.name ? ` auf ${projekt.name}` : ""}. Der Standort wird beim Ausstempeln mitgespeichert.
            </div>
            <Knopf haupt disabled={laeuft} onClick={() => schritt(ausstempeln)}>{laeuft ? "Wird gespeichert" : "Ausstempeln"}</Knopf>
            <Knopf onClick={() => setFrage(false)}>Weiterarbeiten</Knopf>
          </div>
        </Blatt>
      )}
    </div>
  );
}

function AufgabenKarte({ aufgaben, profil, rolle, onAlle }) {
  const offen = aufgaben.filter(a => a.status !== "abgeschlossen");
  const meine = rolle === "facharbeiter"
    ? offen.filter(a => a.zustaendig === profil?.id || (a.kolonne_id && a.kolonne_id === profil?.kolonne_id))
    : rolle === "vorarbeiter" && profil?.kolonne_id ? offen.filter(a => !a.kolonne_id || a.kolonne_id === profil.kolonne_id) : offen;
  const liste = [...meine].sort((a, b) => (a.faellig_am || "9999").localeCompare(b.faellig_am || "9999")).slice(0, 4);
  const heute = heuteLokal();
  return (
    <div style={{ ...KARTE, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 16px 8px" }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>Heute dran</span>
        {meine.length > 0 && <button onClick={onAlle} style={{ border: "none", background: "none", padding: "0 4px 0 12px", minHeight: 44, minWidth: 44,
          margin: "-12px 0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: "var(--text2)" }}>Alle {meine.length}</button>}
      </div>
      {liste.length === 0 && <div style={{ padding: "4px 16px 16px", fontSize: 14, color: "var(--text2)" }}>Keine offenen Aufgaben</div>}
      {liste.map(a => {
        const faellig = a.faellig_am?.slice(0, 10);
        const unter = a.ist_mangel ? "Mangel" : faellig && faellig < heute ? "Überfällig" : faellig === heute ? "Fällig heute" : undefined;
        return <Zeile key={a.id} titel={a.titel || "Aufgabe"} unter={unter} onClick={onAlle} />;
      })}
    </div>
  );
}

export function HeuteView({ rolle, profil, session, projekt, projekte, aufgaben, berichte, ich, oben, laedt = false,
  onBaustelleWaehlen, onOeffnen, onBaustelleOeffnen }) {
  // Bauleitung und Geschäftsführung: ihre Baustellen auf einen Blick
  if (rolle === "bauleiter" || rolle === "geschaeftsfuehrer") {
    const aktive = projekte.filter(p => !p.archiviert);
    const daten = aktive.map(p => {
      const eltern = (p.felder || []).filter(f => !f.parentId);
      const fertig = eltern.filter(f => f.status === "done").length;
      const verzug = eltern.filter(f => f.status !== "done" && f.geplant && new Date(f.geplant) < new Date()).length;
      return { p, pct: eltern.length ? Math.round(fertig / eltern.length * 100) : null, verzug };
    });
    const imVerzug = daten.filter(d => d.verzug > 0).length;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <SeitenKopf ueber={datumHeute()} titel="Heute"
          unter={aktive.length ? `${aktive.length} ${aktive.length === 1 ? "Baustelle" : "Baustellen"}${imVerzug ? ` · ${imVerzug} im Verzug` : ""}` : laedt ? "Baustellen werden geladen" : "Keine laufenden Baustellen"} rechts={ich} />
        <div style={{ ...KARTE, overflow: "hidden" }}>
          {daten.length === 0 && <div style={{ padding: 16, fontSize: 14, color: "var(--text2)" }}>Noch keine Baustellen</div>}
          {daten.map(({ p, pct, verzug }, i) => (
            <button key={p.id} className="tipp" onClick={() => onBaustelleOeffnen(p.id)}
              style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", width: "100%", display: "flex", flexDirection: "column",
                gap: 8, padding: 16, borderTop: i ? "1px solid var(--border)" : "none" }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                <span style={{ fontSize: 16, fontWeight: 500, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                {pct != null && <span className="num" style={{ fontSize: 14, color: "var(--text2)", flexShrink: 0 }}>{pct} %</span>}
              </span>
              {pct != null && <span style={{ height: 6, borderRadius: 3, background: "var(--surface2)", overflow: "hidden" }}>
                <span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--text)", borderRadius: 3 }} />
              </span>}
              <span style={{ fontSize: 14, color: verzug ? "var(--red)" : "var(--text2)" }}>
                {verzug ? `${verzug} ${verzug === 1 ? "Aufgabe" : "Aufgaben"} im Verzug` : ortZeile(p) || "Im Plan"}
              </span>
            </button>
          ))}
        </div>
        {oben}
      </div>
    );
  }

  const mehrere = projekte.filter(p => !p.archiviert).length > 1;
  const heute = heuteLokal();
  const berichtHeute = (berichte || []).find(b => String(b.datum || "").slice(0, 10) === heute);
  const kannStempeln = ["polier", "vorarbeiter", "facharbeiter"].includes(rolle);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SeitenKopf ueber={datumHeute()} titel={projekt?.name || "Heute"}
        unter={projekt ? ortZeile(projekt) : "Noch keiner Baustelle zugeordnet"}
        onTitel={mehrere ? onBaustelleWaehlen : undefined} rechts={ich} />
      {kannStempeln && projekt && <Stempelkarte profil={profil} session={session} projekt={projekt} onStempeluhr={() => onOeffnen("stempeln")} />}
      {rolle === "vorarbeiter" && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          <Zeile erste Icon={Users} titel="Für die Kolonne stempeln" unter="Alle auf einmal buchen" onClick={() => onOeffnen("stempeln")} />
        </div>
      )}
      {projekt && <AufgabenKarte aufgaben={aufgaben} profil={profil} rolle={rolle} onAlle={() => onOeffnen("aufgaben")} />}
      {projekt && rolle === "polier" && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          <Zeile erste Icon={NotebookPen} titel="Bautagebuch"
            unter={berichtHeute ? "Eintrag für heute ist da" : "Für heute noch kein Eintrag"} onClick={() => onOeffnen("tagebuch")} />
        </div>
      )}
      {!projekt && !laedt && (
        <div style={{ ...KARTE, padding: 16, display: "flex", gap: 12, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          <MapPin size={20} strokeWidth={1.5} style={{ flexShrink: 0 }} />
          Sobald das Büro dich einer Baustelle zuordnet, erscheint sie hier.
        </div>
      )}
      {/* Hinweise (Erste Schritte, Erinnerungen) erst nach dem eigentlichen Tag */}
      {oben}
    </div>
  );
}
