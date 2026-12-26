// Seite „Baustelle“ der Handy-App. Oben der Stand als Planstreifen (Achsblasen,
// ein Feld je Aufgabe, Bemaßung) und, wenn Mängel auf einem Plan verortet
// sind, der Plan mit den Markierungen. Darunter die häufigen Funktionen der
// Rolle als Kacheln und der Rest in zuklappbaren Gruppen. Was eine Rolle nicht
// braucht, erscheint hier gar nicht (AUSGEBLENDET).
import { useState } from "react";
import { Pencil, ChevronRight, ChevronDown, MessageCircleQuestion } from "lucide-react";
import { KARTE, SeitenKopf, Zeile } from "../components/app/AppHuelle.jsx";

const NAMEN = { angebot: "Nachträge und Angebote", dashboard: "Übersicht", stempeln: "Stempeluhr", sicherheit: "Arbeitsschutz", gantt: "Zeitplan", leistung: "Soll-Ist" };

// Kacheln je Rolle in Reihenfolge der Wichtigkeit; nur erlaubte und nicht
// schon unten in der Navigation stehende werden gezeigt, höchstens sechs.
const KACHELN = {
  facharbeiter:      ["chat", "plaene", "checklisten", "stempeln", "sicherheit"],
  vorarbeiter:       ["chat", "plaene", "kolonnen", "checklisten", "abschnitte", "regie"],
  polier:            ["chat", "plaene", "angebot", "gantt", "kolonnen", "checklisten"],
  bauleiter:         ["chat", "aufgaben", "tagebuch", "angebot", "plaene", "leistung"],
  geschaeftsfuehrer: ["chat", "aufgaben", "tagebuch", "angebot", "plaene", "dashboard"],
  administrator:     ["chat", "aufgaben", "tagebuch", "plaene", "dashboard", "gantt"],
};
const GRUPPEN = [
  ["Dokumentation", ["tagebuch", "aufgaben", "regie", "schreiben", "besprechungen", "berichte", "checklisten", "abschluss"]],
  ["Material und Geräte", ["wareneingang", "abschnitte", "geraete"]],
  ["Zahlen und Planung", ["dashboard", "gantt", "kolonnen", "stunden", "leistung", "planung", "angebot", "simulation"]],
  ["Sicherheit und Zeit", ["sicherheit", "stempeln", "wetter"]],
];
const AUSGEBLENDET = {
  facharbeiter: ["wetter"],
  vorarbeiter: ["dashboard", "leistung", "wetter", "simulation"],
  polier: ["simulation", "planung"],
  bauleiter: ["stempeln"], geschaeftsfuehrer: ["stempeln"], administrator: ["stempeln"],
};
const OBEN = ["ki_frage"]; // als Knopf neben dem Stand

const RANG = a => a.status === "abgeschlossen" ? 0 : a.ist_mangel ? 2 : 1;
const zu = () => { try { return JSON.parse(localStorage.getItem("polaris-baustelle-gruppen") || "{}"); } catch { return {}; } };

function Achsblase({ text, akzent }) {
  return (
    <span className="num" aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0, borderRadius: 12, boxSizing: "border-box",
      border: `1.5px solid ${akzent ? "var(--akzent)" : "var(--text)"}`, color: akzent ? "var(--akzent)" : "var(--text)",
      display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, lineHeight: 1 }}>{text}</span>
  );
}

function Stand({ aufgaben }) {
  const offen = aufgaben.filter(a => a.status !== "abgeschlossen");
  const fertig = aufgaben.length - offen.length;
  const pct = Math.round(fertig / aufgaben.length * 100);
  const maengel = offen.filter(a => a.ist_mangel).length;
  const felder = [...aufgaben].sort((x, y) => RANG(x) - RANG(y)).slice(0, 48);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 14, color: "var(--text2)" }}>Stand der Aufgaben</span>
        <span className="num" style={{ fontSize: 28, lineHeight: "32px", fontWeight: 500 }}>{pct} %</span>
      </div>
      {/* Planstreifen: Achse 1 bis n, ein Feld je Aufgabe (erledigt, offen, Mangel) */}
      <div role="img" aria-label={`${fertig} von ${aufgaben.length} Aufgaben erledigt${maengel ? `, ${maengel} Mängel offen` : ""}`}
        style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Achsblase text="1" />
        <div style={{ flex: 1, minWidth: 0, display: "flex", gap: 2, height: 16, padding: 2, boxSizing: "border-box",
          border: "1px solid var(--border2)", borderRadius: 2 }}>
          {felder.map((a, i) => (
            <span key={a.id || i} style={{ flex: 1, minWidth: 2,
              background: a.status === "abgeschlossen" ? "var(--text)" : a.ist_mangel ? "var(--red)" : "transparent",
              outline: a.status !== "abgeschlossen" && !a.ist_mangel ? "1px solid var(--border2)" : "none", outlineOffset: -1 }} />
          ))}
        </div>
        <Achsblase text={aufgaben.length > 99 ? "99+" : aufgaben.length} akzent={maengel > 0} />
      </div>
      {/* Bemaßung */}
      <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 12px" }}>
        <span style={{ width: 1, height: 8, background: "var(--muted)" }} />
        <span style={{ flex: 1, height: 1, background: "var(--muted)" }} />
        <span className="num" style={{ fontSize: 12, color: "var(--text2)", whiteSpace: "nowrap" }}>
          {fertig} von {aufgaben.length} erledigt{maengel ? ` · ${maengel} ${maengel === 1 ? "Mangel" : "Mängel"}` : ""}
        </span>
        <span style={{ flex: 1, height: 1, background: "var(--muted)" }} />
        <span style={{ width: 1, height: 8, background: "var(--muted)" }} />
      </div>
    </div>
  );
}

