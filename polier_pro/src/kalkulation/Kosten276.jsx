// Kosten nach DIN 276 (2.34): Zuordnung, Budget und Bericht je Kostengruppe.
// Logik in lib/kalk/din276.js.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer, Download, Sparkles, Check } from "lucide-react";
import { Knopf, Meldung, Leer, euro, zahlLesen } from "./ui.jsx";
import { useStammdaten } from "./stammdaten.js";
import { KOSTENGRUPPEN, kgJeKnoten, kgText, auswertung, tabelle, kennwerte, csv, berichtHtml, zuordnungKi } from "../lib/kalk/din276.js";
import { baumIndex, ozNorm } from "../lib/kalk/lvBaum.js";

const betragLesen = t => (/^\d{1,3}(\.\d{3})+$/.test(String(t).trim()) ? Number(String(t).trim().replace(/\./g, "")) : zahlLesen(t));
const zelle = { padding: "6px 8px", borderBottom: "1px solid var(--border)", fontSize: 13, whiteSpace: "nowrap" };
const r = { ...zelle, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const leerWert = v => (v == null || v === 0 ? <span style={{ color: "var(--muted)" }}>–</span> : euro(v));

function KgAuswahl({ wert, vorschlag, disabled, onChange, label, leerText = "ohne Kostengruppe" }) {
  return (
    <select className="kb-eingabe" aria-label={label} disabled={disabled} value={wert || ""} onChange={e => onChange(e.target.value || null)}
      style={{ height: 30, fontSize: 13, width: 260, color: wert ? "var(--text)" : "var(--muted)" }}>
      <option value="">{vorschlag ? `Vorschlag: ${kgText(vorschlag)}` : leerText}</option>
      {KOSTENGRUPPEN.filter(k => k.kg[0] >= "2" && k.kg[0] <= "7").map(k => <option key={k.kg} value={k.kg}>{" ".repeat(k.kg.endsWith("00") ? 0 : k.kg.endsWith("0") ? 1 : 2)}{k.kg} {k.label}</option>)}
    </select>
  );
}

export function Kosten276Bereich({ speicher, projekt, staende, darf, kiAktiv, onFehler, onProjektAendern }) {
  const sd = useStammdaten();
  const [d, setD] = useState(null);
  const [ebene, setEbene] = useState(2);
  const [ansicht, setAnsicht] = useState("kosten");
  const [ki, setKi] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const din = projekt.din276 || {};
  const auftrag = useMemo(() => staende.filter(s => s.art === "auftrag").sort((a, b) => b.nummer - a.nummer)[0] || null, [staende]);
  const arbeit = useMemo(() => staende.filter(s => s.art === "arbeitskalkulation").sort((a, b) => b.nummer - a.nummer)[0] || null, [staende]);
  // Ohne Auftrag: der aktuelle Stand (z. B. Angebot), damit das Budget schon in der Angebotsphase stimmt
  const basis = auftrag || staende.find(s => s.id === projekt.aktueller_stand) || staende.at(-1) || null;

  const laden = useCallback(async () => {
    if (!basis) { setD({ leer: true }); return; }
    try {
      const [nachtraege, aufmass] = await Promise.all([speicher.nachtraegeLaden ? speicher.nachtraegeLaden(projekt.id) : [], speicher.aufmassLaden ? speicher.aufmassLaden(projekt.id) : []]);
      const ids = [basis.id, arbeit?.id, ...nachtraege.map(n => n.stand_id)].filter(Boolean);
      const lv = new Map(await Promise.all([...new Set(ids)].map(async id => [id, { knoten: await speicher.knotenLaden(id), ansaetze: speicher.ansaetzeLaden ? await speicher.ansaetzeLaden(id).catch(() => []) : [] }])));
      setD({ nachtraege, aufmass, lv });
    } catch (e) { onFehler(e.nutzerText || e.message); setD({ leer: true }); }
  }, [speicher, projekt.id, basis?.id, arbeit?.id, onFehler]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { laden(); }, [laden]);

  const a = useMemo(() => {
    if (!d || d.leer) return null;
    const teil = s => (s ? { stand: s, ...(d.lv.get(s.id) || { knoten: [], ansaetze: [] }) } : null);
    return auswertung({
      auftrag: teil(basis), arbeit: arbeit && auftrag ? teil(arbeit) : null, aufmass: auftrag ? d.aufmass : [], din,
      nachtraege: d.nachtraege.map(n => ({ n, knoten: d.lv.get(n.stand_id)?.knoten || [] })),
    });
  }, [d, basis, arbeit, auftrag, din]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useMemo(() => (a ? tabelle(a, { budget: din.budget, ebene }) : null), [a, din.budget, ebene]);
  const kw = useMemo(() => (t ? kennwerte(tabelle(a, { budget: din.budget, ebene: 2 }), din.bezug) : []), [t, a, din.budget, din.bezug]);

  const setzeDin = felder => onProjektAendern({ din276: { ...din, ...felder } });
  const setzeZuordnung = (oz, kg) => {
    const z = { ...(din.zuordnung || {}) };
    if (kg) z[ozNorm(oz)] = kg; else delete z[ozNorm(oz)];
    setzeDin({ zuordnung: z });
  };

  if (!d || !t) return <div style={{ padding: 24, color: "var(--text2)" }}>{d?.leer ? <Leer titel="Noch kein LV" text="Kosten nach DIN 276 entstehen aus dem LV des Projekts." /> : "Lädt …"}</div>;

  const knoten = d.lv.get(basis.id)?.knoten || [];
  const kgs = kgJeKnoten(knoten, din.zuordnung);
  const vorschlaege = knoten.filter(k => kgs.get(k.id)?.quelle === "vorschlag");

  const uebernehmen = () => {
    const z = { ...(din.zuordnung || {}) };
    for (const k of vorschlaege) if (k.oz) z[ozNorm(k.oz)] = kgs.get(k.id).kg;
    setzeDin({ zuordnung: z });
    setMeldung(`${vorschlaege.length} Vorschläge übernommen`);
  };
  const kiZuordnen = async () => {
    setKi(true);
    try {
      const neu = await zuordnungKi({ knoten, zuordnung: Object.fromEntries(Object.entries(din.zuordnung || {}).map(([k, v]) => [ozNorm(k), v])), rufeKi: sd.rufeKi });
      const n = Object.keys(neu).length;
      if (n) setzeDin({ zuordnung: { ...(din.zuordnung || {}), ...neu } });
      setMeldung(n ? `Die KI hat ${n} Einträge zugeordnet; bitte kurz prüfen` : "Die KI hat keine sicheren Zuordnungen gefunden");
    } catch (e) { onFehler(e.nutzerText || e.message); } finally { setKi(false); }
  };
  const pdf = async () => {
    try { const { druckePDF } = await import("../lib/pdf.jsx"); await druckePDF(berichtHtml(t, { projekt, firma: sd.eigeneFirma || {}, kw }), `DIN276_${(projekt.name || "Projekt").replace(/[^\wäöüÄÖÜß-]+/g, "_").slice(0, 40)}.pdf`); }
    catch (e) { onFehler(e.message); }
  };
  const csvLaden = () => {
    const url = URL.createObjectURL(new Blob([csv(t)], { type: "text/csv;charset=utf-8" }));
    const l = document.createElement("a"); l.href = url; l.download = `DIN276_${(projekt.name || "Projekt").replace(/[^\wäöüÄÖÜß-]+/g, "_").slice(0, 40)}.csv`; l.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const mitKosten = t.summe.kosten > 0;
  return (
    <div style={{ padding: 24, display: "grid", gap: 16, alignContent: "start", overflowY: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div role="tablist" aria-label="Ansicht" style={{ display: "flex", gap: 4 }}>
          {[["kosten", "Kosten je Kostengruppe"], ["zuordnung", "Zuordnung"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={ansicht === k} onClick={() => setAnsicht(k)} className="kb-knopf leise klein"
              style={{ background: ansicht === k ? "var(--surface2)" : "transparent", boxShadow: ansicht === k ? "inset 0 0 0 1px var(--border)" : "none" }}>{l}</button>
          ))}
        </div>
        <span style={{ fontSize: 13, color: "var(--text2)", marginLeft: 8 }}>
          LV: {auftrag ? "Auftrag" : basis.art === "angebot" ? "Angebot" : basis.bezeichnung || basis.art} {basis.nummer}
          {a.vorgeschlagen ? ` · ${a.vorgeschlagen} Positionen nur per Vorschlag` : ""}{a.ohne ? ` · ${a.ohne} ohne Kostengruppe` : ""}
        </span>
        <span style={{ flex: 1 }} />
        {ansicht === "kosten" && <>
          <div role="group" aria-label="Ebene" style={{ display: "flex", gap: 2 }}>
            {[1, 2, 3].map(e => <button key={e} onClick={() => setEbene(e)} aria-pressed={ebene === e} className="kb-knopf leise klein"
              style={{ background: ebene === e ? "var(--surface2)" : "transparent", boxShadow: ebene === e ? "inset 0 0 0 1px var(--border)" : "none" }}>{e}. Ebene</button>)}
          </div>
          <Knopf klein leise Icon={Download} onClick={csvLaden}>CSV</Knopf>
          <Knopf klein leise Icon={Printer} onClick={pdf}>Bericht für den Bauherrn</Knopf>
        </>}
      </div>
      {meldung && <Meldung art="ok" onSchliessen={() => setMeldung(null)}>{meldung}</Meldung>}

      {ansicht === "kosten" ? (
        <>
          {a.vorgeschlagen + a.ohne > 0 && darf && <Meldung>Kostengruppen in der Ansicht „Zuordnung“ festlegen; bis dahin rechnet Polaris mit Vorschlägen aus dem Positionstext.</Meldung>}
          <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead><tr style={{ color: "var(--text2)" }}>
                <th style={{ ...zelle, textAlign: "left", fontWeight: 500 }}>Kostengruppe</th>
                <th style={{ ...r, fontWeight: 500 }}>Budget</th><th style={{ ...r, fontWeight: 500 }}>Auftrag</th>
                <th style={{ ...r, fontWeight: 500 }}>Nachträge beauftragt</th><th style={{ ...r, fontWeight: 500 }}>Nachträge offen</th>
                <th style={{ ...r, fontWeight: 500 }}>Prognose</th><th style={{ ...r, fontWeight: 500 }}>Abweichung</th>
                <th style={{ ...r, fontWeight: 500 }}>Abgerechnet</th>
                {mitKosten && <><th style={{ ...r, fontWeight: 500 }}>Kalk. Kosten</th><th style={{ ...r, fontWeight: 500 }}>Deckung</th></>}
              </tr></thead>
              <tbody>
                {[...t.zeilen, ...(t.ohne ? [t.ohne] : [])].map(z => (
                  <tr key={z.kg || "ohne"} style={{ background: z.ebene === 1 && ebene > 1 ? "var(--surface2)" : undefined, fontWeight: z.ebene === 1 && ebene > 1 ? 500 : 400 }}>
                    <td style={{ ...zelle, paddingLeft: 8 + (z.ebene - 1) * 16, color: z.kg ? "var(--text)" : "var(--muted)" }}>
                      {z.kg && <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--muted)", marginRight: 8 }}>{z.kg}</span>}{z.label}</td>
                    <td style={r}>{darf && z.kg
                      ? <input className="kb-eingabe" aria-label={`Budget ${z.kg}`} inputMode="decimal" key={`${z.kg}-${din.budget?.[z.kg] ?? ""}`}
                          defaultValue={din.budget?.[z.kg] ?? ""} placeholder={z.budget != null ? euro(z.budget) : "–"}
                          onBlur={e => { const v = e.target.value.trim() === "" ? null : betragLesen(e.target.value); const b = { ...(din.budget || {}) }; if (v) b[z.kg] = v; else delete b[z.kg]; if ((din.budget?.[z.kg] ?? null) !== (v || null)) setzeDin({ budget: b }); }}
                          style={{ height: 28, width: 120, textAlign: "right", fontSize: 13 }} />
                      : leerWert(z.budget)}</td>
                    <td style={r}>{leerWert(z.auftrag)}</td><td style={r}>{leerWert(z.ntBeauftragt)}</td><td style={r}>{leerWert(z.ntOffen)}</td>
                    <td style={{ ...r, fontWeight: 500 }}>{leerWert(z.prognose)}</td>
                    <td style={{ ...r, color: z.abweichung > 0 ? "var(--red)" : z.abweichung < 0 ? "var(--green, #15803d)" : undefined }}>{z.abweichung == null ? "" : `${z.abweichung > 0 ? "+" : ""}${euro(z.abweichung)}`}</td>
                    <td style={r}>{leerWert(z.abgerechnet)}</td>
                    {mitKosten && <><td style={r}>{leerWert(z.kosten)}</td><td style={{ ...r, color: z.deckung < 0 ? "var(--red)" : undefined }}>{z.deckung == null ? "" : euro(z.deckung)}</td></>}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr style={{ fontWeight: 500 }}>
                <td style={zelle}>Summe netto</td><td style={r}>{leerWert(t.summe.budget)}</td><td style={r}>{euro(t.summe.auftrag)}</td>
                <td style={r}>{euro(t.summe.ntBeauftragt)}</td><td style={r}>{euro(t.summe.ntOffen)}</td><td style={r}>{euro(t.summe.prognose)}</td>
                <td style={{ ...r, color: t.summe.abweichung > 0 ? "var(--red)" : undefined }}>{t.summe.abweichung == null ? "" : euro(t.summe.abweichung)}</td>
                <td style={r}>{euro(t.summe.abgerechnet)}</td>
                {mitKosten && <><td style={r}>{euro(t.summe.kosten)}</td><td style={r}>{euro(t.summe.auftrag + t.summe.ntBeauftragt - t.summe.kosten)}</td></>}
              </tr></tfoot>
            </table>
          </div>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Prognose = Auftrag + beauftragte + offene Nachträge. Budget: Kostenberechnung oder Kostenanschlag des Bauherrn; leer gelassene Gruppen summieren die Budgets darunter. {mitKosten ? "Kalkulierte Kosten und Deckung stehen nicht im Bericht für den Bauherrn." : ""}</div>

          <section style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, background: "var(--surface)", display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Kennwerte</h3>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {[["bgf", "BGF (m²)"], ["bri", "BRI (m³)"], ["nuf", "NUF (m²)"], ["dach", "Dachfläche (m²)"]].map(([k, l]) => (
                <label key={k} style={{ display: "grid", gap: 4, fontSize: 12.5, color: "var(--text2)" }}>{l}
                  <input className="kb-eingabe" inputMode="decimal" disabled={!darf} key={`${k}-${din.bezug?.[k] ?? ""}`} defaultValue={din.bezug?.[k] ?? ""} style={{ width: 130, textAlign: "right" }}
                    onBlur={e => { const v = e.target.value.trim() === "" ? null : betragLesen(e.target.value); if ((din.bezug?.[k] ?? null) !== v) setzeDin({ bezug: { ...(din.bezug || {}), [k]: v } }); }} />
                </label>
              ))}
            </div>
            {kw.length ? <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13 }}>
              {kw.map(k => <span key={`${k.kg}-${k.bezug}`}><span style={{ color: "var(--text2)" }}>KG {k.kg} je {k.einheit}</span> <b style={{ fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{euro(k.wert)}</b></span>)}
            </div> : <span style={{ fontSize: 13, color: "var(--muted)" }}>Bezugsgrößen eintragen, um Kosten je m² BGF oder je m² Dachfläche zu sehen.</span>}
          </section>
        </>
      ) : (
        <Zuordnung knoten={knoten} kgs={kgs} din={din} darf={darf} nachtraege={d.nachtraege} vorschlaege={vorschlaege.length}
          kiMoeglich={kiAktiv && !!sd.rufeKi} ki={ki} onKi={kiZuordnen} onUebernehmen={uebernehmen} onZuordnung={setzeZuordnung}
          onNachtrag={(id, kg) => { const n = { ...(din.nachtraege || {}) }; if (kg) n[id] = kg; else delete n[id]; setzeDin({ nachtraege: n }); }} />
      )}
    </div>
  );
}

function Zuordnung({ knoten, kgs, din, darf, nachtraege, vorschlaege, kiMoeglich, ki, onKi, onUebernehmen, onZuordnung, onNachtrag }) {
  const index = useMemo(() => baumIndex(knoten), [knoten]);
  const zeilen = [];
  const lauf = (parent, tiefe) => { for (const k of index.kinderVon(parent)) { if (k.typ === "hinweis") continue; zeilen.push({ k, tiefe }); if (k.typ === "titel") lauf(k.id, tiefe + 1); } };
  lauf(null, 0);
  const eigen = k => (k.oz ? din.zuordnung?.[ozNorm(k.oz)] : null) || null;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, color: "var(--text2)", flex: 1, minWidth: 280 }}>Am besten Titel zuordnen; Positionen darunter erben die Kostengruppe. Gilt über alle Stände, auch gesperrte.</span>
        {darf && vorschlaege > 0 && <Knopf klein leise Icon={Check} onClick={onUebernehmen}>{vorschlaege} Vorschläge übernehmen</Knopf>}
        {darf && kiMoeglich && <Knopf klein leise Icon={Sparkles} disabled={ki} onClick={onKi}>{ki ? "KI ordnet zu …" : "Mit KI zuordnen"}</Knopf>}
      </div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)", overflow: "hidden" }}>
        {zeilen.map(({ k, tiefe }) => {
          const z = kgs.get(k.id);
          const geerbt = !eigen(k) && z?.quelle === "titel";
          return (
            <div key={k.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", borderBottom: "1px solid var(--border)", paddingLeft: 12 + tiefe * 20, background: k.typ === "titel" ? "var(--surface2)" : undefined }}>
              <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--muted)", fontSize: 12.5, width: 80, flexShrink: 0 }}>{k.oz}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: k.typ === "titel" ? 500 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{k.kurztext || "ohne Kurztext"}</span>
              {geerbt
                ? <span style={{ fontSize: 12.5, color: "var(--text2)", width: 260 }}>vom Titel: {kgText(z.kg)}</span>
                : <KgAuswahl label={`Kostengruppe ${k.oz}`} wert={eigen(k)} vorschlag={z?.quelle === "vorschlag" ? z.kg : null} disabled={!darf || !k.oz} onChange={kg => onZuordnung(k.oz, kg)} />}
            </div>
          );
        })}
      </div>
      {nachtraege.filter(n => !["abgelehnt", "zurueckgezogen"].includes(n.status)).length > 0 && (
        <section style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Nachträge</h3>
          <span style={{ fontSize: 13, color: "var(--text2)" }}>Ohne Festlegung verteilt Polaris den Nachtrag nach seinen Positionen.</span>
          <div style={{ border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)", overflow: "hidden" }}>
            {nachtraege.filter(n => !["abgelehnt", "zurueckgezogen"].includes(n.status)).map(n => (
              <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
                <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--muted)", fontSize: 12.5, width: 80 }}>NT {n.nummer}</span>
                <span style={{ flex: 1, fontSize: 13.5 }}>{n.titel}</span>
                <KgAuswahl label={`Kostengruppe Nachtrag ${n.nummer}`} wert={din.nachtraege?.[n.id] || null} leerText="nach Positionen verteilen" disabled={!darf} onChange={kg => onNachtrag(n.id, kg)} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
