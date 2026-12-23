// Öffentliche Seite für Nachunternehmer (?nu=<token>): die zugewiesenen
// Mängel und Aufgaben einer Baustelle, ohne Konto. Erledigt melden mit
// Pflichtfoto oder Rückfrage stellen. Daten: supabase-nachunternehmer.sql.
import { useEffect, useState } from "react";
import { Camera, X, Check, MessageCircleQuestion, ChevronDown, ChevronUp, CalendarClock, MapPin } from "lucide-react";
import { nuPortalDaten, nuPortalMelden, nuStatus } from "../lib/nachunternehmer.js";
import { chatFoto } from "../lib/chat.js";

const datum = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) : "");
const zeit = iso => new Date(iso).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const NAME_KEY = "polaris-nu-name";

export function NuPortalScreen({ token }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState("");
  const [offen, setOffen] = useState(null);
  const [melden, setMelden] = useState(null);   // { aufgabe, art }
  const [gross, setGross] = useState(null);

  const laden = () => nuPortalDaten(token).then(d => {
    if (!d) { setFehler("Dieser Link ist ungültig oder wurde gesperrt. Bitte beim Auftraggeber nachfragen."); return; }
    setDaten(d); setFehler("");
  }).catch(e => setFehler(e.message));
  useEffect(() => { laden(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const rahmen = inhalt => (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--text)", fontFamily: "inherit" }}>
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "calc(24px + env(safe-area-inset-top)) 16px calc(32px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 16 }}>
        {inhalt}
      </div>
    </div>
  );
  if (fehler && !daten) return rahmen(<div role="alert" style={{ padding: 16, borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 16, lineHeight: "24px" }}>{fehler}</div>);
  if (!daten) return rahmen(<div style={{ color: "var(--text2)" }}>Wird geladen …</div>);

  const liste = daten.aufgaben || [];
  const anzahl = s => liste.filter(a => (s === "offen" ? !["zur_pruefung", "abgeschlossen"].includes(a.status) : a.status === s)).length;
  const p = daten.projekt || {};

  return rahmen(<>
    <header>
      <div style={{ fontSize: 14, color: "var(--text2)" }}>{daten.firma?.name}</div>
      <h1 style={{ margin: "4px 0 0", fontSize: 24, lineHeight: "32px", fontWeight: 600 }}>{p.name}</h1>
      <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>{[p.adresse, [p.plz, p.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ")}</div>
      <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)", marginTop: 8 }}>
        Für {daten.zugang?.name}. Hier stehen Ihre Mängel und Aufgaben auf dieser Baustelle. Melden Sie erledigte Punkte bitte mit einem Foto der Behebung.
      </div>
    </header>

    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {[["offen", "offen"], ["zur_pruefung", "in Prüfung"], ["abgeschlossen", "abgenommen"]].map(([s, t]) => (
        <span key={s} className="num" style={{ fontSize: 14, padding: "6px 12px", borderRadius: 16, border: "1px solid var(--border2)", background: "var(--surface)" }}>{anzahl(s)} {t}</span>
      ))}
    </div>

    {liste.length === 0 && <div style={{ padding: 16, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text2)", fontSize: 14 }}>Ihnen ist auf dieser Baustelle gerade nichts zugewiesen.</div>}

    {liste.map(a => {
      const st = nuStatus(a);
      const auf = offen === a.id;
      const kannMelden = !["zur_pruefung", "abgeschlossen"].includes(a.status);
      const verlauf = [...(a.kommentare || []).map(k => ({ ...k, typ: "kommentar" })), ...(a.meldungen || []).map(m => ({ ...m, typ: "meldung" }))]
        .sort((x, y) => String(x.am).localeCompare(String(y.am)));
      return (
        <article key={a.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
          <button onClick={() => setOffen(auf ? null : a.id)} aria-expanded={auf}
            style={{ all: "unset", boxSizing: "border-box", width: "100%", display: "flex", gap: 12, padding: 16, cursor: "pointer", alignItems: "flex-start" }}>
            <span style={{ flexGrow: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 16, lineHeight: "22px", fontWeight: 500 }}>{a.titel || "Ohne Titel"}</span>
              <span style={{ display: "block", fontSize: 14, lineHeight: "20px", marginTop: 2 }}>
                <span style={{ color: st.farbe }}>{st.text}</span>
                {a.ist_mangel && <span style={{ color: "var(--text2)" }}> · Mangel</span>}
                {a.faellig_am && a.status !== "abgeschlossen" && <span style={{ color: "var(--text2)" }}> · bis {datum(a.faellig_am)}</span>}
              </span>
            </span>
            {auf ? <ChevronUp size={20} strokeWidth={1.5} color="var(--text2)" /> : <ChevronDown size={20} strokeWidth={1.5} color="var(--text2)" />}
          </button>
          {auf && (
            <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
              {a.beschreibung && <div style={{ fontSize: 16, lineHeight: "24px", whiteSpace: "pre-wrap" }}>{a.beschreibung}</div>}
              {a.faellig_am && <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "var(--text2)" }}><CalendarClock size={16} strokeWidth={1.5} /> Frist {datum(a.faellig_am)}</div>}
              {a.fotos?.length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                  {a.fotos.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1}`} onClick={() => setGross(f)} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8, cursor: "zoom-in" }} />)}
                </div>
              )}
              {a.plan_bild_url && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "var(--text2)", marginBottom: 6 }}><MapPin size={16} strokeWidth={1.5} /> Lage im Plan</div>
                  <div style={{ position: "relative", borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)" }}>
                    <img src={a.plan_bild_url} alt="Plan" style={{ width: "100%", display: "block" }} />
                    {a.plan_x != null && a.plan_y != null && <span aria-label="Markierung" style={{ position: "absolute", left: `${a.plan_x}%`, top: `${a.plan_y}%`, width: 20, height: 20,
                      marginLeft: -10, marginTop: -10, borderRadius: 10, background: "var(--red)", border: "3px solid #fff", boxShadow: "0 0 0 1px rgba(0,0,0,0.3)" }} />}
                  </div>
                </div>
              )}
              {verlauf.length > 0 && (
                <div style={{ display: "grid", gap: 6 }}>
                  {verlauf.map((v, i) => (
                    <div key={i} style={{ fontSize: 14, lineHeight: "20px", padding: "8px 12px", borderRadius: 8, background: v.typ === "kommentar" ? "var(--surface2)" : "var(--bg)", border: v.typ === "meldung" ? "1px solid var(--border)" : "none" }}>
                      <div style={{ fontSize: 12, color: "var(--text2)" }}>
                        {v.typ === "kommentar" ? v.von : `${v.name} · ${v.art === "erledigt" ? "Erledigt gemeldet" : "Rückfrage"}`}, {zeit(v.am)}
                      </div>
                      {v.text && <div style={{ whiteSpace: "pre-wrap" }}>{v.text}</div>}
                    </div>
                  ))}
                </div>
              )}
              {kannMelden && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button onClick={() => setMelden({ aufgabe: a, art: "erledigt" })} style={knopf(true)}><Check size={18} strokeWidth={2} /> Erledigt melden</button>
                  <button onClick={() => setMelden({ aufgabe: a, art: "frage" })} style={knopf(false)}><MessageCircleQuestion size={18} strokeWidth={1.5} /> Rückfrage</button>
                </div>
              )}
              {a.status === "zur_pruefung" && <div style={{ fontSize: 14, color: "var(--text2)" }}>Ihre Fertigmeldung liegt beim Polier oder der Bauleitung zur Prüfung.</div>}
            </div>
          )}
        </article>
      );
    })}

    <footer style={{ fontSize: 13, color: "var(--muted)", lineHeight: "18px" }}>
      Fragen zur Baustelle: {[daten.firma?.name, daten.firma?.telefon, daten.firma?.email].filter(Boolean).join(" · ")}
    </footer>

    {melden && <MeldenBlatt token={token} {...melden} onFertig={() => { setMelden(null); laden(); }} onAbbrechen={() => setMelden(null)} />}
    {gross && (
      <div role="dialog" aria-modal="true" aria-label="Foto" onClick={() => setGross(null)} style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.92)",
        display: "flex", alignItems: "center", justifyContent: "center" }}>
        <img src={gross} alt="Foto groß" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      </div>
    )}
  </>);
}

function knopf(haupt) {
  return { display: "inline-flex", alignItems: "center", gap: 8, minHeight: 48, padding: "0 18px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit",
    fontSize: 16, fontWeight: 500, border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" };
}

function MeldenBlatt({ token, aufgabe, art, onFertig, onAbbrechen }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; } });
  const [text, setText] = useState("");
  const [fotos, setFotos] = useState([]);
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState("");
  const erledigt = art === "erledigt";

  async function senden() {
    setFehler("");
    if (!name.trim()) { setFehler("Bitte Ihren Namen angeben."); return; }
    if (erledigt && !fotos.length) { setFehler("Bitte mindestens ein Foto der Behebung hinzufügen."); return; }
    if (!erledigt && !text.trim()) { setFehler("Bitte Ihre Frage eingeben."); return; }
    setSendet(true);
    try {
      try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* privat */ }
      await nuPortalMelden(token, { aufgabeId: aufgabe.id, art, text: text.trim(), fotos, name: name.trim() });
      onFertig();
    } catch (e) { setFehler(e.message); setSendet(false); }
  }

  const feld = { width: "100%", boxSizing: "border-box", minHeight: 48, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--border2)",
    background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 16 };
  return (
    <div onClick={onAbbrechen} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(22,24,29,0.40)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={erledigt ? "Erledigt melden" : "Rückfrage"} onClick={e => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 560, maxHeight: "90dvh", overflowY: "auto", background: "var(--surface)", borderRadius: "16px 16px 0 0",
          padding: "8px 16px max(16px, env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 48 }}>
          <span style={{ fontSize: 18, fontWeight: 500 }}>{erledigt ? "Erledigt melden" : "Rückfrage"}</span>
          <button onClick={onAbbrechen} aria-label="Schließen" style={{ width: 44, height: 44, border: "none", background: "none", color: "var(--text2)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={22} strokeWidth={1.5} /></button>
        </div>
        <div style={{ fontSize: 14, color: "var(--text2)" }}>{aufgabe.titel}</div>
        <label style={{ fontSize: 14, color: "var(--text2)" }}>Ihr Name
          <input value={name} onChange={e => setName(e.target.value)} autoComplete="name" style={{ ...feld, marginTop: 4 }} />
        </label>
        {erledigt && (
          <div>
            <div style={{ fontSize: 14, color: "var(--text2)", marginBottom: 6 }}>Fotos der Behebung (Pflicht)</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {fotos.map((f, i) => (
                <div key={i} style={{ position: "relative" }}>
                  <img src={f} alt={`Foto ${i + 1}`} style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8, display: "block" }} />
                  <button onClick={() => setFotos(l => l.filter((_, j) => j !== i))} aria-label={`Foto ${i + 1} entfernen`}
                    style={{ position: "absolute", top: -12, right: -12, width: 44, height: 44, border: "none", background: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ width: 22, height: 22, borderRadius: 11, background: "var(--text)", color: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={14} strokeWidth={2} /></span>
                  </button>
                </div>
              ))}
              {fotos.length < 6 && (
                <label style={{ width: 72, height: 72, borderRadius: 8, border: "1px dashed var(--border2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--text2)" }} aria-label="Foto aufnehmen">
                  <Camera size={24} strokeWidth={1.5} />
                  <input type="file" accept="image/*" capture="environment" hidden onChange={async e => {
                    const d = e.target.files?.[0]; e.target.value = "";
                    if (d) { const f = await chatFoto(d); setFotos(l => [...l, f].slice(0, 6)); }
                  }} />
                </label>
              )}
            </div>
          </div>
        )}
        <label style={{ fontSize: 14, color: "var(--text2)" }}>{erledigt ? "Bemerkung (freiwillig)" : "Ihre Frage"}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} style={{ ...feld, marginTop: 4, resize: "vertical" }} />
        </label>
        {fehler && <div role="alert" style={{ fontSize: 14, color: "var(--red)" }}>{fehler}</div>}
        <button onClick={senden} disabled={sendet} style={{ ...knopf(true), justifyContent: "center", opacity: sendet ? 0.6 : 1 }}>{sendet ? "Wird gesendet …" : "Senden"}</button>
      </div>
    </div>
  );
}
