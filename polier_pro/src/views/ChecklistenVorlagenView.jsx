// Checklisten-Vorlagen der Firma (Büro): eigene Vorlagen bauen, Vorlagen von
// Polaris übernehmen oder eine Papier-Checkliste per KI einlesen.
import { useEffect, useState } from "react";
import { Plus, ArrowUp, ArrowDown, Trash2, Sparkles, Copy, ClipboardCheck } from "lucide-react";
import { Label, inputStyle } from "../components/Label.jsx";
import { FELDTYPEN, ROLLEN_AUSFUELLEN, POLARIS_VORLAGEN, neuesFeld, vorlagePruefen, felderAusKi,
  vorlagenLaden, vorlageSpeichern, vorlageLoeschen } from "../lib/checklisten.js";

const STANDARD_ROLLEN = ROLLEN_AUSFUELLEN.map(([r]) => r);
const leer = () => ({ name: "", gewerk: "", beschreibung: "", felder: [neuesFeld("janein")], rollen: STANDARD_ROLLEN, aktiv: true, quelle: "eigen" });
const kopie = v => ({ ...v, felder: v.felder.map(f => ({ ...f, ...(f.optionen ? { optionen: [...f.optionen] } : {}) })), rollen: [...(v.rollen || STANDARD_ROLLEN)] });

