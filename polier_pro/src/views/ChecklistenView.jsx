// Checklisten einer Baustelle: anlegen aus einer Vorlage, am Handy ausfüllen
// (speichert laufend, auch ohne Netz), abschließen. Beim Abschließen wird
// jedes „Nein“ mit Mangel-Kennzeichen zum Mangel. Danach PDF oder Projektakte.
import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, Plus, Camera, X, FileDown, FolderInput, Trash2, ChevronLeft } from "lucide-react";
import { KARTE, Zeile } from "../components/app/AppHuelle.jsx";
import { UnterschriftPad } from "../components/UnterschriftPad.jsx";
import { inputStyle } from "../components/Label.jsx";
import { FELDTYPEN, vorlagenLaden, checklistenLaden, checklisteAnlegen, checklisteSpeichern, checklisteLoeschen,
  fehlendePflicht, fortschritt, maengelAusNein, vorlageFuerRolle, checklisteHtml } from "../lib/checklisten.js";
import { istWartend } from "../lib/offline.js";

const datumDe = iso => (iso ? new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "");
const knopf = (haupt = false) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, padding: "0 16px",
  borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 500, border: haupt ? "none" : "1px solid var(--border2)",
  background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });

async function fotoKlein(datei) {
  const { chatFoto } = await import("../lib/chat.js");
  return chatFoto(datei);
}

export function ChecklistenView({ projekt, session, profil, rolle, firma, onMaengelAnlegen, onProjektakte }) {
  const [liste, setListe] = useState(null);
  const [vorlagen, setVorlagen] = useState([]);
  const [fehler, setFehler] = useState("");
  const [waehlen, setWaehlen] = useState(false);
  const [abschnitt, setAbschnitt] = useState("");
  const [offen, setOffen] = useState(null);

  const laden = () => checklistenLaden(projekt.id, session).then(setListe).catch(e => { setFehler(e.message); setListe(l => l || []); });
  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    laden();
    vorlagenLaden(session).then(setVorlagen).catch(() => {});
    const neu = () => laden();
    window.addEventListener("polaris-offline-uebertragen", neu);
    return () => window.removeEventListener("polaris-offline-uebertragen", neu);
  }, [projekt?.id, session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  const passend = vorlagen.filter(v => vorlageFuerRolle(v, rolle));

  async function anlegen(v) {
    setFehler("");
    try {
      const c = await checklisteAnlegen({ projektId: projekt.id, firmaId: firma?.id ?? profil?.firma_id, vorlage: v, abschnitt: abschnitt.trim(),
        name: [profil?.vorname, profil?.nachname].filter(Boolean).join(" ") }, session);
      setListe(l => [c, ...(l || [])]);
      setWaehlen(false); setAbschnitt("");
      setOffen(c);
    } catch (e) { setFehler(e.message); }
  }

  if (offen) {
    return <Ausfuellen c={offen} projekt={projekt} firma={firma} session={session} rolle={rolle} profil={profil}
      onMaengelAnlegen={onMaengelAnlegen} onProjektakte={onProjektakte}
      onZurueck={neu => { if (neu) setListe(l => (l || []).map(x => (x.id === neu.id ? neu : x))); setOffen(null); }}
      onGeloescht={id => { setListe(l => (l || []).filter(x => x.id !== id)); setOffen(null); }} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {fehler && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14, lineHeight: "20px" }}>{fehler}</div>}
      {!waehlen ? (
        <button style={knopf(true)} onClick={() => setWaehlen(true)} disabled={!passend.length}><Plus size={20} strokeWidth={1.5} /> Neue Checkliste</button>
      ) : (
        <div style={{ ...KARTE, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ fontSize: 14, color: "var(--text2)" }}>Abschnitt oder Bauteil (freiwillig)
            <input value={abschnitt} onChange={e => setAbschnitt(e.target.value)} placeholder="z. B. Achse A–C / 1–3, Decke über EG"
              style={{ ...inputStyle(), marginTop: 4, fontSize: 16 }} />
          </label>
          <div style={{ fontSize: 14, color: "var(--text2)" }}>Vorlage wählen</div>
          <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
            {passend.map((v, i) => <Zeile key={v.id} erste={i === 0} Icon={ClipboardCheck} titel={v.name} unter={v.gewerk || v.beschreibung} onClick={() => anlegen(v)} />)}
          </div>
          <button style={knopf()} onClick={() => setWaehlen(false)}>Abbrechen</button>
        </div>
      )}
      {!passend.length && liste !== null && (
        <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>Für deine Rolle gibt es noch keine Checklisten-Vorlage. Das Büro legt sie unter „Checklisten“ an.</div>
      )}
      {liste === null && <div style={{ color: "var(--text2)", fontSize: 14 }}>Wird geladen …</div>}
      {liste?.length > 0 && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          {liste.map((c, i) => {
            const fp = fortschritt(c.felder || [], c.antworten || {});
            return <Zeile key={c.id} erste={i === 0} Icon={ClipboardCheck} titel={c.vorlage_name}
              unter={[c.abschnitt, c.status === "abgeschlossen" ? `Abgeschlossen ${datumDe(c.abgeschlossen_am || c.updated_at)}` : `Entwurf · ${fp.beantwortet} von ${fp.gesamt}`,
                c.ausgefuellt_name, istWartend(c.id) ? "noch nicht übertragen" : null].filter(Boolean).join(" · ")}
              onClick={() => setOffen(c)} />;
          })}
        </div>
      )}
    </div>
  );
}