// Mängel, die auf einem Plan verortet sind: der Plan mit roten Markierungen
function PlanMitMaengeln({ aufgaben, onOeffnen }) {
  const [kaputt, setKaputt] = useState(false);
  const verortet = aufgaben.filter(a => a.plan_bild_url && a.plan_x != null && a.plan_y != null && a.status !== "abgeschlossen");
  if (!verortet.length || kaputt) return null;
  // Der Plan mit den meisten offenen Markierungen
  const zaehl = {};
  verortet.forEach(a => { zaehl[a.plan_bild_url] = (zaehl[a.plan_bild_url] || 0) + 1; });
  const url = Object.entries(zaehl).sort((x, y) => y[1] - x[1])[0][0];
  const pins = verortet.filter(a => a.plan_bild_url === url);
  return (
    <button className="tipp" onClick={() => onOeffnen("aufgaben")} aria-label={`${pins.length} offene Markierungen im Plan, Aufgaben öffnen`}
      style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", display: "block", position: "relative", borderRadius: 8, overflow: "hidden",
        border: "1px solid var(--border)", background: "var(--surface2)" }}>
      <img src={url} alt="" onError={() => setKaputt(true)} style={{ display: "block", width: "100%", maxHeight: 240, objectFit: "contain" }} />
      {pins.map(a => (
        <span key={a.id} style={{ position: "absolute", left: `${a.plan_x}%`, top: `${a.plan_y}%`, width: 16, height: 16, margin: "-8px 0 0 -8px",
          borderRadius: 8, boxSizing: "border-box", border: "2px solid var(--surface)", background: a.ist_mangel ? "var(--red)" : "var(--text)" }} />
      ))}
      <span className="num" style={{ position: "absolute", left: 8, bottom: 8, padding: "4px 8px", borderRadius: 4, background: "var(--surface)",
        border: "1px solid var(--border)", fontSize: 12, color: "var(--text2)" }}>
        {pins.length} offen im Plan
      </span>
    </button>
  );
}

function Kachel({ Icon, titel, zahl, zahlText, onClick }) {
  return (
    <button className="tipp" onClick={onClick}
      style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", ...KARTE, minHeight: 88, padding: 16,
        display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12, color: "var(--text)" }}>
      <span style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        {Icon && <Icon size={20} strokeWidth={1.5} color="var(--text2)" />}
        {zahl > 0 && <span className="num" aria-label={zahlText} style={{ minWidth: 20, height: 20, padding: "0 8px", boxSizing: "border-box", borderRadius: 10,
          background: "var(--akzent)", color: "var(--auf-akzent)", fontSize: 12, fontWeight: 500, lineHeight: "20px", textAlign: "center" }}>{zahl}</span>}
      </span>
      <span style={{ fontSize: 16, lineHeight: "20px", fontWeight: 500 }}>{titel}</span>
    </button>
  );
}

