// BIM 5D: IFC-Modell laden, Bauteilgruppen den LV-Positionen zuordnen
// (Vorschlag oder KI), Mengen ins LV oder ins Aufmaß übernehmen. Logik: lib/kalk/bim.js.
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { Upload, Sparkles } from "lucide-react";
import { mengenAggregieren, GLIEDERUNGEN } from "../lib/ifcMengen.js";
import { Knopf, Dialog, Meldung, menge as mengeText } from "./ui.jsx";
import { zuordnungVorschlagen, mengenJePosition, bimZuordnungKi, gruppenSchluessel, gruppenWert, groesseFuerEinheit, GROESSEN } from "../lib/kalk/bim.js";

const ModellAnsicht = lazy(() => import("../components/ModellAnsicht.jsx").then(m => ({ default: m.ModellAnsicht })));

export function BimDialog({ knoten, ziel = "lv", sd, kiAktiv, onUebernehmen, onSchliessen }) {
  const [modell, setModell] = useState(null);      // { datei, gruppen, elemente, netze, geschosse }
  const [zuordnung, setZuordnung] = useState([]);
  const [gliederung, setGliederung] = useState("material");
  const [gewaehlt, setGewaehlt] = useState(null);  // Gruppenindex, im Modell gelb
  const [laeuft, setLaeuft] = useState(null);
  const [fehler, setFehler] = useState(null);
  const datei = useRef(null);
  const pos = useMemo(() => knoten.filter(k => k.typ === "position" && groesseFuerEinheit(k.einheit)), [knoten]);
  const mengen = useMemo(() => (modell ? mengenJePosition(modell.gruppen, zuordnung) : new Map()), [modell, zuordnung]);

  const laden = async f => {
    setLaeuft(`Lese ${f.name} …`); setFehler(null);
    try {
      const { ifcModellAusDatei } = await import("../lib/ifcLaden.js");
      const { elemente, netze, geschosse } = await ifcModellAusDatei(f);
      const gruppen = mengenAggregieren(elemente, gliederung, { geschosse });
      if (!gruppen.length) throw new Error("Im Modell stehen keine Bauteile.");
      setModell({ datei: f.name, gruppen, elemente, netze, geschosse });
      setZuordnung(zuordnungVorschlagen(gruppen, knoten));
      setGewaehlt(null);
    } catch (e) { setFehler(`Das Modell konnte nicht gelesen werden: ${e.message}`); }
    finally { setLaeuft(null); if (datei.current) datei.current.value = ""; }
  };
  const ki = async () => {
    setLaeuft("Die KI ordnet zu …"); setFehler(null);
    try { setZuordnung(await bimZuordnungKi({ gruppen: modell.gruppen, knoten, rufeKi: sd.rufeKi })); }
    catch (e) { setFehler(`KI-Zuordnung fehlgeschlagen: ${e.message}`); }
    finally { setLaeuft(null); }
  };
  const setze = (i, felder) => setZuordnung(l => l.map((z, j) => {
    if (j !== i) return z;
    const n = { ...z, ...felder, sicher: 1 };
    if ("knotenId" in felder) n.groesse = groesseFuerEinheit(pos.find(k => k.id === felder.knotenId)?.einheit);
    return n;
  }));
  const anzahl = zuordnung.filter(z => z.knotenId && z.groesse).length;
  const gliedern = gl => {
    setGliederung(gl);
    if (!modell) return;
    const gruppen = mengenAggregieren(modell.elemente, gl, { geschosse: modell.geschosse });
    setModell(m => ({ ...m, gruppen }));
    setZuordnung(zuordnungVorschlagen(gruppen, knoten));
    setGewaehlt(null);
  };
  const markiert = useMemo(() => new Set(gewaehlt != null ? modell?.gruppen[gewaehlt]?.ids || [] : []), [gewaehlt, modell]);
  const zeilen = useRef(new Map());
  const imModellGewaehlt = useCallback(id => {
    const i = id == null ? -1 : (modell?.gruppen || []).findIndex(g => g.ids.includes(id));
    setGewaehlt(i < 0 ? null : i);
    if (i >= 0) zeilen.current.get(i)?.scrollIntoView({ block: "nearest" });
  }, [modell]);

  return (
    <Dialog titel="Mengen aus dem BIM-Modell" breite={1080} onSchliessen={() => !laeuft && onSchliessen()}
      fuss={<>
        {modell && kiAktiv && sd.rufeKi && <Knopf leise Icon={Sparkles} disabled={!!laeuft} onClick={ki} style={{ marginRight: "auto" }}>Von der KI zuordnen lassen</Knopf>}
        <Knopf leise disabled={!!laeuft} onClick={onSchliessen}>Abbrechen</Knopf>
        {modell ? <Knopf haupt disabled={!anzahl || !!laeuft} onClick={() => onUebernehmen({ gruppen: modell.gruppen, zuordnung, datei: modell.datei })}>
          {ziel === "lv" ? `${mengen.size} LV-Mengen setzen` : `${anzahl} Aufmaßzeilen anlegen`}</Knopf>
          : <Knopf haupt Icon={Upload} disabled={!!laeuft} onClick={() => datei.current?.click()}>IFC-Datei wählen</Knopf>}
      </>}>
      <input ref={datei} type="file" hidden accept=".ifc" onChange={e => e.target.files?.[0] && laden(e.target.files[0])} />
      {laeuft && <Meldung>{laeuft}</Meldung>}
      {fehler && <Meldung art="fehler">{fehler}</Meldung>}
      {!modell ? (
        <div style={{ fontSize: 14, color: "var(--text2)", lineHeight: 1.5 }}>
          Polaris liest die Mengen, die das CAD-Programm beim IFC-Export an die Bauteile hängt (Netto-Flächen, -Volumen, Längen, Stückzahlen), und fasst sie je Bauteilart und Material, Typ oder Geschoss zusammen.
          Fehlen im Export Mengen, rechnet Polaris sie aus der 3D-Geometrie nach und prüft die exportierten Mengen damit gegen.
          Du ordnest jede Gruppe einer Position zu; {ziel === "lv" ? "die Summe wird die LV-Menge. Die vorherige Menge bleibt an der Position vermerkt." : "je Gruppe entsteht eine Aufmaßzeile mit Quelle „Import“."}
        </div>
      ) : (
        <>
        {modell.netze?.size > 0 && (
          <Suspense fallback={<div style={{ height: 300 }} />}>
            <ModellAnsicht netze={modell.netze} markiert={markiert} onKlick={imModellGewaehlt} hoehe={300} />
          </Suspense>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "var(--text2)" }}>
          Gruppieren nach
          <select className="kb-eingabe" style={{ height: 30, width: "auto" }} value={gliederung} onChange={e => gliedern(e.target.value)} aria-label="Gruppieren nach">
            {GLIEDERUNGEN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <span style={{ color: "var(--muted)" }}>Zeile antippen zeigt die Bauteile im Modell, Bauteil antippen zeigt die Zeile.</span>
        </div>
        <div style={{ maxHeight: 360, overflow: "auto", border: "1px solid var(--border)", borderRadius: 8 }}>
          <table className="vg-spiegel">
            <thead><tr><th>Bauteil</th><th>{gliederung === "typ" ? "Typ" : gliederung === "geschoss" ? "Geschoss · Material" : "Material"}</th><th className="r">Stk</th><th className="r">Fläche</th><th className="r">Volumen</th><th className="r">Länge</th><th style={{ minWidth: 260 }}>Position</th><th>Größe</th><th className="r">Faktor</th><th className="r">Menge</th></tr></thead>
            <tbody>{modell.gruppen.map((g, i) => {
              const z = zuordnung[i] || {};
              return (
                <tr key={gruppenSchluessel(g)} ref={el => el ? zeilen.current.set(i, el) : zeilen.current.delete(i)}
                  onClick={e => { if (!e.target.closest("select, input")) setGewaehlt(gewaehlt === i ? null : i); }}
                  style={{ opacity: z.knotenId ? 1 : 0.7, cursor: "pointer", background: gewaehlt === i ? "var(--ybg)" : undefined }}>
                  <td>{g.bauteil}</td>
                  <td style={{ color: "var(--text2)" }}>{gliederung === "typ" ? (g.typname || g.material || "—") : [g.geschoss, g.material].filter(Boolean).join(" · ") || "—"}
                    {g.ausGeometrie ? <div style={{ fontSize: 12, color: "var(--muted)" }} title="Der CAD-Export hatte für diese Bauteile keine Mengen. Polaris hat sie aus der 3D-Geometrie berechnet.">{g.ausGeometrie} aus Geometrie berechnet</div> : null}
                    {g.abweichungen ? <div style={{ fontSize: 12, color: "var(--red)" }} title="Exportierte Menge und 3D-Geometrie weichen beim Volumen um mehr als 15 % voneinander ab. Im Modell prüfen.">{g.abweichungen} weichen von der Geometrie ab</div> : null}</td>
                  <td className="r kb-zahl">{g.anzahl}{g.ohneMengen ? <span title={`${g.ohneMengen} ohne Mengen im Modell`} style={{ color: "var(--red)" }}> !</span> : ""}</td>
                  <td className="r kb-zahl">{g.flaeche ? mengeText(Math.round(g.flaeche * 100) / 100) : ""}</td>
                  <td className="r kb-zahl">{g.volumen ? mengeText(Math.round(g.volumen * 1000) / 1000) : ""}</td>
                  <td className="r kb-zahl">{g.laenge ? mengeText(Math.round(g.laenge * 100) / 100) : ""}</td>
                  <td><select className="kb-eingabe" style={{ height: 30 }} value={z.knotenId || ""} onChange={e => setze(i, { knotenId: e.target.value || null })} aria-label={`Position für ${g.bauteil} ${g.material}`}>
                    <option value="">nicht übernehmen</option>
                    {pos.map(k => <option key={k.id} value={k.id}>{k.oz} {k.kurztext.slice(0, 50)} ({k.einheit})</option>)}
                  </select>{z.begruendung ? <div style={{ fontSize: 12, color: "var(--muted)" }}>{z.begruendung}</div> : null}</td>
                  <td style={{ color: "var(--text2)" }}>{GROESSEN.find(([k]) => k === z.groesse)?.[1] || "—"}</td>
                  <td className="r"><input className="vg-preis kb-zahl" style={{ width: 56 }} value={String(z.faktor ?? 1).replace(".", ",")} aria-label="Faktor"
                    onChange={e => { const f = Number(e.target.value.replace(",", ".")); if (f > 0) setze(i, { faktor: f }); }} /></td>
                  <td className="r kb-zahl">{z.knotenId && z.groesse ? mengeText(Math.round(gruppenWert(g, z.groesse) * (z.faktor || 1) * 1000) / 1000) : ""}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>
        </>
      )}
      {modell && <div style={{ fontSize: 12, color: "var(--muted)" }}>{modell.datei} · {modell.gruppen.length} Gruppen · Mehrere Gruppen auf einer Position werden addiert. Faktor z. B. 2 für beidseitige Schalung.</div>}
    </Dialog>
  );
}
