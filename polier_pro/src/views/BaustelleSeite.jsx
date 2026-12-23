// Seite „Baustelle“ der Handy-App: Fortschritt als Planbalken und alle
// weiteren Funktionen der Baustelle, je Rolle gefiltert, in drei Gruppen.
import { Pencil, ChevronRight } from "lucide-react";
import { KARTE, SeitenKopf, Zeile } from "../components/app/AppHuelle.jsx";

const GRUPPEN = [
  ["Ansehen", ["chat", "plaene", "dashboard", "gantt", "kolonnen", "stunden", "leistung", "wetter"]],
  ["Melden", ["checklisten", "regie", "abschnitte", "wareneingang", "sicherheit", "stempeln"]],
  ["Weiteres", ["besprechungen", "berichte", "angebot", "planung", "geraete", "ki_frage", "simulation", "abschluss"]],
];
// Erledigt links, offen in der Mitte, Mängel rechts
const RANG = a => a.status === "abgeschlossen" ? 0 : a.ist_mangel ? 2 : 1;
const NAMEN = { dashboard: "Übersicht", stempeln: "Stempeluhr", sicherheit: "Arbeitsschutz" };

export function BaustelleSeite({ projekt, aufgaben, tabs, icons, ohne = [], ich, onBaustelleWaehlen, onOeffnen, onBearbeiten, zahlen = {} }) {
  const erlaubt = new Map(tabs.map(t => [t.id, t]));
  const offen = aufgaben.filter(a => a.status !== "abgeschlossen");
  const fertig = aufgaben.length - offen.length;
  const pct = aufgaben.length ? Math.round(fertig / aufgaben.length * 100) : null;
  const maengel = offen.filter(a => a.ist_mangel).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SeitenKopf ueber="Baustelle" titel={projekt?.name || "Keine Baustelle"}
        unter={projekt ? [projekt.adresse, [projekt.plz, projekt.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ") : undefined}
        onTitel={onBaustelleWaehlen} rechts={ich} />
      {!projekt && (
        <div style={{ ...KARTE, padding: 16, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          Dir ist noch keine Baustelle zugeordnet. Sobald das Büro das erledigt, findest du hier Fortschritt, Zeitplan, Kolonnen und alles zum Melden.
        </div>
      )}
      {projekt && pct != null && (
        <div style={{ ...KARTE, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>Fortschritt</span>
            <span className="num" style={{ fontSize: 24, lineHeight: "32px", fontWeight: 600 }}>{pct} %</span>
          </div>
          <div role="img" aria-label={`${fertig} von ${aufgaben.length} Aufgaben erledigt`}
            style={{ display: "flex", gap: 2, height: 12 }}>
            {[...aufgaben].sort((x, y) => RANG(x) - RANG(y)).slice(0, 60).map((a, i) => (
              <span key={a.id || i} style={{ flex: 1, borderRadius: 2,
                background: a.status === "abgeschlossen" ? "var(--text)" : a.ist_mangel ? "var(--red)" : "var(--surface2)" }} />
            ))}
          </div>
          <div style={{ fontSize: 14, color: "var(--text2)" }}>
            {fertig} von {aufgaben.length} Aufgaben erledigt{maengel ? ` · ${maengel} ${maengel === 1 ? "Mangel" : "Mängel"} offen` : ""}
          </div>
        </div>
      )}
      {projekt && GRUPPEN.map(([titel, ids]) => {
        const zeilen = ids.filter(id => erlaubt.has(id) && !ohne.includes(id));
        if (!zeilen.length) return null;
        return (
          <section key={titel} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500, color: "var(--muted)" }}>{titel}</h2>
            <div style={{ ...KARTE, overflow: "hidden" }}>
              {zeilen.map((id, i) => <Zeile key={id} erste={i === 0} Icon={icons[id]} titel={NAMEN[id] || erlaubt.get(id).label}
                unter={zahlen[id] ? `${zahlen[id]} ${zahlen[id] === 1 ? "neue Nachricht" : "neue Nachrichten"}` : undefined}
                onClick={() => onOeffnen(id)} ende={zahlen[id] ? (
                  <span style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                    <span className="num" style={{ minWidth: 20, height: 20, padding: "0 6px", boxSizing: "border-box", borderRadius: 10,
                      background: "var(--red)", color: "#fff", fontSize: 12, fontWeight: 500, lineHeight: "20px", textAlign: "center" }}>{zahlen[id]}</span>
                    <ChevronRight size={20} strokeWidth={1.5} color="var(--muted)" />
                  </span>) : undefined} />)}
            </div>
          </section>
        );
      })}
      {projekt && onBearbeiten && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          <Zeile erste Icon={Pencil} titel="Baustellendaten bearbeiten" onClick={onBearbeiten} />
        </div>
      )}
    </div>
  );
}