export function BaustelleSeite({ projekt, laedt = false, aufgaben, tabs, icons, ohne = [], rolle, ich, onBaustelleWaehlen, onOeffnen, onBearbeiten, zahlen = {} }) {
  const [gruppenZu, setGruppenZu] = useState(zu);
  const erlaubt = new Map(tabs.map(t => [t.id, t]));
  const weg = new Set([...(AUSGEBLENDET[rolle] || []), ...ohne, ...OBEN]);
  const sichtbar = id => erlaubt.has(id) && !weg.has(id);
  const kacheln = (KACHELN[rolle] || KACHELN.polier).filter(sichtbar).slice(0, 6);
  const vergeben = new Set(kacheln);
  const gruppen = GRUPPEN.map(([t, ids]) => [t, ids.filter(id => sichtbar(id) && !vergeben.has(id) && (vergeben.add(id), true))]).filter(([, ids]) => ids.length);
  // Erlaubtes, das in keiner Liste steht, geht nicht verloren
  const rest = tabs.map(t => t.id).filter(id => sichtbar(id) && !vergeben.has(id) && !["profil", "abwesenheiten", "checklisten_vorlagen", "nutzer", "firmen", "admin_params", "kosten", "rechnungen", "finanzen", "lohn", "fristen", "arbeitsschutz"].includes(id));
  if (rest.length) gruppen.push(["Weitere", rest]);
  const name = id => NAMEN[id] || erlaubt.get(id)?.label || id;
  const umschalten = t => setGruppenZu(g => { const n = { ...g, [t]: !(g[t] ?? true) }; try { localStorage.setItem("polaris-baustelle-gruppen", JSON.stringify(n)); } catch { /* privat */ } return n; });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <SeitenKopf ueber="Baustelle" titel={projekt?.name || (laedt ? "Baustelle wird geladen" : "Keine Baustelle")}
        unter={projekt ? [projekt.adresse, [projekt.plz, projekt.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ") : undefined}
        onTitel={onBaustelleWaehlen} rechts={ich} />
      {!projekt && !laedt && (
        <div style={{ ...KARTE, padding: 16, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          Dir ist noch keine Baustelle zugeordnet. Sobald das Büro das erledigt, findest du hier Stand, Pläne, Chat und alles zur Baustelle.
        </div>
      )}
      {projekt && (aufgaben.length > 0 || erlaubt.has("ki_frage")) && (
        <section aria-label="Stand" style={{ ...KARTE, padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
          {aufgaben.length > 0 ? <Stand aufgaben={aufgaben} /> : <span style={{ fontSize: 14, color: "var(--text2)" }}>Noch keine Aufgaben auf dieser Baustelle</span>}
          <PlanMitMaengeln aufgaben={aufgaben} onOeffnen={onOeffnen} />
          {erlaubt.has("ki_frage") && (
            <button className="tipp" onClick={() => onOeffnen("ki_frage")}
              style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", display: "flex", alignItems: "center", gap: 8, minHeight: 44,
                padding: "0 12px", margin: "0 -4px -4px", borderRadius: 8, background: "var(--surface2)", fontSize: 14, color: "var(--text2)" }}>
              <MessageCircleQuestion size={18} strokeWidth={1.5} />
              <span style={{ flex: 1 }}>Frag Polaris zu dieser Baustelle</span>
              <ChevronRight size={18} strokeWidth={1.5} color="var(--muted)" />
            </button>
          )}
        </section>
      )}
      {projekt && kacheln.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
          {kacheln.map(id => (
            <Kachel key={id} Icon={icons[id]} titel={name(id)} zahl={zahlen[id]}
              zahlText={zahlen[id] ? `${zahlen[id]} neu` : undefined} onClick={() => onOeffnen(id)} />
          ))}
        </div>
      )}
      {projekt && gruppen.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {gruppen.map(([titel, ids]) => {
            const geschlossen = gruppenZu[titel] ?? true;
            return (
              <section key={titel} style={{ ...KARTE, overflow: "hidden" }}>
                <button className="tipp" onClick={() => umschalten(titel)} aria-expanded={!geschlossen}
                  style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", width: "100%", display: "flex", alignItems: "center", gap: 12,
                    minHeight: 56, padding: "8px 16px", color: "var(--text)" }}>
                  <span style={{ flexShrink: 0, fontSize: 16, lineHeight: "20px", fontWeight: 500, whiteSpace: "nowrap" }}>{titel}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, textAlign: "right", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {geschlossen ? ids.map(name).join(", ") : ""}</span>
                  <ChevronDown size={20} strokeWidth={1.5} color="var(--muted)" style={{ flexShrink: 0, transform: geschlossen ? "none" : "rotate(180deg)", transition: "transform var(--dauer) var(--ease)" }} />
                </button>
                {!geschlossen && ids.map(id => (
                  <Zeile key={id} Icon={icons[id]} titel={name(id)} onClick={() => onOeffnen(id)} />
                ))}
              </section>
            );
          })}
        </div>
      )}
      {projekt && onBearbeiten && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          <Zeile erste Icon={Pencil} titel="Baustellendaten bearbeiten" onClick={onBearbeiten} />
        </div>
      )}
    </div>
  );
}
