// Mangel oder Aufgabe einem Nachunternehmer zuweisen und ihm den Link
// schicken (lib/nachunternehmer.js). Darunter der Verlauf seiner Meldungen.
import { useEffect, useState } from "react";
import { Share2, Mail, Check } from "lucide-react";
import { Label, inputStyle } from "./Label.jsx";
import { sbClientMitToken } from "../lib/supabase.js";
import { nuZugaengeLaden, nuZugangAnlegen, nuLinkTeilen, nuMailLink, nuMeldungenLaden } from "../lib/nachunternehmer.js";

const NEU = "__neu__";
const zeit = iso => new Date(iso).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function NuZuweisung({ wert, onWahl, projektId, projektName, firmaId, session, aufgabeId, nurLesen = false }) {
  const [zugaenge, setZugaenge] = useState(null);
  const [stamm, setStamm] = useState([]);
  const [neu, setNeu] = useState(null);
  const [fehler, setFehler] = useState("");
  const [info, setInfo] = useState("");
  const [meldungen, setMeldungen] = useState([]);

  useEffect(() => {
    if (!projektId || !session?.access_token) return;
    nuZugaengeLaden(projektId, session).then(setZugaenge).catch(e => { setFehler(e.message); setZugaenge([]); });
    if (!nurLesen && firmaId) sbClientMitToken(session).from("subunternehmer").select("id, name, kontakt, email, telefon")
      .eq("firma_id", firmaId).order("name").then(({ data }) => setStamm(data || []));
  }, [projektId, session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (aufgabeId && session?.access_token) nuMeldungenLaden(aufgabeId, session).then(setMeldungen);
  }, [aufgabeId, session?.access_token]);

  const zugang = (zugaenge || []).find(z => z.id === wert) || null;

  async function anlegen() {
    setFehler("");
    try {
      const s = neu.subId ? stamm.find(x => String(x.id) === String(neu.subId)) : null;
      const z = await nuZugangAnlegen({ projektId, firmaId, name: s?.name || neu.name, kontakt: s?.kontakt || neu.kontakt || "",
        email: s?.email || neu.email || "", telefon: s?.telefon || "", subId: s?.id ?? null }, session);
      setZugaenge(l => [...(l || []), z].sort((a, b) => a.name.localeCompare(b.name)));
      setNeu(null);
      onWahl(z);
    } catch (e) { setFehler(e.message); }
  }

  async function teilen() {
    setInfo("");
    const r = await nuLinkTeilen(zugang, projektName);
    if (r === "kopiert") setInfo("Link kopiert. Zum Beispiel per WhatsApp oder E-Mail weitergeben.");
    else if (r !== "geteilt" && r !== "abgebrochen") setInfo(r);
  }

  if (zugaenge === null && !fehler) return null;
  const knopf = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 14px", borderRadius: 8, cursor: "pointer",
    border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 14, fontWeight: 500, textDecoration: "none" };

  return (
    <div style={{ marginBottom: 9 }}>
      <Label>Nachunternehmer</Label>
      {nurLesen ? (
        <div style={{ fontSize: 14, color: "var(--text2)", padding: "8px 0" }}>{zugang?.name || "Keiner"}</div>
      ) : (
        <select value={neu ? NEU : (wert || "")} onChange={e => {
          const v = e.target.value;
          if (v === NEU) { setNeu({ subId: stamm[0]?.id ? String(stamm[0].id) : "", name: "", email: "", kontakt: "" }); return; }
          setNeu(null);
          onWahl((zugaenge || []).find(z => z.id === v) || null);
        }} style={{ ...inputStyle(), padding: "11px 12px" }}>
          <option value="">Keiner, eigene Leute</option>
          {(zugaenge || []).filter(z => z.aktiv || z.id === wert).map(z => <option key={z.id} value={z.id}>{z.name}{z.aktiv ? "" : " (gesperrt)"}</option>)}
          <option value={NEU}>Nachunternehmer hinzufügen …</option>
        </select>
      )}

      {neu && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 12, marginTop: 8, display: "grid", gap: 8 }}>
          {stamm.length > 0 && (
            <select value={neu.subId} onChange={e => setNeu({ ...neu, subId: e.target.value })} aria-label="Aus den Stammdaten"
              style={{ ...inputStyle(), padding: "11px 12px" }}>
              {stamm.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
              <option value="">Anderer, nicht in den Stammdaten</option>
            </select>
          )}
          {!neu.subId && <>
            <input value={neu.name} onChange={e => setNeu({ ...neu, name: e.target.value })} placeholder="Firma" aria-label="Firma" style={inputStyle()} />
            <input value={neu.kontakt} onChange={e => setNeu({ ...neu, kontakt: e.target.value })} placeholder="Ansprechpartner" aria-label="Ansprechpartner" style={inputStyle()} />
            <input type="email" value={neu.email} onChange={e => setNeu({ ...neu, email: e.target.value })} placeholder="E-Mail (für Erinnerungen)" aria-label="E-Mail" style={inputStyle()} />
          </>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={anlegen} style={{ ...knopf, background: "var(--text)", color: "var(--surface)", border: "none" }}>Anlegen</button>
            <button type="button" onClick={() => setNeu(null)} style={knopf}>Abbrechen</button>
          </div>
        </div>
      )}

      {zugang && !neu && !nurLesen && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" }}>
          <button type="button" onClick={teilen} style={knopf}><Share2 size={16} strokeWidth={1.5} /> Link schicken</button>
          {zugang.email && <a href={nuMailLink(zugang, projektName)} style={knopf}><Mail size={16} strokeWidth={1.5} /> Per E-Mail</a>}
          <span style={{ fontSize: 13, color: "var(--text2)" }}>
            {zugang.zuletzt_geoeffnet ? `Zuletzt geöffnet ${zeit(zugang.zuletzt_geoeffnet)}` : "Link noch nicht geöffnet"}
          </span>
        </div>
      )}
      {info && <div role="status" style={{ fontSize: 13, color: "var(--text2)", marginTop: 6 }}>{info}</div>}
      {fehler && <div role="alert" style={{ fontSize: 13, color: "var(--red)", marginTop: 6 }}>{fehler}</div>}

      {meldungen.length > 0 && (
        <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
          {meldungen.map(m => (
            <div key={m.id} style={{ fontSize: 14, lineHeight: "20px", padding: "8px 12px", borderRadius: 8, background: "var(--surface2)" }}>
              <div style={{ fontSize: 12, color: "var(--text2)", display: "flex", alignItems: "center", gap: 4 }}>
                {m.art === "erledigt" && <Check size={12} strokeWidth={2} />}
                {m.art === "erledigt" ? "Erledigt gemeldet" : "Rückfrage"} von {m.name}, {zeit(m.created_at)}
                {m.fotos?.length ? ` · ${m.fotos.length} ${m.fotos.length === 1 ? "Foto" : "Fotos"}` : ""}
              </div>
              {m.text && <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
