import { useCallback, useEffect, useMemo, useState } from "react";
import { Truck, Camera, Check, ChevronDown, ChevronUp } from "lucide-react";
import { supabaseSpeicher } from "../lib/kalk/speicherSupabase.js";
import { lokalSpeicher } from "../lib/kalk/speicherLokal.js";
import { offeneMengen, lieferstand, bestellNr } from "../lib/kalk/bestellung.js";

// Wareneingang auf der Baustelle (2.31): Polier, Vorarbeiter und Bauleitung
// bestätigen Lieferungen zu den Bestellungen aus der Kalkulation, mit
// Lieferschein-Nummer, Mengen und Foto. Keine Preise; das Büro sieht die
// Lieferung sofort in der Bestellung und prüft damit die Rechnung.

const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const feld = { boxSizing: "border-box", width: "100%", height: 44, padding: "0 12px", background: "var(--surface)", color: "var(--text)",
  border: "1px solid var(--border2)", borderRadius: 8, fontFamily: "inherit", fontSize: 16 };
const knopf = (haupt = false) => ({ height: 44, padding: "0 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 15, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, whiteSpace: "nowrap", fontWeight: haupt ? 500 : 400,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
const karte = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 14, marginTop: 12 };
const heute = () => new Date().toLocaleDateString("sv-SE");
const datumDe = s => (s ? new Date(`${String(s).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE") : "");
const mengeDe = n => (Number(n) || 0).toLocaleString("de-DE", { maximumFractionDigits: 3 });
const lies = t => { const s = String(t).trim(); if (!s) return 0; const n = Number(s.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };

// Handyfotos verkleinern (lange Kante 1600 px, JPEG), damit der Upload auf der Baustelle schnell geht
async function fotoVerkleinern(datei) {
  if (!datei?.type?.startsWith("image/") || datei.size < 600000 || typeof createImageBitmap === "undefined") return datei;
  try {
    const bild = await createImageBitmap(datei);
    const f = Math.min(1, 1600 / Math.max(bild.width, bild.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bild.width * f); c.height = Math.round(bild.height * f);
    c.getContext("2d").drawImage(bild, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.8));
    return blob ? new File([blob], datei.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : datei;
  } catch { return datei; }
}

export function WareneingangView({ projekt, session, firmaId, speicherVorgabe = null }) {
  const speicher = useMemo(() => speicherVorgabe
    || (session?.access_token && firmaId ? supabaseSpeicher({ session, firmaId }) : lokalSpeicher({ speicher: typeof localStorage !== "undefined" ? localStorage : null })),
  [speicherVorgabe, session?.access_token, firmaId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [liste, setListe] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [info, setInfo] = useState(null);
  const [offenId, setOffenId] = useState(null);
  const [erfassen, setErfassen] = useState(null);   // { b, lieferschein, mengen: { key: text }, notiz, foto }
  const [sendet, setSendet] = useState(false);
  const [erledigtZeigen, setErledigtZeigen] = useState(false);

  const laden = useCallback(async () => {
    if (!projekt?.id) return;
    try { setListe(await speicher.wareneingangOffen(projekt.id)); setFehler(null); }
    catch (e) { setFehler(/function .* does not exist|PGRST202/i.test(e.ursache?.message || e.message) ? "Der Wareneingang ist in der Datenbank noch nicht eingerichtet (supabase-wareneingang.sql)." : e.nutzerText || e.message); setListe([]); }
  }, [speicher, projekt?.id]);
  useEffect(() => { laden(); }, [laden]);

  if (!projekt) return null;
  const offen = (liste || []).filter(b => !lieferstand(b).voll);
  const erledigt = (liste || []).filter(b => lieferstand(b).voll);

  const starten = b => {
    const o = offeneMengen(b);
    setErfassen({ b, lieferschein: "", notiz: "", foto: null, mengen: Object.fromEntries(b.positionen.map(p => [p.key, o[p.key] ? mengeDe(o[p.key]) : ""])) });
    setInfo(null);
  };
  const melden = async () => {
    const e = erfassen;
    const mengen = Object.fromEntries(Object.entries(e.mengen).map(([k, t]) => [k, lies(t)]));
    if (Object.values(mengen).some(n => Number.isNaN(n) || n < 0)) { setFehler("Bitte nur Zahlen bei den Mengen eintragen."); return; }
    if (!Object.values(mengen).some(n => n > 0)) { setFehler("Bitte mindestens eine gelieferte Menge eintragen."); return; }
    setSendet(true); setFehler(null);
    try {
      let foto = {};
      if (e.foto) { const x = await speicher.wareneingangFoto(e.b.id, await fotoVerkleinern(e.foto)); foto = { datei_pfad: x.pfad, datei_name: x.name }; }
      await speicher.wareneingangMelden(projekt.id, e.b.id, { datum: heute(), lieferschein: e.lieferschein.trim(), notiz: e.notiz.trim(), mengen, ...foto });
      setErfassen(null);
      setInfo(`Lieferung von ${e.b.lieferant || "Lieferant"} gespeichert. Das Büro sieht sie in der Bestellung.`);
      await laden();
    } catch (x) { setFehler(x.nutzerText || x.message); }
    finally { setSendet(false); }
  };

  const bestellKarte = (b, fertig) => {
    const o = offeneMengen(b);
    const spaet = !fertig && b.liefertermin && b.liefertermin < heute();
    const auf = offenId === b.id;
    return (
      <div key={b.id} style={{ ...karte, opacity: fertig ? 0.75 : 1 }}>
        <button onClick={() => setOffenId(auf ? null : b.id)} aria-expanded={auf}
          style={{ all: "unset", display: "flex", width: "100%", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
          <Truck size={20} strokeWidth={1.5} style={{ marginTop: 2, color: "var(--text2)", flexShrink: 0 }} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 500, fontSize: 16 }}>{b.lieferant || "Lieferant"}</span>
            <span style={{ display: "block", fontSize: 13, color: spaet ? "var(--red)" : "var(--text2)", marginTop: 2 }}>
              {bestellNr(b)}{b.titel ? ` · ${b.titel}` : ""}{b.liefertermin ? ` · ${spaet ? "überfällig seit" : "Liefertermin"} ${datumDe(b.liefertermin)}` : ""}{fertig ? " · vollständig geliefert" : ""}</span>
          </span>
          {auf ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
        {auf && <>
          {b.bemerkung && <div style={{ fontSize: 13.5, color: "var(--text2)", marginTop: 10, whiteSpace: "pre-wrap" }}>{b.bemerkung}</div>}
          <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
            {b.positionen.map(p => (
              <div key={p.key} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14 }}>
                <span style={{ minWidth: 0 }}>{p.text}{p.artikelnummer ? <span style={{ color: "var(--muted)", ...zahl }}> {p.artikelnummer}</span> : null}</span>
                <span style={{ ...zahl, whiteSpace: "nowrap", color: o[p.key] > 0 ? "var(--text)" : "var(--muted)" }}>{o[p.key] > 0 ? `noch ${mengeDe(o[p.key])}` : "komplett"} / {mengeDe(p.menge)} {p.einheit}</span>
              </div>
            ))}
          </div>
          {b.lieferungen.length > 0 && <div style={{ marginTop: 10, fontSize: 13, color: "var(--text2)" }}>
            {b.lieferungen.map(l => <div key={l.id}>{datumDe(l.datum)}{l.lieferschein ? ` · Lieferschein ${l.lieferschein}` : ""}{l.erfasst_name ? ` · ${l.erfasst_name}` : l.quelle !== "baustelle" ? " · Büro" : ""}</div>)}
          </div>}
          {!fertig && <button onClick={() => starten(b)} style={{ ...knopf(true), width: "100%", marginTop: 12 }}><Check size={18} aria-hidden="true" /> Lieferung bestätigen</button>}
        </>}
      </div>
    );
  };

  return (
    <div style={{ padding: "16px 14px 100px", maxWidth: 720 }}>
      <div className="seiten-titel" style={{ fontSize: 18, fontWeight: 500 }}>Wareneingang</div>
      <div style={{ fontSize: 13.5, color: "var(--text2)", marginTop: 4, lineHeight: 1.5 }}>Lieferungen zu den Bestellungen dieser Baustelle bestätigen. Bitte nur zählen, was wirklich angekommen ist, und den Lieferschein fotografieren.</div>
      {fehler && <div role="alert" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
      {info && <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--gbg, var(--surface2))", color: "var(--green, var(--text))", fontSize: 14 }}>{info}</div>}

      {erfassen ? (
        <div style={karte}>
          <div style={{ fontWeight: 500, fontSize: 16 }}>{erfassen.b.lieferant} · {bestellNr(erfassen.b)}</div>
          <label style={{ display: "block", fontSize: 13, color: "var(--text2)", margin: "14px 0 4px" }} htmlFor="we-ls">Lieferschein-Nr.</label>
          <input id="we-ls" style={feld} value={erfassen.lieferschein} onChange={e => setErfassen({ ...erfassen, lieferschein: e.target.value })} autoComplete="off" />
          <label style={{ ...knopf(false), width: "100%", marginTop: 10, boxSizing: "border-box" }}>
            <Camera size={18} aria-hidden="true" /> {erfassen.foto ? `Foto: ${erfassen.foto.name}` : "Lieferschein fotografieren"}
            <input type="file" accept="image/*,.pdf" capture="environment" hidden onChange={e => setErfassen({ ...erfassen, foto: e.target.files?.[0] || null })} />
          </label>
          <div style={{ fontSize: 13, color: "var(--text2)", margin: "16px 0 6px" }}>Gelieferte Mengen (vorausgefüllt mit dem, was noch offen ist)</div>
          {erfassen.b.positionen.map(p => (
            <div key={p.key} style={{ display: "grid", gridTemplateColumns: "1fr 110px 48px", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <label htmlFor={`we-${p.key}`} style={{ fontSize: 14, minWidth: 0 }}>{p.text}</label>
              <input id={`we-${p.key}`} inputMode="decimal" style={{ ...feld, textAlign: "right", ...zahl }} value={erfassen.mengen[p.key]}
                onChange={e => setErfassen({ ...erfassen, mengen: { ...erfassen.mengen, [p.key]: e.target.value } })} aria-label={`Geliefert ${p.text}`} />
              <span style={{ fontSize: 13, color: "var(--text2)" }}>{p.einheit}</span>
            </div>
          ))}
          <label style={{ display: "block", fontSize: 13, color: "var(--text2)", margin: "8px 0 4px" }} htmlFor="we-notiz">Bemerkung (z. B. Schäden, Fehlmengen)</label>
          <input id="we-notiz" style={feld} value={erfassen.notiz} onChange={e => setErfassen({ ...erfassen, notiz: e.target.value })} />
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={() => setErfassen(null)} disabled={sendet} style={{ ...knopf(false), flex: 1 }}>Abbrechen</button>
            <button onClick={melden} disabled={sendet} style={{ ...knopf(true), flex: 2, opacity: sendet ? 0.6 : 1 }}>{sendet ? "Wird gespeichert …" : "Lieferung speichern"}</button>
          </div>
        </div>
      ) : liste == null ? <div style={{ marginTop: 16, color: "var(--text2)" }}>Lädt …</div>
        : !liste.length ? <div style={{ marginTop: 16, color: "var(--text2)", fontSize: 14, lineHeight: 1.5 }}>Für diese Baustelle sind keine Bestellungen offen. Bestellt wird im Büro in der Kalkulation unter „Bestellungen“; die Kalkulation muss mit der Baustelle verknüpft sein.</div>
        : <>
          {offen.map(b => bestellKarte(b, false))}
          {!offen.length && <div style={{ marginTop: 16, color: "var(--text2)", fontSize: 14 }}>Alle Bestellungen sind vollständig geliefert.</div>}
          {erledigt.length > 0 && <button onClick={() => setErledigtZeigen(x => !x)} style={{ ...knopf(false), marginTop: 16, height: 36, fontSize: 14 }}>
            {erledigtZeigen ? "Gelieferte ausblenden" : `${erledigt.length} vollständig gelieferte zeigen`}</button>}
          {erledigtZeigen && erledigt.map(b => bestellKarte(b, true))}
        </>}
    </div>
  );
}
