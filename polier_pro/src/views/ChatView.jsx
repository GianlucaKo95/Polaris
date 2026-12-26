// Baustellen-Chat (Handy-App und Office): ersetzt die WhatsApp-Gruppe der
// Baustelle und bleibt mit der Baustelle in der Akte. Aus einer Nachricht
// wird mit einem Griff ein Mangel. Ohne Netz geschriebene Nachrichten gehen
// über den Ausgangskorb später raus (lib/offline.js).
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Send, ImagePlus, Mic, X, Reply, TriangleAlert, EyeOff, Bell, BellOff, CloudUpload, CircleCheckBig, Play, Pause, Trash2 } from "lucide-react";
import { nachrichtenLaden, nachrichtSenden, nachrichtAusblenden, chatAbonnieren, chatGruppieren, tagText, sortieren,
  alsGelesen, chatFoto, stummLaden, stummSetzen, pushAnstossen, audioFormat, sprachnachrichtHochladen, sprachnachrichtHolen, dauerText, imKanal } from "../lib/chat.js";
import { nuZugaengeLaden } from "../lib/nachunternehmer.js";
import { istWartend } from "../lib/offline.js";
import { istNativ } from "../lib/plattform.js";
import { abschriftAusAudio } from "../lib/nativ.js";

const LEITUNG = ["geschaeftsfuehrer", "bauleiter", "polier"];
const uhr = iso => (iso ? new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "");
const name = (n, ich) => (n.autor_id === ich ? "Du" : n.autor_name || "Unbekannt");

// Sprachnachricht aufnehmen (MediaRecorder). Im Browser läuft, wo möglich,
// die Spracherkennung mit und liefert eine Abschrift. In der installierten App
// teilen sich beide das Mikrofon nicht zuverlässig, dort ohne Abschrift.
const MAX_SEKUNDEN = 300;
function useAufnahme() {
  const [laeuft, setLaeuft] = useState(false);
  const [sekunden, setSekunden] = useState(0);
  const r = useRef({});
  const format = audioFormat();
  useEffect(() => () => stoppen(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function starten() {
    if (format === null || !navigator.mediaDevices?.getUserMedia) throw new Error("Dieses Gerät kann keine Sprachnachrichten aufnehmen.");
    const strom = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
      throw new Error("Kein Zugriff aufs Mikrofon. Bitte in den Einstellungen für Polaris erlauben.");
    });
    const rec = new MediaRecorder(strom, format ? { mimeType: format } : undefined);
    const teile = [];
    rec.ondataavailable = e => { if (e.data?.size) teile.push(e.data); };
    const start = Date.now();
    const takt = setInterval(() => {
      const s = (Date.now() - start) / 1000;
      setSekunden(s);
      if (s >= MAX_SEKUNDEN) fertig();
    }, 250);
    let abschrift = "";
    let er = null;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR && !istNativ()) {
      try {
        er = new SR(); er.lang = "de-DE"; er.continuous = true; er.interimResults = false;
        er.onresult = ev => { abschrift = [...ev.results].filter(x => x.isFinal).map(x => x[0].transcript).join(" ").trim(); };
        er.start();
      } catch { er = null; }
    }
    r.current = { strom, rec, teile, start, takt, er, getAbschrift: () => abschrift };
    rec.start(1000);
    setSekunden(0); setLaeuft(true);
  }

  function stoppen(verwerfen) {
    const { strom, rec, takt, er } = r.current;
    clearInterval(takt);
    try { er?.stop(); } catch { /* egal */ }
    if (verwerfen && rec && rec.state !== "inactive") { rec.ondataavailable = null; rec.onstop = null; try { rec.stop(); } catch { /* egal */ } }
    strom?.getTracks().forEach(t => t.stop());
    setLaeuft(false);
  }

  // Liefert { blob, dauer, abschrift } oder null bei weniger als einer Sekunde
  function fertig() {
    const { rec, teile, start, getAbschrift } = r.current;
    if (!rec) return Promise.resolve(null);
    return new Promise(ok => {
      rec.onstop = () => {
        const dauer = (Date.now() - start) / 1000;
        const blob = new Blob(teile, { type: rec.mimeType || format || "audio/mp4" });
        setTimeout(() => ok(dauer < 1 || !blob.size ? null : { blob, dauer: Math.round(dauer), abschrift: getAbschrift?.() || "" }), 300);
      };
      try { rec.stop(); } catch { ok(null); }
      stoppen(false);
    });
  }

  return { moeglich: format !== null && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia, laeuft, sekunden, starten, fertig, abbrechen: () => stoppen(true) };
}

