import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChevronRight, Search, X, Rocket, ListChecks } from "lucide-react";
import handbuch from "../hilfe/handbuch.md?raw";
import { schnellstartFuer } from "../hilfe/schnellstart.js";
import { kapitelZerlegen, suchen, bloecke, inline, abschnittFinden, KAPITEL_JE_ROLLE } from "../lib/hilfe.js";
import { ROLLEN } from "../config/konstanten.js";

const KAPITEL = kapitelZerlegen(handbuch);
const BASIS = (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) || "/";

// Inline-Markdown als React-Elemente
function Inline({ text }) {
  return inline(text).map((t, i) => {
    if (t.t === "fett") return <strong key={i} style={{ fontWeight: 600 }}>{t.text}</strong>;
    if (t.t === "kursiv") return <em key={i}>{t.text}</em>;
    if (t.t === "code") return <code key={i} style={{ fontFamily: "var(--font-zahl)", fontSize: "0.92em", background: "var(--surface2)", padding: "1px 4px", borderRadius: 4 }}>{t.text}</code>;
    if (t.t === "link") return <a key={i} href={t.href} target={t.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" style={{ color: "var(--blue)" }}>{t.text}</a>;
    return <span key={i}>{t.text}</span>;
  });
}

export function Markdown({ md }) {
  return bloecke(md).map((b, i) => {
    if (b.art === "p") return <p key={i} style={{ margin: "0 0 12px" }}>{b.zeilen.map((z, j) => <span key={j}>{j > 0 && <br />}<Inline text={z} /></span>)}</p>;
    if (b.art === "h4") return <h4 key={i} style={{ margin: "16px 0 8px", fontSize: 15, fontWeight: 600 }}><Inline text={b.text} /></h4>;
    if (b.art === "ul" || b.art === "ol") {
      const Tag = b.art;
      return <Tag key={i} style={{ margin: "0 0 12px", paddingLeft: 22 }}>{b.punkte.map((p, j) => <li key={j} style={{ marginBottom: 6 }}><Inline text={p} /></li>)}</Tag>;
    }
    if (b.art === "check") return (
      <ul key={i} style={{ margin: "0 0 12px", paddingLeft: 0, listStyle: "none" }}>
        {b.punkte.map((p, j) => <li key={j} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
          <span aria-hidden="true" style={{ flexShrink: 0, width: 14, height: 14, marginTop: 3, border: "1.5px solid var(--border2)", borderRadius: 3 }} />
          <span><Inline text={p} /></span></li>)}
      </ul>
    );
    if (b.art === "tabelle") return (
      <div key={i} style={{ overflowX: "auto", margin: "0 0 16px", border: "1px solid var(--border)", borderRadius: 8 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13.5, lineHeight: "19px" }}>
          <thead><tr>{b.kopf.map((k, j) => <th key={j} style={{ textAlign: "left", padding: "8px 10px", background: "var(--surface2)", fontWeight: 600, borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" }}><Inline text={k} /></th>)}</tr></thead>
          <tbody>{b.zeilen.map((z, j) => <tr key={j}>{z.map((c, n) => <td key={n} style={{ padding: "8px 10px", borderTop: j ? "1px solid var(--border)" : "none", verticalAlign: "top" }}><Inline text={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    if (b.art === "bild") return (
      <figure key={i} style={{ margin: "4px 0 16px" }}>
        <img src={BASIS + b.src.replace(/^\//, "")} alt={b.alt} loading="lazy"
          style={{ display: "block", width: "100%", height: "auto", borderRadius: 8, border: "1px solid var(--border)", background: "#fff" }} />
        <figcaption style={{ fontSize: 12.5, color: "var(--text2)", marginTop: 6 }}>{b.alt}</figcaption>
      </figure>
    );
    if (b.art === "code") return <pre key={i} style={{ margin: "0 0 12px", padding: 12, background: "var(--surface2)", borderRadius: 8, overflowX: "auto", fontFamily: "var(--font-zahl)", fontSize: 13 }}>{b.text}</pre>;
    return null;
  });
}

const zeile = { display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, padding: "10px 12px", boxSizing: "border-box",
  border: "none", borderTop: "1px solid var(--border)", background: "none", color: "var(--text)", fontFamily: "inherit", fontSize: 15,
  textAlign: "left", cursor: "pointer" };
const ueberschrift = { margin: "20px 0 8px", fontSize: 12.5, fontWeight: 600, color: "var(--text2)" };

// ansicht: { art: "start" } | { art: "kapitel", kapitelId, abschnittId? } | { art: "schnellstart" }
export function HilfeFenster({ rolle, startZiel, onSchliessen, onZiel, onErsteSchritte }) {
  const [suche, setSuche] = useState(() => startZiel?.suche || "");
  const [verlauf, setVerlauf] = useState(() => {
    if (startZiel === "schnellstart") return [{ art: "start" }, { art: "schnellstart" }];
    const f = typeof startZiel === "string" ? abschnittFinden(KAPITEL, startZiel) : null;
    return f ? [{ art: "start" }, { art: "kapitel", ...f }] : [{ art: "start" }];
  });
  const ansicht = verlauf.at(-1);
  const inhaltRef = useRef(null);
  const suchRef = useRef(null);
  const treffer = useMemo(() => suchen(KAPITEL, suche), [suche]);
  const schnellstart = schnellstartFuer(rolle);
  const wichtig = (KAPITEL_JE_ROLLE[rolle] || []).map(t => KAPITEL.find(k => k.titel === t)).filter(Boolean);

  const gehe = a => { setSuche(""); setVerlauf(v => [...v, a]); };
  const zurueck = () => setVerlauf(v => v.length > 1 ? v.slice(0, -1) : v);

  useEffect(() => {
    const taste = e => { if (e.key === "Escape") { if (suche) setSuche(""); else onSchliessen(); } };
    document.addEventListener("keydown", taste);
    return () => document.removeEventListener("keydown", taste);
  }, [suche, onSchliessen]);

  // Neue Ansicht: an den Anfang oder zum gewählten Abschnitt
  useEffect(() => {
    const el = inhaltRef.current;
    if (!el) return;
    if (ansicht.art === "kapitel" && ansicht.abschnittId) {
      requestAnimationFrame(() => document.getElementById(`hilfe-${ansicht.abschnittId}`)?.scrollIntoView({ block: "start" }));
    } else el.scrollTop = 0;
  }, [ansicht]);

  const kap = ansicht.art === "kapitel" ? KAPITEL.find(k => k.id === ansicht.kapitelId) : null;
  const titel = suche ? "Suche" : ansicht.art === "schnellstart" ? "Schnellstart" : kap ? kap.titel : "Hilfe";

  const kapitelZeile = k => (
    <button key={k.id} style={zeile} onClick={() => gehe({ art: "kapitel", kapitelId: k.id })}>
      <BookOpen size={18} strokeWidth={1.5} color="var(--text2)" aria-hidden="true" />
      <span style={{ flexGrow: 1 }}>{k.titel}</span>
      <ChevronRight size={16} color="var(--muted)" aria-hidden="true" />
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Hilfe" onClick={e => { if (e.target === e.currentTarget) onSchliessen(); }}
      style={{ position: "fixed", inset: 0, zIndex: 9000, background: "rgba(0,0,0,.35)", display: "flex", justifyContent: "flex-end" }}>
      <div style={{ width: "min(720px, 100%)", height: "100%", background: "var(--bg)", color: "var(--text)", display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 24px rgba(0,0,0,.15)", fontSize: 15, lineHeight: "23px", fontFamily: "var(--font-ui)" }}>
        <div style={{ flexShrink: 0, padding: "12px 12px 12px", paddingTop: "calc(12px + env(safe-area-inset-top))", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40 }}>
            {(verlauf.length > 1 && !suche) && (
              <button onClick={zurueck} aria-label="Zurück" style={knopf}><ArrowLeft size={20} /></button>
            )}
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, flexGrow: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingLeft: verlauf.length > 1 && !suche ? 0 : 4 }}>{titel}</h2>
            <button onClick={onSchliessen} aria-label="Hilfe schließen" style={knopf}><X size={20} /></button>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, height: 44, padding: "0 12px", border: "1px solid var(--border2)", borderRadius: 8, background: "var(--bg)" }}>
            <Search size={18} color="var(--muted)" aria-hidden="true" />
            <input ref={suchRef} value={suche} onChange={e => setSuche(e.target.value)} placeholder="Im Handbuch suchen" aria-label="Im Handbuch suchen"
              style={{ flexGrow: 1, border: "none", outline: "none", background: "none", color: "var(--text)", fontFamily: "inherit", fontSize: 16 }} />
            {suche && <button onClick={() => setSuche("")} aria-label="Suche leeren" style={{ ...knopf, width: 32, height: 32 }}><X size={16} /></button>}
          </label>
        </div>

        <div ref={inhaltRef} style={{ flexGrow: 1, overflowY: "auto", padding: "8px 16px 48px", paddingBottom: "calc(48px + env(safe-area-inset-bottom))" }}>
          {suche ? (
            treffer.length ? (
              <div style={{ marginTop: 8 }}>
                {treffer.map(t => (
                  <button key={t.abschnittId || t.kapitelId} style={{ ...zeile, display: "block" }}
                    onClick={() => gehe({ art: "kapitel", kapitelId: t.kapitelId, abschnittId: t.abschnittId })}>
                    <div style={{ fontWeight: 600 }}>{t.titel}</div>
                    {t.abschnittId && <div style={{ fontSize: 12.5, color: "var(--text2)" }}>{t.kapitelTitel}</div>}
                    <div style={{ fontSize: 13.5, color: "var(--text2)", marginTop: 2 }}>{t.auszug}</div>
                  </button>
                ))}
              </div>
            ) : (
              <p style={{ color: "var(--text2)", marginTop: 16 }}>Nichts gefunden. Ein anderes Wort probieren, zum Beispiel „Stempeln“, „Aufmaß“ oder „Nachtrag“.</p>
            )
          ) : ansicht.art === "start" ? (
            <>
              <button onClick={() => gehe({ art: "schnellstart" })}
                style={{ ...zeile, borderTop: "none", marginTop: 12, borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", minHeight: 64 }}>
                <Rocket size={20} strokeWidth={1.5} color="var(--text2)" aria-hidden="true" />
                <span style={{ flexGrow: 1 }}>
                  <span style={{ display: "block", fontWeight: 600 }}>{schnellstart.titel}</span>
                  <span style={{ display: "block", fontSize: 13.5, color: "var(--text2)" }}>{schnellstart.schritte.length} Schritte für den Anfang</span>
                </span>
                <ChevronRight size={16} color="var(--muted)" aria-hidden="true" />
              </button>
              {wichtig.length > 0 && <>
                <h3 style={ueberschrift}>Für {ROLLEN[rolle]?.label ? `die Rolle ${ROLLEN[rolle].label}` : "euch"} besonders wichtig</h3>
                <div style={{ borderBottom: "1px solid var(--border)" }}>{wichtig.map(kapitelZeile)}</div>
              </>}
              <h3 style={ueberschrift}>Alle Kapitel</h3>
              <div style={{ borderBottom: "1px solid var(--border)" }}>{KAPITEL.map(kapitelZeile)}</div>
            </>
          ) : ansicht.art === "schnellstart" ? (
            <div style={{ marginTop: 12 }}>
              <p style={{ margin: "0 0 16px", color: "var(--text2)" }}>{schnellstart.intro}</p>
              <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {schnellstart.schritte.map((s, i) => (
                  <li key={s.id} style={{ display: "flex", gap: 12, padding: "12px 0", borderTop: "1px solid var(--border)" }}>
                    <span style={{ flexShrink: 0, width: 28, height: 28, borderRadius: 14, background: "var(--surface2)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-zahl)", fontSize: 13, fontWeight: 600 }}>{i + 1}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{s.titel}</div>
                      <div style={{ color: "var(--text2)", marginTop: 2 }}>{s.text}</div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                        {s.ziel && onZiel && <button style={kleinKnopf} onClick={() => { onSchliessen(); onZiel(s.ziel); }}>Dorthin</button>}
                        {s.kapitel && <button style={kleinKnopf} onClick={() => { const f = abschnittFinden(KAPITEL, s.kapitel); if (f) gehe({ art: "kapitel", ...f }); }}>Ausführliche Anleitung</button>}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              {schnellstart.tipps.length > 0 && <>
                <h3 style={ueberschrift}>Gut zu wissen</h3>
                <ul style={{ margin: 0, paddingLeft: 22 }}>{schnellstart.tipps.map((t, i) => <li key={i} style={{ marginBottom: 6 }}>{t}</li>)}</ul>
              </>}
              {onErsteSchritte && (
                <button style={{ ...kleinKnopf, marginTop: 20, display: "inline-flex", alignItems: "center", gap: 6 }} onClick={() => { onErsteSchritte(); onSchliessen(); }}>
                  <ListChecks size={16} aria-hidden="true" />Checkliste „Erste Schritte“ wieder anzeigen
                </button>
              )}
            </div>
          ) : kap ? (
            <article style={{ marginTop: 12 }}>
              {kap.intro && <Markdown md={kap.intro} />}
              {kap.abschnitte.length > 1 && (
                <nav aria-label="Abschnitte" style={{ margin: "0 0 16px", padding: "8px 12px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 }}>
                  {kap.abschnitte.map(a => (
                    <button key={a.id} onClick={() => document.getElementById(`hilfe-${a.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" })}
                      style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: "6px 0", color: "var(--blue)", fontFamily: "inherit", fontSize: 14.5, cursor: "pointer" }}>{a.titel}</button>
                  ))}
                </nav>
              )}
              {kap.abschnitte.map(a => (
                <section key={a.id} id={`hilfe-${a.id}`} style={{ scrollMarginTop: 8 }}>
                  <h3 style={{ margin: "24px 0 8px", fontSize: 17, fontWeight: 600 }}>{a.titel}</h3>
                  <Markdown md={a.md} />
                </section>
              ))}
            </article>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const knopf = { flexShrink: 0, width: 40, height: 40, display: "flex", alignItems: "center", justifyContent: "center", border: "none", borderRadius: 8,
  background: "none", color: "var(--text)", cursor: "pointer" };
const kleinKnopf = { height: 36, padding: "0 12px", border: "1px solid var(--border2)", borderRadius: 8, background: "var(--surface)", color: "var(--text)",
  fontFamily: "inherit", fontSize: 14, cursor: "pointer" };
