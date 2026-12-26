// Bedenken anmelden (§ 4 Abs. 3 VOB/B) oder Behinderung anzeigen (§ 6 Abs. 1
// VOB/B) von der Baustelle aus. Der Polier spricht ein, die KI verteilt das auf
// die Felder, er prüft und gibt es ans Büro. Dort liegt es als Entwurf im
// Schriftverkehr der Kalkulation und wird versendet (RPC
// baustelle_schreiben_melden, supabase-baustelle-schreiben.sql).
import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import { KARTE } from "../components/app/AppHuelle.jsx";
import { Einsprechen } from "../components/Einsprechen.jsx";
import { DiktierFeld } from "../components/DiktierFeld.jsx";
import { Label } from "../components/Label.jsx";
import { inputStyle } from "../components/Label.jsx";
import { kiSchreibenAusDiktat } from "../lib/ai.js";
import { ARTEN } from "../lib/kalk/schriftverkehr.js";
import { sbClientMitToken } from "../lib/supabase.js";

const ART = { bedenken: ARTEN.find(a => a.art === "bedenken"), behinderung: ARTEN.find(a => a.art === "behinderung") };

export function SchreibenMeldenView({ projekt, session, startArt = "bedenken", onFertig }) {
  const [art, setArt] = useState(startArt === "behinderung" ? "behinderung" : "bedenken");
  const [felder, setFelder] = useState({});
  const [betreff, setBetreff] = useState("");
  const [kiLaedt, setKiLaedt] = useState(false);
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState("");
  const [fertig, setFertig] = useState(false);
  const def = ART[art];
  const kern = art === "bedenken" ? "bedenken" : "ursache";
  const setze = (k, v) => setFelder(f => ({ ...f, [k]: v }));

  async function auswerten(text) {
    setKiLaedt(true); setFehler("");
    try {
      const r = await kiSchreibenAusDiktat(art, text, session);
      setBetreff(b => r.betreff || b);
      setFelder(f => { const n = { ...f }; for (const [k] of def.felder) if (r[k]) n[k] = r[k]; return n; });
    } catch (e) {
      setFehler(e.message || "Die Auswertung hat nicht geklappt.");
      setFelder(f => ({ ...f, [kern]: [f[kern], text].filter(Boolean).join(" ") }));
    } finally { setKiLaedt(false); }
  }

  async function senden() {
    if (!projekt?.id || sendet) return;
    setSendet(true); setFehler("");
    const { error } = await sbClientMitToken(session).rpc("baustelle_schreiben_melden", {
      p_baustelle: Number(projekt.id), p_art: art, p_felder: felder, p_betreff: betreff,
    });
    setSendet(false);
    if (error) {
      const m = error.message || "";
      setFehler(/Kalkulationsprojekt/.test(m)
        ? "Für diese Baustelle gibt es noch kein Kalkulationsprojekt, deshalb kann der Entwurf nicht im Schriftverkehr abgelegt werden. Bitte gib den Text direkt an die Bauleitung weiter."
        : /function|schema cache/i.test(m) ? "Diese Funktion ist auf dem Server noch nicht eingerichtet (supabase-baustelle-schreiben.sql)."
        : /Bitte|Berechtigung|nicht gefunden/.test(m) ? m : "Konnte nicht gesendet werden. Bitte die Verbindung prüfen und noch einmal versuchen.");
      return;
    }
    setFertig(true);
  }

  async function teilen() {
    const text = [betreff || def.label, ...def.felder.filter(([k]) => felder[k]).map(([k, l]) => `${l}: ${felder[k]}`)].join("\n\n");
    try { if (navigator.share) await navigator.share({ title: betreff || def.label, text }); else await navigator.clipboard.writeText(text); } catch { /* abgebrochen */ }
  }

  if (fertig) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ ...KARTE, padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 18, fontWeight: 500 }}>
          <Check size={20} strokeWidth={2} color="var(--green)" /> Beim Büro angekommen
        </div>
        <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          Die {def.label} liegt als Entwurf im Schriftverkehr der Baustelle. Die Bauleitung prüft sie und versendet sie an den Auftraggeber.
          {art === "behinderung" ? " Halte die Behinderung bis dahin im Bautagebuch mit Fotos fest: wer steht, welche Geräte warten, seit wann." : " Mach am besten Fotos der betroffenen Stelle für das Bautagebuch."}
        </div>
      </div>
      <button onClick={onFertig} className="tipp" style={{ minHeight: 48, borderRadius: 12, border: "1px solid var(--border2)", background: "var(--surface)",
        color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 500, cursor: "pointer" }}>Fertig</button>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div role="tablist" aria-label="Art" style={{ display: "flex", padding: 4, borderRadius: 12, background: "var(--surface2)" }}>
        {[["bedenken", "Bedenken"], ["behinderung", "Behinderung"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={art === k} onClick={() => { setArt(k); setFelder({}); setBetreff(""); setFehler(""); }}
            style={{ flex: 1, minHeight: 44, borderRadius: 8, border: "none", fontFamily: "inherit", fontSize: 14, cursor: "pointer",
              background: art === k ? "var(--surface)" : "transparent", color: art === k ? "var(--text)" : "var(--text2)", fontWeight: art === k ? 500 : 400,
              boxShadow: art === k ? "0 1px 2px rgba(22,24,29,0.08)" : "none" }}>{l}</button>
        ))}
      </div>
      <div style={{ fontSize: 14, lineHeight: "18px", color: "var(--text2)" }}>{def.vob}. {def.hinweis}</div>

      <Einsprechen titel={art === "bedenken" ? "Bedenken einsprechen" : "Behinderung einsprechen"}
        hinweis={art === "bedenken" ? "Sag, welche Leistung betroffen ist, was dich stört und warum, was passieren kann und was du vorschlägst." : "Sag, was euch aufhält, seit wann, welche Arbeiten betroffen sind und wie lange es dauern wird."}
        laedt={kiLaedt} onFertig={auswerten} />

      <div style={{ ...KARTE, padding: 16 }}>
        <div style={{ marginBottom: 12 }}>
          <Label>Betreff</Label>
          <input value={betreff} onChange={e => setBetreff(e.target.value)} placeholder={def.label} style={inputStyle()} />
        </div>
        {def.felder.map(([k, l, typ]) => typ === "lang"
          ? <DiktierFeld key={k} label={l} value={felder[k] || ""} rows={3} onChange={v => setze(k, v)} />
          : (
            <div key={k} style={{ marginBottom: 12 }}>
              <Label>{l}</Label>
              <input type={typ === "datum" ? "date" : "text"} value={felder[k] || ""} onChange={e => setze(k, e.target.value)} style={inputStyle()} />
            </div>
          ))}
      </div>

      {fehler && <div role="alert" style={{ ...KARTE, padding: 12, fontSize: 14, lineHeight: "20px", color: "var(--red)", borderColor: "var(--red)" }}>{fehler}</div>}

      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={teilen} aria-label="Text teilen" className="tipp"
          style={{ width: 52, minHeight: 52, flexShrink: 0, borderRadius: 12, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)",
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><Share2 size={20} strokeWidth={1.5} /></button>
        <button onClick={senden} disabled={!felder[kern]?.trim() || sendet} className="tipp"
          style={{ flex: 1, minHeight: 52, borderRadius: 12, border: "none", fontFamily: "inherit", fontSize: 16, fontWeight: 500,
            background: felder[kern]?.trim() ? "var(--yellow)" : "var(--surface2)", color: felder[kern]?.trim() ? "var(--auf-haupt)" : "var(--muted)",
            cursor: felder[kern]?.trim() && !sendet ? "pointer" : "default" }}>
          {sendet ? "Wird gesendet" : "An das Büro geben"}
        </button>
      </div>
    </div>
  );
}