function Ausfuellen({ c: start, projekt, firma, session, rolle, profil, onMaengelAnlegen, onProjektakte, onZurueck, onGeloescht }) {
  const [c, setC] = useState(start);
  const [antworten, setAntworten] = useState(start.antworten || {});
  const [stand, setStand] = useState("");
  const [fehler, setFehler] = useState("");
  const [fehlend, setFehlend] = useState([]);
  const [laeuft, setLaeuft] = useState("");
  const timer = useRef(null);
  const letzte = useRef(start.antworten || {});
  const zu = c.status === "abgeschlossen";
  const darf = c.ausgefuellt_von === session?.user?.id || ["geschaeftsfuehrer", "bauleiter", "polier", "administrator"].includes(rolle);
  const nurLesen = zu || !darf;

  // Laufend speichern (1,5 s nach der letzten Eingabe); ohne Netz über den Ausgangskorb
  useEffect(() => {
    if (nurLesen || antworten === letzte.current) return;
    setStand("ungespeichert");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const n = await checklisteSpeichern(c, { antworten }, session);
        letzte.current = antworten;
        setC(x => ({ ...x, ...n, antworten }));
        setStand(istWartend(c.id) || navigator.onLine === false ? "auf dem Handy gespeichert" : "gespeichert");
      } catch (e) { setStand(""); setFehler(e.message); }
    }, 1500);
    return () => clearTimeout(timer.current);
  }, [antworten]); // eslint-disable-line react-hooks/exhaustive-deps

  const setze = (id, wert) => { setFehlend(f => f.filter(x => x !== id)); setAntworten(a => ({ ...a, [id]: wert })); };

  async function jetztSpeichern() {
    clearTimeout(timer.current);
    if (nurLesen || antworten === letzte.current) return c;
    const n = await checklisteSpeichern(c, { antworten }, session);
    letzte.current = antworten;
    return { ...c, ...n, antworten };
  }

  async function zurueck() {
    try { onZurueck(await jetztSpeichern()); } catch (e) { setFehler(e.message); }
  }

  async function abschliessen() {
    setFehler("");
    const fehlt = fehlendePflicht(c.felder, antworten);
    if (fehlt.length) {
      setFehlend(fehlt.map(f => f.id));
      setFehler(`Noch ${fehlt.length} ${fehlt.length === 1 ? "Pflichtfeld" : "Pflichtfelder"} offen: ${fehlt.slice(0, 3).map(f => f.label).join(", ")}${fehlt.length > 3 ? " …" : ""}`);
      document.getElementById(`feld-${fehlt[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const maengel = maengelAusNein(c.felder, antworten);
    const frage = maengel.length
      ? `Checkliste abschließen? ${maengel.length} ${maengel.length === 1 ? "Punkt mit „Nein“ wird als Mangel" : "Punkte mit „Nein“ werden als Mängel"} angelegt. Danach lässt sie sich nicht mehr ändern.`
      : "Checkliste abschließen? Danach lässt sie sich nicht mehr ändern.";
    if (!window.confirm(frage)) return;
    setLaeuft("abschliessen");
    try {
      const aktuell = await jetztSpeichern();
      let ids = [];
      if (maengel.length && onMaengelAnlegen) ids = await onMaengelAnlegen(maengel, aktuell);
      const n = await checklisteSpeichern(aktuell, { status: "abgeschlossen", abgeschlossen_am: new Date().toISOString(), maengel: ids || [] }, session);
      setC({ ...aktuell, ...n, antworten });
    } catch (e) { setFehler(e.message); }
    finally { setLaeuft(""); }
  }

  async function pdf() {
    setLaeuft("pdf");
    try {
      const { druckePDF } = await import("../lib/pdf.jsx");
      await druckePDF(checklisteHtml({ ...c, antworten }, projekt, firma), `${c.vorlage_name} ${projekt?.name || ""}.pdf`.replace(/[\\/:*?"<>|]/g, "-"));
    } finally { setLaeuft(""); }
  }

  async function projektakte() {
    setLaeuft("akte"); setFehler("");
    try {
      const { pdfDatenUrl } = await import("../lib/pdf.jsx");
      const daten = await pdfDatenUrl(checklisteHtml({ ...c, antworten }, projekt, firma));
      const name = `${c.vorlage_name}${c.abschnitt ? ` ${c.abschnitt}` : ""} ${datumDe(c.abgeschlossen_am || c.updated_at)}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
      await onProjektakte?.(name, daten);
      setStand("in der Projektakte abgelegt");
    } catch (e) { setFehler(e.message || "Ablegen fehlgeschlagen."); }
    finally { setLaeuft(""); }
  }

  async function loeschen() {
    if (!window.confirm("Entwurf löschen?")) return;
    try { await checklisteLoeschen(c.id, session); onGeloescht(c.id); } catch (e) { setFehler(e.message); }
  }

  const fp = fortschritt(c.felder, antworten);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <button onClick={zurueck} aria-label="Zurück zur Liste" style={{ width: 44, height: 44, border: "none", background: "none", color: "var(--text)", cursor: "pointer", flexShrink: 0, marginLeft: -12, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <ChevronLeft size={24} strokeWidth={1.5} />
        </button>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>{c.vorlage_name}</div>
          <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
            {[c.abschnitt, zu ? `Abgeschlossen ${datumDe(c.abgeschlossen_am || c.updated_at)}` : `${fp.beantwortet} von ${fp.gesamt} beantwortet`, stand].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>
      {zu && <div style={{ fontSize: 14, color: "var(--text2)" }}>
        Steht im Bautagebuch vom {datumDe(c.abgeschlossen_am || c.updated_at)}.{c.maengel?.length > 0 ? ` ${c.maengel.length} ${c.maengel.length === 1 ? "Mangel" : "Mängel"} daraus angelegt.` : ""}
      </div>}

      {c.felder.map(f => <Feld key={f.id} f={f} wert={antworten[f.id]} setze={w => setze(f.id, w)} nurLesen={nurLesen} fehlt={fehlend.includes(f.id)} />)}

      {fehler && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14, lineHeight: "20px" }}>{fehler}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {!nurLesen && <button style={knopf(true)} onClick={abschliessen} disabled={!!laeuft}>{laeuft === "abschliessen" ? "Wird abgeschlossen …" : "Abschließen"}</button>}
        <button style={knopf()} onClick={pdf} disabled={!!laeuft}><FileDown size={20} strokeWidth={1.5} /> {laeuft === "pdf" ? "PDF wird erstellt …" : "Als PDF"}</button>
        {zu && onProjektakte && <button style={knopf()} onClick={projektakte} disabled={!!laeuft}><FolderInput size={20} strokeWidth={1.5} /> {laeuft === "akte" ? "Wird abgelegt …" : "In der Projektakte ablegen"}</button>}
        {!zu && darf && <button style={{ ...knopf(), color: "var(--red)" }} onClick={loeschen}><Trash2 size={20} strokeWidth={1.5} /> Entwurf löschen</button>}
      </div>
    </div>
  );
}

function Feld({ f, wert, setze, nurLesen, fehlt }) {
  if (f.typ === "ueberschrift") return <div style={{ fontSize: 16, fontWeight: 600, marginTop: 8 }}>{f.label}</div>;
  const kopf = (
    <div style={{ fontSize: 16, lineHeight: "22px", marginBottom: 8 }}>
      {f.label}{f.pflicht && !nurLesen ? <span style={{ color: "var(--muted)" }}> *</span> : null}
      {fehlt && <span style={{ display: "block", fontSize: 14, color: "var(--red)" }}>Pflichtfeld</span>}
    </div>
  );
  const rahmen = inhalt => (
    <div id={`feld-${f.id}`} style={{ ...KARTE, padding: 16, borderColor: fehlt ? "var(--red)" : undefined }}>{kopf}{inhalt}</div>
  );

  if (f.typ === "janein") {
    const w = wert || {};
    const wahl = (k, t) => (
      <button key={k} disabled={nurLesen} aria-pressed={w.wert === k} onClick={() => setze({ ...w, wert: w.wert === k ? "" : k })}
        style={{ flex: 1, minHeight: 48, borderRadius: 8, fontFamily: "inherit", fontSize: 16, fontWeight: 500, cursor: nurLesen ? "default" : "pointer",
          border: w.wert === k ? "none" : "1px solid var(--border2)",
          background: w.wert === k ? (k === "nein" ? "var(--red)" : "var(--text)") : "var(--surface)",
          color: w.wert === k ? "#fff" : "var(--text)" }}>{t}</button>
    );
    return rahmen(<>
      <div style={{ display: "flex", gap: 8 }}>{wahl("ja", "Ja")}{wahl("nein", "Nein")}{wahl("entfaellt", "Entfällt")}</div>
      {w.wert === "nein" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {f.mangel_bei_nein && !nurLesen && <div style={{ fontSize: 14, color: "var(--text2)" }}>Wird beim Abschließen als Mangel angelegt.</div>}
          <textarea value={w.bemerkung || ""} readOnly={nurLesen} onChange={e => setze({ ...w, bemerkung: e.target.value })} rows={2}
            placeholder="Was ist nicht in Ordnung?" aria-label={`${f.label}: Bemerkung`} style={{ ...inputStyle(), fontSize: 16, resize: "vertical" }} />
          <Fotos liste={w.fotos || []} setze={l => setze({ ...w, fotos: l })} nurLesen={nurLesen} />
        </div>
      )}
    </>);
  }
  if (f.typ === "auswahl") {
    return rahmen(
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {(f.optionen || []).filter(Boolean).map(o => (
          <button key={o} disabled={nurLesen} aria-pressed={wert === o} onClick={() => setze(wert === o ? "" : o)}
            style={{ minHeight: 44, padding: "0 16px", borderRadius: 22, fontFamily: "inherit", fontSize: 16, cursor: nurLesen ? "default" : "pointer",
              border: wert === o ? "none" : "1px solid var(--border2)", background: wert === o ? "var(--text)" : "var(--surface)", color: wert === o ? "var(--surface)" : "var(--text)" }}>{o}</button>
        ))}
      </div>);
  }
  if (f.typ === "zahl") {
    return rahmen(
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input inputMode="decimal" value={wert ?? ""} readOnly={nurLesen} onChange={e => setze(e.target.value.replace(/[^0-9,.-]/g, ""))}
          aria-label={f.label} style={{ ...inputStyle(), fontSize: 16, maxWidth: 180 }} />
        {f.einheit && <span style={{ color: "var(--text2)" }}>{f.einheit}</span>}
      </div>);
  }
  if (f.typ === "text") {
    return rahmen(<textarea value={wert || ""} readOnly={nurLesen} onChange={e => setze(e.target.value)} rows={3} aria-label={f.label}
      style={{ ...inputStyle(), fontSize: 16, resize: "vertical" }} />);
  }
  if (f.typ === "datum") {
    return rahmen(<input type="date" value={wert || ""} readOnly={nurLesen} onChange={e => setze(e.target.value)} aria-label={f.label} style={{ ...inputStyle(), fontSize: 16 }} />);
  }
  if (f.typ === "foto") return rahmen(<Fotos liste={Array.isArray(wert) ? wert : []} setze={setze} nurLesen={nurLesen} />);
  if (f.typ === "unterschrift") {
    return rahmen(wert ? (
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <img src={wert} alt={`Unterschrift: ${f.label}`} style={{ maxHeight: 80, maxWidth: "70%", background: "#fff", borderRadius: 8, border: "1px solid var(--border)" }} />
        {!nurLesen && <button style={{ ...knopf(), minHeight: 44, fontSize: 14 }} onClick={() => setze("")}>Neu</button>}
      </div>
    ) : nurLesen ? <div style={{ color: "var(--text2)" }}>–</div> : <UnterschriftPad label="" onSave={setze} />);
  }
  return null;
}

function Fotos({ liste, setze, nurLesen }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {liste.map((src, i) => (
        <div key={i} style={{ position: "relative" }}>
          <img src={src} alt={`Foto ${i + 1}`} style={{ width: 80, height: 80, objectFit: "cover", borderRadius: 8, display: "block" }} />
          {!nurLesen && (
            <button onClick={() => setze(liste.filter((_, j) => j !== i))} aria-label={`Foto ${i + 1} entfernen`}
              style={{ position: "absolute", top: -12, right: -12, width: 44, height: 44, border: "none", background: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span style={{ width: 22, height: 22, borderRadius: 11, background: "var(--text)", color: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={14} strokeWidth={2} /></span>
            </button>
          )}
        </div>
      ))}
      {!nurLesen && liste.length < 6 && (
        <label style={{ width: 80, height: 80, borderRadius: 8, border: "1px dashed var(--border2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--text2)" }} aria-label="Foto aufnehmen">
          <Camera size={24} strokeWidth={1.5} />
          <input type="file" accept="image/*" capture="environment" hidden onChange={async e => {
            const d = e.target.files?.[0]; e.target.value = "";
            if (d) setze([...liste, await fotoKlein(d)].slice(0, 6));
          }} />
        </label>
      )}
    </div>
  );
}