function AudioNachricht({ audio, session, eigen }) {
  const [url, setUrl] = useState(null);
  const [spielt, setSpielt] = useState(false);
  const [pos, setPos] = useState(0);
  const [fehler, setFehler] = useState("");
  const el = useRef(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function umschalten(e) {
    e.stopPropagation();
    setFehler("");
    try {
      let u = url;
      if (!u) { u = URL.createObjectURL(await sprachnachrichtHolen(audio.pfad, session)); setUrl(u); }
      const a = el.current;
      if (a.src !== u) a.src = u;
      if (spielt) { a.pause(); return; }
      await a.play();
    } catch (err) { setFehler(err.message || "Abspielen nicht möglich"); }
  }
  const dauer = audio.dauer || 0;
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 200 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span role="button" tabIndex={0} onClick={umschalten} onKeyDown={e => { if (e.key === "Enter") umschalten(e); }}
          aria-label={spielt ? "Sprachnachricht anhalten" : "Sprachnachricht abspielen"}
          style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
            background: eigen ? "var(--surface)" : "var(--text)", color: eigen ? "var(--text)" : "var(--surface)" }}>
          {spielt ? <Pause size={18} strokeWidth={2} /> : <Play size={18} strokeWidth={2} style={{ marginLeft: 2 }} />}
        </span>
        <span style={{ flexGrow: 1, height: 4, borderRadius: 2, background: eigen ? "rgba(255,255,255,0.3)" : "var(--surface2)", position: "relative", overflow: "hidden" }}>
          <span style={{ position: "absolute", inset: 0, width: `${dauer ? Math.min(100, pos / dauer * 100) : 0}%`, background: eigen ? "var(--surface)" : "var(--text)" }} />
        </span>
        <span className="num" style={{ fontSize: 14, opacity: 0.8, flexShrink: 0 }}>{dauerText(spielt || pos ? pos : dauer)}</span>
      </span>
      {audio.abschrift && <span style={{ fontSize: 14, lineHeight: "20px", opacity: 0.85, fontStyle: "normal" }}>„{audio.abschrift}“</span>}
      {fehler && <span style={{ fontSize: 14, color: eigen ? "inherit" : "var(--red)" }}>{fehler}</span>}
      <audio ref={el} preload="none" onPlay={() => setSpielt(true)} onPause={() => setSpielt(false)}
        onEnded={() => { setSpielt(false); setPos(0); }} onTimeUpdate={e => setPos(e.currentTarget.currentTime)} style={{ display: "none" }} />
    </span>
  );
}

