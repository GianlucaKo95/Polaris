import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { sbClientMitToken } from "../lib/supabase.js";
import {
  montag, plusTage, wochen, kolonnenRessourcen, geraeteRessourcen, kolonnenKonflikt, geraetKonflikt, abwesenheitenNormalisieren,
} from "../lib/planung.js";
import {
  TAGE, ALLE, maske, hatTag, tageText, eintraege, eintragAmTag, auswahlAusBereich, zuweisenTage, laeufe, auslastung, kolonnenTageJeBaustelle,
  bedarfAusTerminplaenen, abgleich, nuZeilen, feldVon,
} from "../lib/disposition.js";

// Plantafel (Disposition): Kolonnen und Geräte als Zeilen, Arbeitstage als
// Spalten (je Kalenderwoche Mo–Fr). Zuweisen per Klick (ganze Woche) oder per
// Ziehen über Tage. Darunter Nachunternehmer und Bedarf je Baustelle aus den
// Terminplänen der Kalkulation, Auslastung je Woche. Logik: lib/planung.js,
// lib/disposition.js; tagesgenau ab supabase-disposition.sql.

const heuteIso = () => new Date().toLocaleDateString("sv-SE");
const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const SPALTEN = 10;
const kz = n => (Math.round(n * 10) / 10).toLocaleString("de-DE", { maximumFractionDigits: 1 });
const knopf = { height: 32, padding: "0 12px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer", display: "inline-flex",
  alignItems: "center", gap: 8, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)" };
