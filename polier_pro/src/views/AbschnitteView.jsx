import { useCallback, useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { supabaseSpeicher } from "../lib/kalk/speicherSupabase.js";
import { lokalSpeicher } from "../lib/kalk/speicherLokal.js";
import { satzPruefen, abrechnungsKontext, meldungAuswerten, meldungUebernehmen, MELDUNG_STATUS_LABEL } from "../lib/kalk/abschnittsmeldung.js";

// Abschnitt fertig melden (Baustelle) und im Büro übernehmen.
// Polier und Vorarbeiter melden einen Satz wie "S–T / 13–15 Abdichtung fertig".
// Die Mengen rechnet erst das Büro: GF, Admin und Bauleiter prüfen die
// Meldung hier oder in der Abrechnung und übernehmen sie ins Aufmaß.

const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const feld = { boxSizing: "border-box", width: "100%", height: 40, padding: "0 10px", background: "var(--surface)", color: "var(--text)",
  border: "1px solid var(--border2)", borderRadius: 8, fontFamily: "inherit", fontSize: 15 };
const knopf = (haupt = false) => ({ height: 40, padding: "0 14px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, whiteSpace: "nowrap", fontWeight: haupt ? 500 : 400,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
const titel = { fontSize: 13, color: "var(--text2)", margin: "20px 0 8px" };
const STATUS_FARBE = { offen: "var(--akzent, #b45309)", uebernommen: "var(--green)", abgelehnt: "var(--red)" };
const BUERO = ["administrator", "geschaeftsfuehrer", "bauleiter"];
const mengeFmt = n => (Number(n) || 0).toLocaleString("de-DE", { maximumFractionDigits: 3 });
const datumDe = s => s ? new Date(s).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–";

export function AbschnitteView({ projekt, rolle, session, firmaId, speicherVorgabe = null }) {
  const speicher = useMemo(() => speicherVorgabe
    || (session?.access_token && firmaId ? supabaseSpeicher({ session, firmaId }) : lokalSpeicher({ speicher: typeof localStorage !== "undefined" ? localStorage : null })),
  [speicherVorgabe, session?.access_token, firmaId]); // eslint-disable-line react-hooks/exhaustive-deps
  const buero = BUERO.includes(rolle);

  const [plan, setPlan] = useState(undefined);      // undefined = lädt, null = kein Plan
  const [meldungen, setMeldungen] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [info, setInfo] = useState(null);
  const [satz, setSatz] = useState("");
  const [notiz, setNotiz] = useState("");
  const [sendet, setSendet] = useState(false);
  const [offen, setOffen] = useState(null);         // Meldung in Prüfung (Büro)
  const [ctx, setCtx] = useState(null);
  const [ab, setAb] = useState(() => new Set());

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const p = await speicher.abschnittAchsen(projekt.id);
      setPlan(p || null);
      if (p) setMeldungen(await speicher.abschnittsmeldungenLaden(p.kalk_projekt_id));
    } catch (e) {
      setPlan(null);
      setFehler(e.nutzerText || e.message);
    }
  }, [speicher, projekt.id]);
  useEffect(() => { laden(); }, [laden]);

  const pruefung = useMemo(() => satzPruefen(plan?.achsen, satz), [plan, satz]);
  const achsenText = useMemo(() => {
    if (!plan?.achsen?.length) return "";
    const g = { buchstaben: [], zahlen: [] };
    for (const a of plan.achsen) (/^\d/.test(a.tag) ? g.zahlen : g.buchstaben).push(a.tag);
    return [g.buchstaben, g.zahlen].filter(l => l.length).map(l => `${l[0]} bis ${l.at(-1)}`).join(" · ");
  }, [plan]);

  const melden = async () => {
    if (!pruefung.ok || sendet) return;
    setSendet(true); setFehler(null); setInfo(null);
    try {
      await speicher.abschnittMelden(projekt.id, satz.trim(), notiz.trim());
      setSatz(""); setNotiz("");
      setInfo(buero ? "Gemeldet. Du kannst die Meldung unten gleich übernehmen." : "Gemeldet. Das Büro prüft die Mengen und übernimmt sie in die Abrechnung.");
      await laden();
    } catch (e) { setFehler(e.nutzerText || e.message); }
    setSendet(false);
  };

  const pruefen = async m => {
    if (offen?.id === m.id) { setOffen(null); return; }
    setOffen(m); setAb(new Set()); setFehler(null);
    if (!ctx) {
      try {
        const kp = (await speicher.projekteLaden()).find(p => p.id === plan.kalk_projekt_id);
        if (!kp) throw Object.assign(new Error("x"), { nutzerText: "Auf die Kalkulation dieser Baustelle hast du keinen Zugriff." });
        const c = await abrechnungsKontext(speicher, kp);
        if (!c) throw Object.assign(new Error("x"), { nutzerText: "Es gibt noch keinen Auftragsstand. Erst in der Kalkulation den Auftrag anlegen." });
        setCtx(c);
      } catch (e) { setFehler(e.nutzerText || e.message); setOffen(null); }
    }
  };
  const ergebnis = useMemo(() => (offen && ctx ? meldungAuswerten(ctx, offen.satz) : null), [offen, ctx]);

  const uebernehmen = async () => {
    setSendet(true); setFehler(null);
    try {
      const neu = await meldungUebernehmen(speicher, ctx, offen, { abgewaehlt: ab });
      setInfo(`${neu.length} ${neu.length === 1 ? "Aufmaßzeile" : "Aufmaßzeilen"} für ${ergebnis.bereich} angelegt.`);
      setOffen(null); setCtx(null);
      await laden();
    } catch (e) { setFehler(e.nutzerText || e.message); }
    setSendet(false);
  };
  const ablehnen = async m => {
    const grund = window.prompt("Warum wird die Meldung abgelehnt?", "");
    if (grund == null) return;
    try {
      await speicher.abschnittsmeldungAendern(m.id, { status: "abgelehnt", antwort: grund.trim() });
      setOffen(null);
      await laden();
    } catch (e) { setFehler(e.nutzerText || e.message); }
  };

  if (plan === undefined) return <div style={{ padding: 20, color: "var(--text2)" }}>Lädt …</div>;

  return (
    <div style={{ padding: "16px 14px 100px" }}>
      <div style={{ fontSize: 18, fontWeight: 500 }}>Abschnitt fertig melden</div>
      {fehler && <div role="alert" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
      {info && <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--surface2)", fontSize: 14 }}>{info}</div>}

      {!plan ? (
        <div style={{ marginTop: 12, color: "var(--text2)", fontSize: 14, lineHeight: 1.5 }}>
          Für diese Baustelle ist noch kein Plan mit Achsen hinterlegt. Das Büro richtet ihn in der Kalkulation unter Abrechnung › Abschnitte ein.
        </div>
      ) : <>
        <div style={{ marginTop: 6, fontSize: 13, color: "var(--text2)" }}>Achsen im Plan: <span style={zahl}>{achsenText}</span></div>
        <label style={{ display: "block", fontSize: 13, color: "var(--text2)", margin: "16px 0 4px" }} htmlFor="abschnitt-satz">Was ist fertig?</label>
        <input id="abschnitt-satz" value={satz} onChange={e => setSatz(e.target.value)} placeholder="z. B. S–T / 13–15 Abdichtung fertig" style={feld} autoComplete="off" />
        <div style={{ minHeight: 20, marginTop: 4, fontSize: 13 }}>
          {satz.trim() && (pruefung.ok
            ? <span style={{ color: "var(--green)" }}>Erkannt: Achsen {pruefung.bereich}{pruefung.anteil < 1 ? ` · zu ${Math.round(pruefung.anteil * 100)} %` : ""}{pruefung.nur?.length ? ` · nur ${pruefung.nur.join(", ")}` : ""}{pruefung.ohne?.length ? ` · ohne ${pruefung.ohne.join(", ")}` : ""}</span>
            : <span style={{ color: "var(--red)" }}>{pruefung.fehler[0] || "Achsen nicht erkannt"}</span>)}
        </div>
        <label style={{ display: "block", fontSize: 13, color: "var(--text2)", margin: "8px 0 4px" }} htmlFor="abschnitt-notiz">Notiz (optional)</label>
        <input id="abschnitt-notiz" value={notiz} onChange={e => setNotiz(e.target.value)} placeholder="z. B. Attika noch offen" style={feld} />
        <button onClick={melden} disabled={!pruefung.ok || sendet} style={{ ...knopf(true), width: "100%", marginTop: 12, opacity: !pruefung.ok || sendet ? 0.5 : 1 }}>
          {sendet ? "Sendet …" : "Abschnitt melden"}
        </button>

        <div style={titel}>{buero ? "Meldungen dieser Baustelle" : "Meine Meldungen"}</div>
        {!meldungen.length && <div style={{ fontSize: 14, color: "var(--muted)" }}>Noch keine Meldungen.</div>}
        {meldungen.map(m => (
          <div key={m.id} style={{ borderTop: "1px solid var(--border)", padding: "10px 0" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 3, background: STATUS_FARBE[m.status], flexShrink: 0, alignSelf: "center" }} />
              <span style={{ flex: 1, fontSize: 15 }}>{m.satz}</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{MELDUNG_STATUS_LABEL[m.status] || m.status}</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginLeft: 14, marginTop: 2 }}>
              <span style={zahl}>{datumDe(m.gemeldet_am)}</span>{buero && m.gemeldet_name ? ` · ${m.gemeldet_name}` : ""}{m.notiz ? ` · ${m.notiz}` : ""}
            </div>
            {m.antwort && m.status !== "offen" && <div style={{ fontSize: 13, color: "var(--text2)", marginLeft: 14, marginTop: 2 }}>Büro: {m.antwort}</div>}
            {buero && m.status === "offen" && <div style={{ display: "flex", gap: 8, marginLeft: 14, marginTop: 8 }}>
              <button onClick={() => pruefen(m)} style={knopf(offen?.id === m.id)}>{offen?.id === m.id ? "Prüfung schließen" : "Mengen prüfen"}</button>
              <button onClick={() => ablehnen(m)} style={{ ...knopf(), border: "none", color: "var(--text2)" }}>Ablehnen</button>
            </div>}
            {offen?.id === m.id && (!ergebnis ? <div style={{ marginLeft: 14, marginTop: 8, fontSize: 13, color: "var(--text2)" }}>Lädt Auftrag und Aufmaß …</div> : (
              <div style={{ marginLeft: 14, marginTop: 10 }}>
                {ergebnis.fehler?.map(f => <div key={f} style={{ fontSize: 13, color: "var(--red)" }}>{f}</div>)}
                {ergebnis.hinweise?.length > 0 && <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 6 }}>{ergebnis.hinweise.join(" ")}</div>}
                {ergebnis.zeilen?.map(z => (
                  <label key={z.key} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 14, opacity: ab.has(z.key) ? 0.45 : 1 }}>
                    <input type="checkbox" checked={!ab.has(z.key)} onChange={e => setAb(s => { const n = new Set(s); e.target.checked ? n.delete(z.key) : n.add(z.key); return n; })} />
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span style={{ ...zahl, color: "var(--muted)" }}>{z.oz}</span> {z.kurztext}</span>
                    <span style={{ ...zahl, whiteSpace: "nowrap" }}>{mengeFmt(z.menge)} {z.einheit}</span>
                  </label>))}
                {ergebnis.zeilen?.some(z => !ab.has(z.key)) && <>
                  <div style={{ fontSize: 12, color: "var(--muted)", margin: "6px 0 10px" }}>Mengen nachträglich anpassen geht in der Webansicht unter Abrechnung › Abschnitte.</div>
                  <button onClick={uebernehmen} disabled={sendet} style={{ ...knopf(true), width: "100%" }}><Check size={16} strokeWidth={1.5} /> Ins Aufmaß übernehmen</button>
                </>}
              </div>))}
          </div>))}
      </>}
    </div>
  );
}