const knopf = (haupt = false) => ({ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "0 14px", borderRadius: 8, cursor: "pointer",
  fontFamily: "inherit", fontSize: 14, fontWeight: 500, border: haupt ? "none" : "1px solid var(--border2)",
  background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
const klein = { width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--border2)",
  borderRadius: 8, background: "var(--surface)", color: "var(--text2)", cursor: "pointer", flexShrink: 0 };

export function ChecklistenVorlagenView({ session, firmaId }) {
  const [liste, setListe] = useState(null);
  const [bearbeiten, setBearbeiten] = useState(null);
  const [fehler, setFehler] = useState([]);
  const [laeuft, setLaeuft] = useState("");

  useEffect(() => {
    if (!session?.access_token) return;
    vorlagenLaden(session).then(setListe).catch(e => { setFehler([e.message]); setListe([]); });
  }, [session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function speichern() {
    const f = vorlagePruefen(bearbeiten);
    setFehler(f);
    if (f.length) return;
    setLaeuft("speichern");
    try {
      const v = await vorlageSpeichern(bearbeiten, firmaId, session);
      setListe(l => [...(l || []).filter(x => x.id !== v.id), v].sort((a, b) => a.name.localeCompare(b.name)));
      setBearbeiten(null);
    } catch (e) { setFehler([e.message]); }
    finally { setLaeuft(""); }
  }

  async function loeschen() {
    if (!bearbeiten?.id || !window.confirm(`Vorlage „${bearbeiten.name}“ löschen? Bereits ausgefüllte Checklisten bleiben erhalten.`)) return;
    try { await vorlageLoeschen(bearbeiten.id, session); setListe(l => l.filter(x => x.id !== bearbeiten.id)); setBearbeiten(null); }
    catch (e) { setFehler([e.message]); }
  }

  async function kiEinlesen(datei) {
    if (!datei) return;
    setLaeuft("ki"); setFehler([]);
    try {
      const { kiChecklisteAusVorlage } = await import("../lib/ai.js");
      let bilder = [], text = "";
      if (/^image\//.test(datei.type)) {
        const { chatFoto } = await import("../lib/chat.js");
        bilder = [await chatFoto(datei)];
      } else if (/pdf/.test(datei.type) || /\.pdf$/i.test(datei.name)) {
        const { pdfSeiteRendern } = await import("../lib/pdfPlan.js");
        const erste = await pdfSeiteRendern(datei, 1, 1600);
        bilder = [erste.url];
        for (let s = 2; s <= Math.min(3, erste.seiten); s++) bilder.push((await pdfSeiteRendern(datei, s, 1600)).url);
      } else if (/\.docx$/i.test(datei.name)) {
        const { extrahiereDocxText } = await import("../lib/docxUtils.js");
        text = await extrahiereDocxText(datei);
      } else {
        text = await datei.text();
      }
      const r = await kiChecklisteAusVorlage({ bilder, text }, session);
      const felder = felderAusKi(r.felder);
      if (!felder.length) throw new Error("In der Datei wurden keine Prüfpunkte erkannt.");
      setBearbeiten({ ...leer(), name: String(r.name || datei.name.replace(/\.[^.]+$/, "")).slice(0, 120), gewerk: String(r.gewerk || "").slice(0, 60), felder, quelle: "ki" });
      setFehler(["Von der KI eingelesen. Bitte jeden Punkt prüfen, bevor du speicherst."]);
    } catch (e) { setFehler([e.message || "Einlesen fehlgeschlagen."]); }
    finally { setLaeuft(""); }
  }

  if (bearbeiten) return <VorlagenEditor v={bearbeiten} setV={setBearbeiten} fehler={fehler} laeuft={laeuft === "speichern"}
    onSpeichern={speichern} onAbbrechen={() => { setBearbeiten(null); setFehler([]); }} onLoeschen={bearbeiten.id ? loeschen : null} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 880 }}>
      <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
        Checklisten und Formulare, die deine Leute auf der Baustelle am Handy ausfüllen, auch ohne Netz. Ein „Nein“ bei einem Prüfpunkt kann direkt einen Mangel anlegen.
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={knopf(true)} onClick={() => { setFehler([]); setBearbeiten(leer()); }}><Plus size={16} strokeWidth={1.5} /> Neue Vorlage</button>
        <label style={{ ...knopf(), opacity: laeuft === "ki" ? 0.6 : 1 }}>
          <Sparkles size={16} strokeWidth={1.5} /> {laeuft === "ki" ? "Wird eingelesen …" : "Papier-Checkliste einlesen (KI)"}
          <input type="file" accept="image/*,application/pdf,.pdf,.docx,.txt" hidden disabled={!!laeuft}
            onChange={e => { const d = e.target.files?.[0]; e.target.value = ""; kiEinlesen(d); }} />
        </label>
      </div>
      {fehler.length > 0 && <div role="alert" style={{ padding: "10px 14px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler.join(" ")}</div>}

      <section>
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 8px" }}>Vorlagen der Firma</h3>
        {liste === null && <div style={{ color: "var(--text2)", fontSize: 14 }}>Wird geladen …</div>}
        {liste?.length === 0 && <div style={{ color: "var(--text2)", fontSize: 14 }}>Noch keine eigenen Vorlagen. Lege eine an oder übernimm eine von Polaris.</div>}
        <div style={{ display: "grid", gap: 8 }}>
          {(liste || []).map(v => (
            <button key={v.id} onClick={() => { setFehler([]); setBearbeiten(kopie(v)); }}
              style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", display: "flex", gap: 12, alignItems: "center", padding: "12px 16px",
                border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
              <ClipboardCheck size={20} strokeWidth={1.5} color="var(--text2)" />
              <span style={{ flexGrow: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 500 }}>{v.name}{v.aktiv ? "" : " (inaktiv)"}</span>
                <span style={{ display: "block", fontSize: 13, color: "var(--text2)" }}>
                  {[v.gewerk, `${v.felder.filter(f => FELDTYPEN[f.typ]?.eingabe).length} Felder`, `für ${v.rollen.map(r => ROLLEN_AUSFUELLEN.find(x => x[0] === r)?.[1]).filter(Boolean).join(", ")}`].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 8px" }}>Vorlagen von Polaris</h3>
        <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 8 }}>Prüfpunkte aus der Praxis als Ausgangspunkt. Übernehmen legt eine Kopie an, die du an eure Vorgaben anpasst.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8 }}>
          {POLARIS_VORLAGEN.map(p => (
            <div key={p.schluessel} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 8, background: "var(--surface)" }}>
              <div style={{ fontWeight: 500 }}>{p.name}</div>
              <div style={{ fontSize: 13, color: "var(--text2)", flexGrow: 1 }}>{p.beschreibung}</div>
              <button style={knopf()} onClick={() => { setFehler([]); setBearbeiten({ ...leer(), ...kopie({ ...p, rollen: STANDARD_ROLLEN }), quelle: "polaris", schluessel: undefined }); }}>
                <Copy size={16} strokeWidth={1.5} /> Übernehmen
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function VorlagenEditor({ v, setV, fehler, laeuft, onSpeichern, onAbbrechen, onLoeschen }) {
  const feld = (i, aend) => setV(x => ({ ...x, felder: x.felder.map((f, j) => (j === i ? { ...f, ...aend } : f)) }));
  const verschieben = (i, d) => setV(x => { const l = [...x.felder]; const [f] = l.splice(i, 1); l.splice(i + d, 0, f); return { ...x, felder: l }; });
  const rolle = r => setV(x => ({ ...x, rollen: x.rollen.includes(r) ? x.rollen.filter(y => y !== r) : [...x.rollen, r] }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 880 }}>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
        <div><Label>Name</Label><input value={v.name} onChange={e => setV({ ...v, name: e.target.value })} style={inputStyle()} placeholder="z. B. Dachabnahme Flachdach" /></div>
        <div><Label>Gewerk</Label><input value={v.gewerk} onChange={e => setV({ ...v, gewerk: e.target.value })} style={inputStyle()} placeholder="z. B. Dach" /></div>
      </div>
      <div><Label>Beschreibung</Label><input value={v.beschreibung} onChange={e => setV({ ...v, beschreibung: e.target.value })} style={inputStyle()} placeholder="Wofür und wann die Checkliste gedacht ist" /></div>
      <div>
        <Label>Wer darf ausfüllen</Label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {ROLLEN_AUSFUELLEN.map(([r, t]) => (
            <label key={r} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, minHeight: 32, cursor: "pointer" }}>
              <input type="checkbox" checked={v.rollen.includes(r)} onChange={() => rolle(r)} /> {t}
            </label>
          ))}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, minHeight: 32, cursor: "pointer", marginLeft: "auto" }}>
            <input type="checkbox" checked={v.aktiv !== false} onChange={e => setV({ ...v, aktiv: e.target.checked })} /> Aktiv
          </label>
        </div>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        <Label>Felder</Label>
        {v.felder.map((f, i) => (
          <div key={f.id} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 12, background: f.typ === "ueberschrift" ? "var(--surface2)" : "var(--surface)", display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="num" style={{ width: 24, fontSize: 13, color: "var(--muted)", flexShrink: 0 }}>{i + 1}</span>
              <select value={f.typ} aria-label={`Feld ${i + 1}: Typ`} onChange={e => feld(i, { ...neuesFeld(e.target.value), id: f.id, label: f.label })}
                style={{ ...inputStyle(), width: 220, flexShrink: 0, padding: "9px 10px" }}>
                {Object.entries(FELDTYPEN).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
              <input value={f.label} aria-label={`Feld ${i + 1}: Beschriftung`} onChange={e => feld(i, { label: e.target.value })}
                placeholder={f.typ === "ueberschrift" ? "Abschnitt" : "Prüfpunkt oder Frage"} style={{ ...inputStyle(), flexGrow: 1, minWidth: 0 }} />
              <button style={klein} disabled={i === 0} onClick={() => verschieben(i, -1)} aria-label={`Feld ${i + 1} nach oben`}><ArrowUp size={16} strokeWidth={1.5} /></button>
              <button style={klein} disabled={i === v.felder.length - 1} onClick={() => verschieben(i, 1)} aria-label={`Feld ${i + 1} nach unten`}><ArrowDown size={16} strokeWidth={1.5} /></button>
              <button style={klein} onClick={() => setV({ ...v, felder: v.felder.filter((_, j) => j !== i) })} aria-label={`Feld ${i + 1} entfernen`}><Trash2 size={16} strokeWidth={1.5} /></button>
            </div>
            {f.typ !== "ueberschrift" && (
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", paddingLeft: 32, fontSize: 14 }}>
                <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={!!f.pflicht} onChange={e => feld(i, { pflicht: e.target.checked })} /> Pflicht</label>
                {f.typ === "janein" && <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={!!f.mangel_bei_nein} onChange={e => feld(i, { mangel_bei_nein: e.target.checked })} /> „Nein“ legt einen Mangel an</label>}
                {f.typ === "zahl" && <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>Einheit <input value={f.einheit || ""} onChange={e => feld(i, { einheit: e.target.value })} style={{ ...inputStyle(), width: 90, padding: "8px 10px" }} /></label>}
                {f.typ === "auswahl" && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", flexBasis: "100%" }}>
                    {(f.optionen || []).map((o, k) => (
                      <input key={k} value={o} aria-label={`Option ${k + 1}`} placeholder={`Option ${k + 1}`}
                        onChange={e => feld(i, { optionen: f.optionen.map((x, m) => (m === k ? e.target.value : x)) })}
                        onBlur={() => { if (!o && f.optionen.length > 2) feld(i, { optionen: f.optionen.filter((_, m) => m !== k) }); }}
                        style={{ ...inputStyle(), width: 140, padding: "8px 10px" }} />
                    ))}
                    <button style={klein} onClick={() => feld(i, { optionen: [...(f.optionen || []), ""] })} aria-label="Option hinzufügen"><Plus size={16} strokeWidth={1.5} /></button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {Object.entries(FELDTYPEN).map(([k, t]) => (
            <button key={k} style={knopf()} onClick={() => setV({ ...v, felder: [...v.felder, neuesFeld(k)] })}><Plus size={14} strokeWidth={1.5} /> {t.label}</button>
          ))}
        </div>
      </div>

      {fehler.length > 0 && <div role="alert" style={{ padding: "10px 14px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler.map((f, i) => <div key={i}>{f}</div>)}</div>}
      <div style={{ display: "flex", gap: 8, position: "sticky", bottom: 0, background: "var(--bg)", padding: "12px 0", borderTop: "1px solid var(--border)" }}>
        <button style={knopf(true)} onClick={onSpeichern} disabled={laeuft}>{laeuft ? "Wird gespeichert …" : "Speichern"}</button>
        <button style={knopf()} onClick={onAbbrechen}>Abbrechen</button>
        {onLoeschen && <button style={{ ...knopf(), marginLeft: "auto", color: "var(--red)" }} onClick={onLoeschen}><Trash2 size={16} strokeWidth={1.5} /> Löschen</button>}
      </div>
    </div>
  );
}