const datumKurz = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.`;

export function PlanungView({ session, firmaId = null, projekte = [], geraete = [], plan, darfPlanen = false, kalkSpeicher = null }) {
  const heute = heuteIso();
  const [start, setStart] = useState(() => plusTage(montag(heuteIso()), -7));
  const [kolonnenAlle, setKolonnenAlle] = useState([]);
  const [abwesenheiten, setAbwesenheiten] = useState([]);
  const [kalkProjekte, setKalkProjekte] = useState([]);
  const [menue, setMenue] = useState(null);      // { ressource, auswahl, ganzeWoche, woche, x, y }
  const [dauer, setDauer] = useState(1);
  const [zug, setZug] = useState(null);           // { r, a, b } beim Ziehen
  const [ladeFehler, setLadeFehler] = useState(null);
  const [arbeitet, setArbeitet] = useState(false);
  const rahmen = useRef(null);
  const { zeilen: planZeilen, speichern, loeschen, fehler } = plan;

  // Kolonnen aller Baustellen und Abwesenheiten laden (Demo: Kolonnen aus den Baustellen)
  useEffect(() => {
    const ids = projekte.map(p => p.id);
    if (!session?.access_token) {
      let demo = [];
      try { demo = JSON.parse(localStorage.getItem("polaris.kolonnen.demo") || "[]"); } catch { /* leer */ }
      setKolonnenAlle([...projekte.flatMap(p => p.kolonnen || []), ...demo]);
      try { setAbwesenheiten(JSON.parse(localStorage.getItem("polaris.abwesenheiten.demo") || "[]")); } catch { setAbwesenheiten([]); }
      return;
    }
    if (!ids.length) return;
    const c = sbClientMitToken(session);
    Promise.all([
      c.from("kolonnen").select("name,vorarbeiter,mitarbeiter,projekt_id").in("projekt_id", ids),
      c.from("abwesenheiten").select("von_datum,bis_datum,typ,status,mitarbeiter:profile!abwesenheiten_profile_id_fkey(vorname,nachname)")
        .gte("bis_datum", plusTage(montag(heuteIso()), -14)),
    ]).then(([k, a]) => {
      if (k.error) setLadeFehler(k.error.message);
      setKolonnenAlle(k.data || []);
      setAbwesenheiten(a.data || []); // ohne Leserecht (z. B. Bauleiter je nach RLS) einfach keine Abwesenheitshinweise
    });
  }, [session?.access_token, projekte.length]);

  // Terminpläne der Kalkulationsprojekte (Bedarf, Nachunternehmer)
  useEffect(() => {
    let aus = false;
    (async () => {
      try {
        let sp = kalkSpeicher;
        if (!sp) {
          if (session?.access_token && firmaId) { const { supabaseSpeicher } = await import("../lib/kalk/speicherSupabase.js"); sp = supabaseSpeicher({ session, firmaId }); }
          else { const { lokalSpeicher } = await import("../lib/kalk/speicherLokal.js"); sp = lokalSpeicher({ speicher: typeof localStorage !== "undefined" ? localStorage : null }); }
        }
        const p = await sp.projekteLaden();
        if (!aus) setKalkProjekte(p.filter(x => x.projekt_id != null && x.controlling?.terminplan?.vorgaenge?.length));
      } catch { if (!aus) setKalkProjekte([]); }   // ohne Kalkulation einfach ohne Bedarf
    })();
    return () => { aus = true; };
  }, [session?.access_token, firmaId, kalkSpeicher]);

  useEffect(() => {
    if (!menue) return;
    const zu = e => { if (e.key === "Escape") setMenue(null); };
    const klick = e => { if (!e.target.closest?.("[data-planmenue]")) setMenue(null); };
    document.addEventListener("keydown", zu); document.addEventListener("mousedown", klick);
    return () => { document.removeEventListener("keydown", zu); document.removeEventListener("mousedown", klick); };
  }, [menue]);

  const ws = useMemo(() => wochen(start, SPALTEN), [start]);
  const kolonnen = useMemo(() => kolonnenRessourcen(kolonnenAlle), [kolonnenAlle]);
  const geraeteR = useMemo(() => geraeteRessourcen(geraete), [geraete]);
  const abw = useMemo(() => abwesenheitenNormalisieren(abwesenheiten), [abwesenheiten]);
  const bedarf = useMemo(() => bedarfAusTerminplaenen(kalkProjekte, { von: ws[0].montag, bis: plusTage(ws.at(-1).montag, 4) }), [kalkProjekte, ws]);
  const nus = useMemo(() => nuZeilen(bedarf), [bedarf]);
  const aktiveProjekte = projekte.filter(p => !p.archiviert);
  const projekt = id => projekte.find(p => String(p.id) === String(id));
  const heuteMontag = montag(heute);
  const heuteFeld = feldVon(ws, heute);
  const bedarfsBaustellen = aktiveProjekte.filter(p => bedarf.baustellen.has(p.id) || bedarf.baustellen.has(String(p.id)) || bedarf.baustellen.has(Number(p.id)));
  const bedarfVon = (p, w) => abgleich(bedarf, planZeilen, geraete, [...bedarf.baustellen.keys()].find(k => String(k) === String(p.id)), w.montag);

  // Konflikte je Ressource und Woche (Abwesenheit, Prüffrist, Werkstatt, anderer Standort)
  const konfliktFuer = (r, w) => {
    const z = eintraege(planZeilen, r.schluessel, w.montag);
    if (!z.length) return null;
    if (r.art === "kolonne") { const k = kolonnenKonflikt(r, w, abw); return k ? [k] : null; }
    const k = z.flatMap(e => geraetKonflikt(r, w, e.projekt_id, heute) || []);
    return k.length ? k : null;
  };

  const hinweise = [];
  for (const r of [...kolonnen, ...geraeteR]) for (const w of ws) {
    if (w.freitag < heute) continue;
    const k = konfliktFuer(r, w);
    if (k) for (const x of k) hinweise.push({ w, wer: r.name, wo: projekt(eintraege(planZeilen, r.schluessel, w.montag)[0]?.projekt_id)?.name, ...x });
  }
  for (const p of bedarfsBaustellen) for (const w of ws) {
    if (w.freitag < heute) continue;
    const a = bedarfVon(p, w);
    if (a.fehlt > 0) hinweise.push({ w, wer: p.name, text: `${kz(a.fehlt)} Kolonnentage fehlen (Bedarf ${kz(a.bedarf)}, eingeteilt ${kz(a.geplant)})`, schwer: a.geplant === 0, bedarf: true });
    for (const g of a.geraeteFehlen) hinweise.push({ w, wer: p.name, text: `${g.name} fehlt ${tageText(g.tage)}`, schwer: true, bedarf: true });
  }
  for (const n of nus) for (const u of n.ueberschneidungen) {
    if (u.bis < heute) continue;
    const w = ws.find(x => x.montag === montag(u.von < ws[0].montag ? ws[0].montag : u.von)) || ws[0];
    hinweise.push({ w, wer: n.name, text: `gleichzeitig auf ${u.a.projekt} und ${u.b.projekt} (${datumKurz(u.von)}–${datumKurz(u.bis)})`, schwer: false });
  }
  hinweise.sort((a, b) => a.w.montag.localeCompare(b.w.montag) || (b.schwer - a.schwer));

  // ── Zuweisen ──
  const menueOeffnen = (r, auswahl, el, { ganzeWoche = false, woche = null } = {}) => {
    const a = el.getBoundingClientRect(), o = rahmen.current.getBoundingClientRect();
    setDauer(1);
    setMenue({ ressource: r, auswahl, ganzeWoche, woche, x: Math.min(a.left - o.left, o.width - 288), y: a.bottom - o.top + 4 });
  };
  const auswahlText = m => {
    if (m.ganzeWoche) return `KW ${m.woche.kw}${dauer > 1 ? ` – KW ${wochen(m.woche.montag, dauer).at(-1).kw}` : ""} · ${tageText(m.auswahl[0].tage)}`;
    const erst = m.auswahl[0], letzt = m.auswahl.at(-1);
    const wv = ws.find(w => w.montag === erst.montag), wb = ws.find(w => w.montag === letzt.montag);
    const tv = TAGE[[0, 1, 2, 3, 4].find(i => hatTag(erst.tage, i))], tb = TAGE[[4, 3, 2, 1, 0].find(i => hatTag(letzt.tage, i))];
    return wv === wb ? `KW ${wv.kw} · ${tageText(erst.tage)}` : `KW ${wv.kw} ${tv} – KW ${wb.kw} ${tb}`;
  };
  async function waehlen(projektId) {
    const m = menue;
    const auswahl = m.ganzeWoche
      ? Array.from({ length: projektId == null ? 1 : dauer }, (_, i) => ({ montag: plusTage(m.woche.montag, i * 7), tage: m.auswahl[0].tage }))
      : m.auswahl;
    const { loeschen: l, kuerzen: k, speichern: s } = zuweisenTage(planZeilen, m.ressource, projektId, auswahl);
    setMenue(null); setArbeitet(true);
    try {
      for (const id of l) await loeschen(id);
      for (const z of k) await speichern(z);
      for (const z of s) await speichern(z);
    } finally { setArbeitet(false); }
  }
  const tagUmschalten = i => setMenue(m => ({ ...m, auswahl: [{ ...m.auswahl[0], tage: m.auswahl[0].tage ^ (1 << i) }] }));

  // Ziehen über Tagesfelder einer Zeile
  useEffect(() => {
    if (!zug) return;
    const los = e => {
      const el = document.querySelector(`[data-feld="${zug.r.schluessel}:${zug.b}"]`) || e.target;
      const r = zug.r, a = zug.a, b = zug.b;
      setZug(null);
      if (a === b) {
        const w = ws[Math.floor(a / 5)];
        const frei = ALLE & ~eintraege(planZeilen, r.schluessel, w.montag).reduce((m, z) => m | maske(z), 0);
        menueOeffnen(r, [{ montag: w.montag, tage: frei || ALLE }], el, { ganzeWoche: true, woche: w });
      } else menueOeffnen(r, auswahlAusBereich(ws, a, b), el);
    };
    document.addEventListener("pointerup", los);
    return () => document.removeEventListener("pointerup", los);
  }, [zug]); // eslint-disable-line react-hooks/exhaustive-deps

  const feldErlaubt = s => darfPlanen && plusTage(ws[Math.floor(s / 5)].montag, s % 5) >= heute;   // Vergangenes bleibt, wie es war

  // ── Darstellung ──
  const grid = { display: "grid", gridTemplateColumns: `220px repeat(${SPALTEN * 5}, minmax(17px, 1fr))` };
  let zeileNr = 2;
  const kopfZelle = (inhalt, z, extra = {}) => (
    <div style={{ gridRow: z, gridColumn: 1, padding: "8px 12px 8px 16px", borderTop: "1px solid var(--border)", minWidth: 0, position: "sticky", left: 0, background: "var(--surface)", zIndex: 3, ...extra }}>{inhalt}</div>
  );
  const ressourceKopf = r => <>
    <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      {r.art === "geraet" && r.inventarnr && <span style={{ ...zahl, fontSize: 13, color: "var(--muted)", marginRight: 8 }}>{r.inventarnr}</span>}{r.name}
    </div>
    <div style={{ fontSize: 12, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      {r.art === "kolonne" ? `${r.mitarbeiter.length} Personen${r.vorarbeiter ? ` · ${r.vorarbeiter}` : ""}`
        : [r.geraet.kategorie, r.geraet.status === "einsatz" ? `steht auf ${projekt(r.geraet.projekt_id)?.name || "Baustelle"}` : r.geraet.status === "werkstatt" ? "Werkstatt" : "Bauhof"].filter(Boolean).join(" · ")}
    </div>
  </>;

  const balkenStil = (farbe, z, anfang, ende, extra = {}) => ({
    gridRow: z, gridColumn: `${anfang + 2} / ${ende + 3}`, alignSelf: "stretch", margin: "8px 2px 4px 4px", display: "flex", alignItems: "center", padding: "0 8px 0 8px",
    borderRadius: 4, fontSize: 12, pointerEvents: "none", zIndex: 1, minWidth: 0, overflow: "hidden",
    background: `color-mix(in srgb, ${farbe} 16%, var(--surface))`, boxShadow: `inset 3px 0 0 ${farbe}`, color: "var(--text)", ...extra,
  });

  const ressourceZeile = r => {
    const z = ++zeileNr;
    const felder = [];
    ws.forEach((w, wi) => {
      const vorbei = w.freitag < heute;
      const k = konfliktFuer(r, w);
      for (let i = 0; i < 5; i++) {
        const s = wi * 5 + i, e = eintragAmTag(planZeilen, r.schluessel, w.montag, i);
        const gewaehlt = zug && zug.r.schluessel === r.schluessel && s >= Math.min(zug.a, zug.b) && s <= Math.max(zug.a, zug.b);
        const imMenue = menue && menue.ressource.schluessel === r.schluessel && menue.auswahl.some(x => x.montag === w.montag && hatTag(x.tage, i));
        const erlaubt = feldErlaubt(s) && !arbeitet;
        felder.push(
          <div key={r.schluessel + s} data-feld={`${r.schluessel}:${s}`} role={erlaubt ? "button" : undefined} tabIndex={erlaubt && i === 0 ? 0 : -1}
            aria-label={`${r.name}, KW ${w.kw} ${TAGE[i]}: ${e ? projekt(e.projekt_id)?.name || "Baustelle" : "frei"}`}
            title={[e && projekt(e.projekt_id)?.name, i === 4 && k ? k.map(x => x.text).join(" · ") : null].filter(Boolean).join(" · ") || (erlaubt ? "Klicken: ganze Woche, Ziehen: einzelne Tage" : "")}
            onPointerDown={erlaubt ? ev => { ev.preventDefault(); setZug({ r, a: s, b: s }); } : undefined}
            onPointerEnter={zug && zug.r.schluessel === r.schluessel && erlaubt ? () => setZug(x => ({ ...x, b: s })) : undefined}
            onKeyDown={erlaubt ? ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); const fr = ALLE & ~eintraege(planZeilen, r.schluessel, w.montag).reduce((m, x) => m | maske(x), 0); menueOeffnen(r, [{ montag: w.montag, tage: fr || ALLE }], ev.currentTarget, { ganzeWoche: true, woche: w }); } } : undefined}
            className={erlaubt ? "plan-zelle" : undefined}
            style={{ gridRow: z, gridColumn: s + 2, position: "relative", height: 48, borderTop: "1px solid var(--border)", borderLeft: i === 0 ? "1px solid var(--border)" : "1px dotted color-mix(in srgb, var(--border) 60%, transparent)",
              background: gewaehlt || imMenue ? "color-mix(in srgb, var(--akzent) 22%, var(--surface))" : w.montag === heuteMontag ? "color-mix(in srgb, var(--text) 3%, var(--surface))" : "var(--surface)",
              cursor: erlaubt ? "pointer" : "default", opacity: vorbei ? 0.55 : 1, touchAction: "none", userSelect: "none" }}>
            {i === 4 && k && <span aria-hidden="true" style={{ position: "absolute", top: 5, right: 4, width: 6, height: 6, borderRadius: 3, zIndex: 2, background: k.some(x => x.schwer) ? "var(--red)" : "var(--akzent)" }} />}
          </div>
        );
      }
    });
    const balken = laeufe(planZeilen, r.schluessel, ws).map(l => {
      const p = projekt(l.projekt_id);
      return <span key={r.schluessel + "b" + l.anfang} aria-hidden="true" style={balkenStil(p?.farbe || "var(--muted)", z, l.anfang, l.ende)}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p?.name || "Baustelle"}</span></span>;
    });
    return [<div key={"k" + r.schluessel} style={{ display: "contents" }}>{kopfZelle(ressourceKopf(r), z)}</div>, ...felder, ...balken];
  };

  const leerFelder = (z, key, hinter = null, hoehe = 40) => ws.flatMap((w, wi) => Array.from({ length: 5 }, (_, i) => (
    <div key={key + wi * 5 + i} style={{ gridRow: z, gridColumn: wi * 5 + i + 2, borderTop: "1px solid var(--border)", borderLeft: i === 0 ? "1px solid var(--border)" : "none",
      background: w.montag === heuteMontag ? "color-mix(in srgb, var(--text) 3%, var(--surface))" : hinter || "var(--surface)", minHeight: hoehe }} />
  )));

  const nuZeile = n => {
    const z = ++zeileNr;
    const ueber = n.ueberschneidungen.filter(u => u.bis >= ws[0].montag);
    // Überschneidende Einsätze untereinander (Spuren)
    const spurEnde = [], spur = new Map();
    for (const e of n.einsaetze) {
      let i = spurEnde.findIndex(ende => ende < e.von);
      if (i < 0) { i = spurEnde.length; spurEnde.push(e.bis); } else spurEnde[i] = e.bis;
      spur.set(e, i);
    }
    const spuren = Math.max(1, spurEnde.length);
    return [
      <div key={"nk" + n.name} style={{ display: "contents" }}>{kopfZelle(<>
        <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.name}</div>
        <div style={{ fontSize: 12, color: ueber.length ? "var(--red)" : "var(--muted)" }}>{ueber.length ? "gleichzeitig auf mehreren Baustellen" : `${n.einsaetze.length} ${n.einsaetze.length === 1 ? "Einsatz" : "Einsätze"} laut Terminplan`}</div>
      </>, z)}</div>,
      ...leerFelder(z, "nf" + n.name, null, spuren * 26 + 14),
      ...n.einsaetze.map((e, i) => {
        const a = feldVon(ws, e.von), b = feldVon(ws, e.bis, { bis: true });
        if (a == null || b == null || b < a) return null;
        const p = projekt(e.baustelle_id);
        const konflikt = ueber.some(u => u.a === e || u.b === e);
        return <span key={"nb" + n.name + i} title={`${e.projekt}: ${e.vorgang}, ${datumKurz(e.von)}–${datumKurz(e.bis)}`} style={balkenStil(p?.farbe || "var(--muted)", z, a, b,
          { alignSelf: "start", height: 22, margin: `${7 + spur.get(e) * 26}px 2px 0 3px`, outline: konflikt ? "2px solid var(--red)" : "none", outlineOffset: -2, pointerEvents: "auto" })}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p?.name || e.projekt} · {e.vorgang}</span></span>;
      }),
    ];
  };

  const wochenZeile = (titel, z, inhalt) => [
    <div key={"wk" + titel} style={{ display: "contents" }}>{kopfZelle(<span style={{ fontSize: 13, color: "var(--text2)" }}>{titel}</span>, z)}</div>,
    ...ws.map((w, wi) => (
      <div key={titel + w.montag} style={{ gridRow: z, gridColumn: `${wi * 5 + 2} / span 5`, padding: "8px 8px", borderTop: "1px solid var(--border)", borderLeft: "1px solid var(--border)",
        fontSize: 13, ...zahl, minWidth: 0, opacity: w.freitag < heute ? 0.55 : 1 }}>{inhalt(w)}</div>
    )),
  ];

  const bedarfZeile = p => wochenZeile(p.name, ++zeileNr, w => {
    const a = bedarfVon(p, w);
    if (!a.bedarf && !a.geplant && !a.geraeteFehlen.length) return <span style={{ color: "var(--muted)" }}>–</span>;
    const knapp = a.fehlt > 0 && w.freitag >= heute;
    return <div title={a.vorgaenge.length ? `Laut Terminplan: ${a.vorgaenge.join(", ")}` : undefined}>
      <div style={{ color: knapp ? "var(--red)" : a.bedarf ? "var(--text)" : "var(--muted)" }}>{kz(a.geplant / 5)} / {kz(a.bedarf / 5)} Kol.</div>
      {a.geraeteFehlen.map(g => <div key={g.name} style={{ color: "var(--red)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name} fehlt {tageText(g.tage)}</div>)}
    </div>;
  });

  const abschnittZeile = text => (
    <div key={"a" + text} style={{ gridRow: ++zeileNr, gridColumn: `1 / span ${SPALTEN * 5 + 1}`, padding: "16px 16px 8px", fontSize: 13, color: "var(--text2)", borderTop: "1px solid var(--border)", position: "sticky", left: 0 }}>{text}</div>
  );
  const hinweisZeile = text => (
    <div key={"h" + text} style={{ gridRow: ++zeileNr, gridColumn: `1 / span ${SPALTEN * 5 + 1}`, padding: "0 16px 12px", color: "var(--muted)" }}>{text}</div>
  );

  const menueTage = menue?.ganzeWoche ? menue.auswahl[0].tage : null;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button onClick={() => setStart(s => plusTage(s, -28))} style={knopf} aria-label="4 Wochen zurück"><ChevronLeft size={16} strokeWidth={1.5} /></button>
        <button onClick={() => setStart(plusTage(montag(heute), -7))} style={knopf}>Heute</button>
        <button onClick={() => setStart(s => plusTage(s, 28))} style={knopf} aria-label="4 Wochen vor"><ChevronRight size={16} strokeWidth={1.5} /></button>
        <span style={{ ...zahl, color: "var(--text2)", marginLeft: 8 }}>KW {ws[0].kw} – KW {ws.at(-1).kw} · {ws[0].jahr === ws.at(-1).jahr ? ws[0].jahr : `${ws[0].jahr}/${ws.at(-1).jahr}`}</span>
        <span style={{ color: "var(--muted)", fontSize: 13, marginLeft: "auto" }}>{darfPlanen ? "Klicken teilt eine ganze Woche zu, Ziehen einzelne Tage" : "Nur Ansicht. Planen dürfen Geschäftsführung und Bauleitung"}</span>
      </div>
      {(fehler || ladeFehler) && <div role="alert" style={{ color: "var(--red)", background: "var(--rbg)", borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 13 }}>
        {/tage|einsatzplan_pruefen/i.test(fehler || "") && /column|does not exist/i.test(fehler || "") ? "Für tagesgenaue Planung bitte supabase-disposition.sql in Supabase ausführen." : fehler || ladeFehler}</div>}

      <div ref={rahmen} style={{ position: "relative" }}>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, overflowX: "auto" }}>
        <div style={{ ...grid, minWidth: 220 + SPALTEN * 5 * 17 }}>
          <div style={{ gridRow: "1 / span 2", gridColumn: 1, position: "sticky", left: 0, background: "var(--surface)", zIndex: 3 }} />
          {ws.map((w, wi) => (
            <div key={w.montag} style={{ gridRow: 1, gridColumn: `${wi * 5 + 2} / span 5`, padding: "12px 8px 2px", borderLeft: "1px solid var(--border)", fontSize: 13,
              color: w.montag === heuteMontag ? "var(--text)" : "var(--text2)", boxShadow: w.montag === heuteMontag ? "inset 0 2px 0 var(--akzent)" : undefined }}>
              <span style={{ ...zahl, fontWeight: w.montag === heuteMontag ? 500 : 400 }}>KW {w.kw}</span>
              <span style={{ ...zahl, fontSize: 12, color: "var(--muted)", marginLeft: 8 }}>{datumKurz(w.montag)}</span>
            </div>
          ))}
          {ws.flatMap((w, wi) => TAGE.map((t, i) => (
            <div key={"t" + wi + i} style={{ gridRow: 2, gridColumn: wi * 5 + i + 2, fontSize: 12, color: wi * 5 + i === heuteFeld ? "var(--akzent)" : "var(--muted)", textAlign: "center", paddingBottom: 8,
              borderLeft: i === 0 ? "1px solid var(--border)" : "none", fontWeight: wi * 5 + i === heuteFeld ? 600 : 400 }}>{t[0]}</div>
          )))}

          {abschnittZeile(`Kolonnen · ${kolonnen.length}`)}
          {kolonnen.length === 0 && hinweisZeile("Noch keine Kolonnen. Sie entstehen auf den Baustellen unter „Kolonnen“")}
          {kolonnen.map(ressourceZeile)}

          {abschnittZeile(`Geräte · ${geraeteR.length}`)}
          {geraeteR.length === 0 && hinweisZeile("Noch keine Geräte. Sie kommen aus der Geräteverwaltung")}
          {geraeteR.map(ressourceZeile)}

          {nus.length > 0 && abschnittZeile(`Nachunternehmer laut Terminplan · ${nus.length}`)}
          {nus.flatMap(nuZeile)}

          {abschnittZeile("Bedarf je Baustelle · eingeteilt / Bedarf in Kolonnen je Woche")}
          {bedarfsBaustellen.length === 0 && hinweisZeile("Kein Bedarf im Zeitraum. Er kommt aus den Terminplänen der Kalkulation (Reiter Termine, Ausführung und Ressourcen), wenn das Kalkulationsprojekt mit einer Baustelle verknüpft ist.")}
          {bedarfsBaustellen.flatMap(bedarfZeile)}

          {abschnittZeile("Auslastung")}
          {wochenZeile("Kolonnen", ++zeileNr, w => { const a = auslastung(planZeilen, kolonnen, w.montag); return <Auslastung a={a} />; })}
          {wochenZeile("Geräte", ++zeileNr, w => { const a = auslastung(planZeilen, geraeteR, w.montag); return <Auslastung a={a} />; })}
          {wochenZeile("Baustellen mit Kolonne", ++zeileNr, w => {
            const je = kolonnenTageJeBaustelle(planZeilen, w.montag);
            const ohne = aktiveProjekte.filter(p => !(je[p.id] > 0));
            return <span title={ohne.length ? `Ohne Kolonne: ${ohne.map(p => p.name).join(", ")}` : "Alle Baustellen besetzt"} style={{ color: ohne.length && w.freitag >= heute ? "var(--text)" : "var(--muted)" }}>
              {aktiveProjekte.length - ohne.length} / {aktiveProjekte.length}</span>;
          })}
        </div>
      </div>

        {menue && (
          <div data-planmenue role="menu" aria-label={`${menue.ressource.name} zuweisen`} style={{ position: "absolute", left: Math.max(8, menue.x), top: menue.y, width: 280, zIndex: 20, background: "var(--surface)",
            border: "1px solid var(--border2)", borderRadius: 10, boxShadow: "0 8px 24px rgba(22,24,29,0.12)", padding: 4, animation: "desk-auf 120ms ease-out" }}>
            <div style={{ padding: "8px 12px 4px", fontSize: 12, color: "var(--muted)" }}>{menue.ressource.name} · {auswahlText(menue)}</div>
            {menue.ganzeWoche && <>
              <div style={{ display: "flex", gap: 4, padding: "4px 12px 8px" }} role="group" aria-label="Tage">
                {TAGE.map((t, i) => <button key={t} type="button" aria-pressed={hatTag(menueTage, i)} onClick={() => tagUmschalten(i)}
                  style={{ flex: 1, height: 28, borderRadius: 6, border: "1px solid var(--border2)", fontFamily: "inherit", fontSize: 13, cursor: "pointer",
                    background: hatTag(menueTage, i) ? "var(--text)" : "var(--surface)", color: hatTag(menueTage, i) ? "var(--surface)" : "var(--text2)" }}>{t}</button>)}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 12px 8px", fontSize: 13, color: "var(--text2)" }}>
                für
                <select value={dauer} onChange={e => setDauer(Number(e.target.value))} aria-label="Dauer in Wochen" style={{ height: 28, borderRadius: 6, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit" }}>
                  {[1, 2, 3, 4, 6, 8, 12].map(n => <option key={n} value={n}>{n} {n === 1 ? "Woche" : "Wochen"}</option>)}
                </select>
              </label>
            </>}
            <div style={{ maxHeight: 280, overflowY: "auto" }}>
              {aktiveProjekte.map(p => {
                const bed = menue.ressource.art === "kolonne" && (menue.woche || ws.find(w => w.montag === menue.auswahl[0].montag)) ? bedarfVon(p, menue.woche || ws.find(w => w.montag === menue.auswahl[0].montag)) : null;
                return (
                  <button key={p.id} role="menuitem" className="desk-nav" disabled={menueTage === 0} onClick={() => waehlen(p.id)}
                    style={{ display: "flex", width: "100%", alignItems: "center", gap: 8, height: 32, padding: "0 12px", border: "none", background: "none", borderRadius: 6,
                      fontFamily: "inherit", fontSize: 14, color: "var(--text)", cursor: "pointer", textAlign: "left" }}>
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: p.farbe || "var(--muted)", flexShrink: 0 }} />
                    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                    {bed?.fehlt > 0 && <span style={{ ...zahl, fontSize: 12, color: "var(--red)" }}>braucht {kz(bed.fehlt / 5)} Kol.</span>}
                  </button>
                );
              })}
            </div>
            {menue.auswahl.some(x => eintraege(planZeilen, menue.ressource.schluessel, x.montag).some(z => maske(z) & x.tage)) && (
              <button role="menuitem" className="desk-nav" onClick={() => waehlen(null)}
                style={{ display: "flex", width: "100%", alignItems: "center", height: 32, padding: "0 12px", border: "none", borderTop: "1px solid var(--border)", background: "none",
                  fontFamily: "inherit", fontSize: 14, color: "var(--text2)", cursor: "pointer" }}>Freigeben</button>
            )}
          </div>
        )}
      </div>

      <div style={{ marginTop: 24 }}>
        <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8 }}>Hinweise</div>
        {hinweise.length === 0 ? (
          <div style={{ color: "var(--text2)" }}>Keine Konflikte im angezeigten Zeitraum</div>
        ) : (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12 }}>
            {hinweise.map((h, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "72px minmax(0,1fr) minmax(0,1.6fr)", gap: 12, alignItems: "center", padding: "12px 16px",
                borderTop: i ? "1px solid var(--border)" : "none", fontSize: 14 }}>
                <span style={{ ...zahl, color: "var(--text2)" }}>KW {h.w.kw}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.wer}{h.wo && <span style={{ color: "var(--muted)" }}> · {h.wo}</span>}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text2)" }}>
                  <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 3, background: h.schwer ? "var(--red)" : "var(--akzent)", flexShrink: 0 }} />
                  {h.text}{h.namen && `: ${h.namen.join(", ")}`}{h.unsicher && " (beantragt)"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Auslastung({ a }) {
  if (!a.moeglich) return <span style={{ color: "var(--muted)" }}>–</span>;
  const pz = Math.round(a.quote * 100);
  return (
    <div title={`${a.tage} von ${a.moeglich} Tagen verplant`}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}><span>{pz} %</span><span style={{ color: "var(--muted)" }}>{kz(a.tage / 5)}/{a.moeglich / 5}</span></div>
      <div style={{ height: 4, borderRadius: 2, background: "var(--border)", marginTop: 4, overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, pz)}%`, height: "100%", background: pz > 100 ? "var(--red)" : "var(--text2)" }} />
      </div>
    </div>
  );
}