export function ChatView({ projekt, session, profil, rolle, firmaId, darfMangel = false, onMangelAnlegen, onAufgabeOeffnen, office = false }) {
  const ich = session?.user?.id;
  const [liste, setListe] = useState(null);
  const [fehler, setFehler] = useState("");
  const [text, setText] = useState("");
  const [fotos, setFotos] = useState([]);
  const [antwort, setAntwort] = useState(null);
  const [auswahl, setAuswahl] = useState(null);
  const [gross, setGross] = useState(null);
  const [sendet, setSendet] = useState(false);
  const [stumm, setStumm] = useState(false);
  const [kanal, setKanal] = useState(null);        // null = intern, sonst Nachunternehmer-Zugang
  const [kanaele, setKanaele] = useState([]);
  const kanalRef = useRef(null);
  kanalRef.current = kanal;
  const listeRef = useRef(null);
  const amEnde = useRef(true);
  const aufnahme = useAufnahme();

  const einfuegen = zeilen => setListe(l => {
    const m = new Map((l || []).map(n => [n.id, n]));
    for (const z of zeilen) if (imKanal({ ...m.get(z.id), ...z }, kanalRef.current)) m.set(z.id, { ...m.get(z.id), ...z });
    return sortieren([...m.values()]);
  });

  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    let ab = false;
    setListe(null); setFehler("");
    const laden = () => nachrichtenLaden(projekt.id, session, kanal).then(l => { if (!ab) { setListe(l); setFehler(""); } })
      .catch(e => { if (!ab) { setFehler(e.message); setListe(x => x || []); } });
    laden();
    stummLaden(projekt.id, session).then(s => { if (!ab) setStumm(s); }).catch(() => {});
    const weg = chatAbonnieren(projekt.id, session, z => einfuegen([z]));
    // Nach dem Übertragen offline geschriebener Nachrichten: echte IDs holen, Mitteilungen anstoßen
    const nachAbgleich = () => { laden(); pushAnstossen(session); };
    window.addEventListener("polaris-offline-uebertragen", nachAbgleich);
    const sichtbar = () => { if (document.visibilityState === "visible") laden(); };
    document.addEventListener("visibilitychange", sichtbar);
    return () => { ab = true; weg(); window.removeEventListener("polaris-offline-uebertragen", nachAbgleich); document.removeEventListener("visibilitychange", sichtbar); };
  }, [projekt?.id, session?.access_token, kanal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kanäle der Nachunternehmer dieser Baustelle
  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    nuZugaengeLaden(projekt.id, session).then(l => setKanaele(l.filter(z => z.aktiv))).catch(() => setKanaele([]));
  }, [projekt?.id, session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!liste) return;
    if (!kanal) alsGelesen(projekt.id, liste);
    const el = listeRef.current;
    if (el && amEnde.current) el.scrollTop = el.scrollHeight;
  }, [liste, projekt?.id]);

  const tage = useMemo(() => chatGruppieren(liste || []), [liste]);
  const nachId = useMemo(() => new Map((liste || []).map(n => [n.id, n])), [liste]);

  async function aufnahmeStarten() {
    setFehler("");
    try { await aufnahme.starten(); } catch (e) { setFehler(e.message); }
  }
  async function aufnahmeSenden() {
    const a = await aufnahme.fertig();
    if (!a) return;
    setSendet(true); setFehler("");
    try {
      // iPhone: Abschrift nach der Aufnahme auf dem Gerät (während der Aufnahme belegt sie das Mikrofon)
      if (!a.abschrift && istNativ()) a.abschrift = await abschriftAusAudio(a.blob, a.blob.type);
      const { pfad, typ } = await sprachnachrichtHochladen(a.blob, { firmaId: firmaId ?? profil?.firma_id, projektId: projekt.id }, session);
      const n = await nachrichtSenden({ projektId: projekt.id, text: "", audio: { pfad, typ, dauer: a.dauer, abschrift: a.abschrift || "" },
        antwortAuf: antwort?.id, autorName: [profil?.vorname, profil?.nachname].filter(Boolean).join(" "), kanal }, session);
      if (n) einfuegen([n]);
      setAntwort(null);
      amEnde.current = true;
    } catch (e) { setFehler(e.message); }
    finally { setSendet(false); }
  }

  async function senden() {
    const t = text.trim();
    if ((!t && !fotos.length) || sendet) return;
    setSendet(true); setFehler("");
    try {
      const n = await nachrichtSenden({ projektId: projekt.id, text: t, fotos, antwortAuf: antwort?.id, kanal,
        autorName: [profil?.vorname, profil?.nachname].filter(Boolean).join(" ") }, session);
      if (n) einfuegen([n]);
      setText(""); setFotos([]); setAntwort(null);
      amEnde.current = true;
    } catch (e) { setFehler(e.message); }
    finally { setSendet(false); }
  }

  async function fotosWaehlen(dateien) {
    const neu = [];
    for (const d of [...dateien].slice(0, 6)) neu.push(await chatFoto(d));
    setFotos(f => [...f, ...neu].slice(0, 6));
  }

  async function ausblenden(n) {
    setAuswahl(null);
    try { const z = await nachrichtAusblenden(n.id, session); einfuegen([z || { ...n, geloescht_am: new Date().toISOString() }]); }
    catch (e) { setFehler(e.message); }
  }

  async function alsMangel(n) {
    setAuswahl(null);
    try {
      const a = await onMangelAnlegen?.(n);
      if (a) einfuegen([{ ...n, aufgabe_id: a.id }]);
    } catch (e) { setFehler(e.message || "Mangel konnte nicht angelegt werden."); }
  }

  async function stummUmschalten() {
    try { await stummSetzen(projekt.id, !stumm, session); setStumm(!stumm); } catch (e) { setFehler(e.message); }
  }

  const darfAusblenden = n => n.autor_id === ich || LEITUNG.includes(rolle);
  const knopfRund = { width: 44, height: 44, borderRadius: 22, border: "none", background: "none", color: "var(--text2)",
    display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 };
  const aktion = { display: "inline-flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px", borderRadius: 18,
    border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 14, cursor: "pointer" };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: office ? 560 : 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 8px 16px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        <div style={{ flexGrow: 1, minWidth: 0, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          {kanal
            ? `Nur mit ${kanaele.find(z => z.id === kanal)?.name || "dem Nachunternehmer"}. Er liest und schreibt über seinen Link, interne Nachrichten sieht er nicht.`
            : `Intern: alle eigenen Leute, die ${projekt?.name || "diese Baustelle"} sehen. Nachunternehmer lesen hier nicht mit.`}
        </div>
        <button onClick={stummUmschalten} style={knopfRund} aria-pressed={stumm}
          aria-label={stumm ? "Mitteilungen für diesen Chat einschalten" : "Mitteilungen für diesen Chat stummschalten"}
          title={stumm ? "Stumm, keine Mitteilungen" : "Mitteilungen an"}>
          {stumm ? <BellOff size={20} strokeWidth={1.5} /> : <Bell size={20} strokeWidth={1.5} />}
        </button>
      </div>

      {kanaele.length > 0 && (
        <div role="tablist" aria-label="Kanal" style={{ display: "flex", gap: 8, padding: "8px 16px", overflowX: "auto", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          {[{ id: null, name: "Intern" }, ...kanaele].map(k => (
            <button key={k.id || "intern"} role="tab" aria-selected={kanal === k.id} onClick={() => { setKanal(k.id); setAntwort(null); setAuswahl(null); }}
              style={{ flexShrink: 0, minHeight: 36, padding: "0 16px", borderRadius: 18, fontFamily: "inherit", fontSize: 14, cursor: "pointer", whiteSpace: "nowrap",
                border: kanal === k.id ? "none" : "1px solid var(--border2)", background: kanal === k.id ? "var(--text)" : "var(--surface)", color: kanal === k.id ? "var(--surface)" : "var(--text)" }}>{k.name}</button>
          ))}
        </div>
      )}

      <div ref={listeRef} onScroll={e => { const el = e.currentTarget; amEnde.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        role="log" aria-live="polite" aria-label="Nachrichten"
        style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "8px 16px 16px", display: "flex", flexDirection: "column", gap: 4 }}>
        {liste === null && !fehler && <div style={{ color: "var(--text2)", fontSize: 14, padding: "16px 0" }}>Nachrichten werden geladen …</div>}
        {liste?.length === 0 && !fehler && (
          <div style={{ margin: "auto 0", textAlign: "center", color: "var(--text2)", fontSize: 14, lineHeight: "20px", padding: 24 }}>
            {kanal ? "Noch keine Nachrichten mit diesem Nachunternehmer. Was du hier schreibst, sieht er über seinen Link." : "Noch keine Nachrichten. Fotos, Absprachen und Fragen zur Baustelle gehören hierher statt in WhatsApp."}
          </div>
        )}
        {tage.map(tag => (
          <div key={tag.datum} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ alignSelf: "center", fontSize: 12, lineHeight: "16px", color: "var(--muted)", margin: "12px 0 4px" }}>{tagText(tag.datum)}</div>
            {tag.nachrichten.map(n => {
              const eigen = n.autor_id === ich;
              const wartet = istWartend(n.id);
              const bezug = n.antwort_auf ? nachId.get(n.antwort_auf) : null;
              const offen = auswahl === n.id;
              if (n.geloescht_am) {
                return <div key={n.id} style={{ alignSelf: eigen ? "flex-end" : "flex-start", fontSize: 14, color: "var(--muted)", padding: "8px 12px",
                  border: "1px dashed var(--border2)", borderRadius: 12, marginTop: n.folge ? 0 : 6 }}>Nachricht ausgeblendet</div>;
              }
              return (
                <div key={n.id} style={{ display: "flex", flexDirection: "column", alignItems: eigen ? "flex-end" : "flex-start", marginTop: n.folge ? 0 : 6 }}>
                  {!eigen && !n.folge && <div style={{ fontSize: 12, lineHeight: "16px", color: "var(--text2)", margin: "0 0 2px 12px" }}>{name(n, ich)}</div>}
                  <button onClick={() => setAuswahl(offen ? null : n.id)} aria-expanded={offen}
                    aria-label={`${name(n, ich)}, ${uhr(n.created_at)}: ${n.text || (n.audio ? `Sprachnachricht ${dauerText(n.audio.dauer)}` : n.fotos?.length ? `${n.fotos.length} Foto` : "")}`}
                    style={{ all: "unset", boxSizing: "border-box", maxWidth: "82%", cursor: "pointer", borderRadius: 16,
                      padding: n.fotos?.length && !n.text ? 4 : "8px 12px",
                      background: eigen ? "var(--text)" : "var(--surface)", color: eigen ? "var(--surface)" : "var(--text)",
                      border: eigen ? "none" : "1px solid var(--border)", overflowWrap: "anywhere" }}>
                    {bezug && (
                      <span style={{ display: "block", fontSize: 14, lineHeight: "18px", padding: "4px 8px", marginBottom: 8, borderRadius: 8,
                        borderLeft: `3px solid ${eigen ? "var(--surface)" : "var(--border2)"}`, opacity: 0.8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {name(bezug, ich)}: {bezug.geloescht_am ? "ausgeblendet" : bezug.text || (bezug.audio ? "Sprachnachricht" : "Foto")}
                      </span>
                    )}
                    {n.fotos?.length > 0 && (
                      <span style={{ display: "grid", gridTemplateColumns: n.fotos.length > 1 ? "1fr 1fr" : "1fr", gap: 4, marginBottom: n.text ? 6 : 0 }}>
                        {n.fotos.map((f, i) => (
                          <img key={i} src={f} alt={`Foto ${i + 1}`} onClick={e => { e.stopPropagation(); setGross(f); }}
                            style={{ width: "100%", maxWidth: 240, aspectRatio: n.fotos.length > 1 ? "1" : "auto", objectFit: "cover", borderRadius: 12, display: "block" }} />
                        ))}
                      </span>
                    )}
                    {n.audio?.pfad && <AudioNachricht audio={n.audio} session={session} eigen={eigen} />}
                    {n.text && <span style={{ display: "block", fontSize: 16, lineHeight: "22px", whiteSpace: "pre-wrap" }}>{n.text}</span>}
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, lineHeight: "16px", color: "var(--muted)", margin: "2px 8px 0" }}>
                    {wartet ? <><CloudUpload size={12} strokeWidth={1.5} /> Wird gesendet, sobald Netz da ist</> : uhr(n.created_at)}
                    {n.aufgabe_id && (
                      <button onClick={() => onAufgabeOeffnen?.(n.aufgabe_id)} style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text2)", minHeight: 24 }}>
                        <CircleCheckBig size={12} strokeWidth={1.5} /> Als Mangel erfasst
                      </button>
                    )}
                  </div>
                  {offen && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "8px 0 4px", justifyContent: eigen ? "flex-end" : "flex-start" }}>
                      <button style={aktion} onClick={() => { setAntwort(n); setAuswahl(null); }}><Reply size={16} strokeWidth={1.5} /> Antworten</button>
                      {darfMangel && !n.aufgabe_id && !wartet && <button style={aktion} onClick={() => alsMangel(n)}><TriangleAlert size={16} strokeWidth={1.5} /> Als Mangel</button>}
                      {darfAusblenden(n) && !wartet && <button style={aktion} onClick={() => ausblenden(n)}><EyeOff size={16} strokeWidth={1.5} /> Ausblenden</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {fehler && <div role="alert" style={{ margin: "0 16px 8px", padding: "8px 12px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}

      <div style={{ borderTop: "1px solid var(--border)", background: "var(--bg)", padding: "8px 8px", paddingBottom: office ? 8 : "max(8px, env(safe-area-inset-bottom))", flexShrink: 0 }}>
        {antwort && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 8px 8px", padding: "8px 8px 8px 12px", borderLeft: "3px solid var(--border2)", fontSize: 14, color: "var(--text2)" }}>
            <span style={{ flexGrow: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Antwort an {name(antwort, ich)}: {antwort.text || (antwort.audio ? "Sprachnachricht" : "Foto")}</span>
            <button onClick={() => setAntwort(null)} style={knopfRund} aria-label="Antwort verwerfen"><X size={18} strokeWidth={1.5} /></button>
          </div>
        )}
        {fotos.length > 0 && (
          <div style={{ display: "flex", gap: 8, margin: "0 8px 8px", overflowX: "auto" }}>
            {fotos.map((f, i) => (
              <div key={i} style={{ position: "relative", flexShrink: 0 }}>
                <img src={f} alt={`Foto ${i + 1}`} style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 8, display: "block" }} />
                <button onClick={() => setFotos(l => l.filter((_, j) => j !== i))} aria-label={`Foto ${i + 1} entfernen`}
                  style={{ position: "absolute", top: -10, right: -10, width: 44, height: 44, border: "none", background: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: 22, height: 22, borderRadius: 11, background: "var(--text)", color: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={14} strokeWidth={2} /></span>
                </button>
              </div>
            ))}
          </div>
        )}
        {aufnahme.laeuft ? (
          <div role="status" aria-live="polite" style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44 }}>
            <button onClick={aufnahme.abbrechen} style={knopfRund} aria-label="Aufnahme verwerfen"><Trash2 size={20} strokeWidth={1.5} /></button>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: "var(--red)", flexShrink: 0 }} />
            <span className="num" style={{ fontSize: 16, flexGrow: 1 }}>{dauerText(aufnahme.sekunden)} <span style={{ color: "var(--text2)", fontSize: 14 }}>Aufnahme läuft</span></span>
            <button onClick={aufnahmeSenden} aria-label="Sprachnachricht senden"
              style={{ ...knopfRund, background: "var(--text)", color: "var(--surface)" }}><Send size={20} strokeWidth={1.5} /></button>
          </div>
        ) : (
        <div style={{ display: "flex", alignItems: "flex-end", gap: 4 }}>
          <label style={{ ...knopfRund }} aria-label="Foto hinzufügen" title="Foto hinzufügen">
            <ImagePlus size={22} strokeWidth={1.5} />
            <input type="file" accept="image/*" multiple hidden onChange={e => { fotosWaehlen(e.target.files || []); e.target.value = ""; }} />
          </label>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={1} placeholder="Nachricht"
            aria-label="Nachricht schreiben"
            onKeyDown={e => { if (office && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); senden(); } }}
            style={{ flex: "1 1 auto", minWidth: 0, resize: "none", maxHeight: 120, minHeight: 44, boxSizing: "border-box", padding: "12px 16px",
              borderRadius: 22, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, lineHeight: "20px" }}
            onInput={e => { e.currentTarget.style.height = "auto"; e.currentTarget.style.height = `${Math.min(120, e.currentTarget.scrollHeight)}px`; }} />
          {aufnahme.moeglich && !kanal && !text.trim() && !fotos.length ? (
            <button onClick={aufnahmeStarten} disabled={sendet} aria-label="Sprachnachricht aufnehmen" title="Sprachnachricht aufnehmen"
              style={{ ...knopfRund, color: "var(--text2)" }}>
              <Mic size={22} strokeWidth={1.5} />
            </button>
          ) : (
            <button onClick={senden} disabled={sendet || (!text.trim() && !fotos.length)} aria-label="Senden"
              style={{ ...knopfRund, background: "var(--text)", color: "var(--surface)", opacity: sendet ? 0.6 : 1 }}>
              <Send size={20} strokeWidth={1.5} />
            </button>
          )}
        </div>
        )}
      </div>

      {gross && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Foto" onClick={() => setGross(null)}
          style={{ position: "fixed", inset: 0, zIndex: 950, background: "rgba(0,0,0,0.92)", display: "flex", alignItems: "center", justifyContent: "center",
            paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
          <img src={gross} alt="Foto groß" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          <button onClick={() => setGross(null)} aria-label="Schließen"
            style={{ position: "absolute", top: "calc(8px + env(safe-area-inset-top))", right: 8, width: 44, height: 44, borderRadius: 22, border: "none",
              background: "rgba(255,255,255,0.15)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <X size={24} strokeWidth={1.5} />
          </button>
        </div>, document.body)}
    </div>
  );
}
