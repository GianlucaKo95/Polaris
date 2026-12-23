// Pläne der Baustelle (Handy-App): freigegebene Stände aus dem Planregister
// des Büros, auf dem Handy gespeichert und ohne Netz lesbar.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, CircleCheck, CloudDownload, CloudAlert, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, X, Layers } from "lucide-react";
import { PlanVergleich } from "../components/PlanVergleich.jsx";
import { KARTE, Zeile } from "../components/app/AppHuelle.jsx";
import { baustellePlaeneLaden, plaeneVorhalten, planDateiHolen, planDateiGespeichert, istPdf, planStaendeLaden } from "../lib/baustellePlaene.js";

const datumDe = d => (d ? new Date(d).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "");

export function PlaeneView({ projekt, session }) {
  const [plaene, setPlaene] = useState(null);
  const [fehler, setFehler] = useState("");
  const [stand, setStand] = useState({});   // datei_pfad → "ok" | "laedt" | "fehler"
  const [offen, setOffen] = useState(null);

  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    let ab = false;
    setPlaene(null); setFehler("");
    baustellePlaeneLaden(projekt.id, session).then(async liste => {
      if (ab) return;
      setPlaene(liste);
      const s = {};
      for (const p of liste) s[p.datei_pfad] = (await planDateiGespeichert(projekt.id, p)) ? "ok" : "laedt";
      if (ab) return;
      setStand(s);
      plaeneVorhalten(projekt.id, liste.filter(p => s[p.datei_pfad] !== "ok"), session,
        (pfad, z) => { if (!ab) setStand(x => ({ ...x, [pfad]: z })); });
    }).catch(e => { if (!ab) { setFehler(e.nutzerText || e.message); setPlaene([]); } });
    return () => { ab = true; };
  }, [projekt?.id, session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  const symbol = p => {
    const z = stand[p.datei_pfad];
    if (z === "ok") return <CircleCheck size={20} strokeWidth={1.5} color="var(--text2)" aria-label="Auf dem Handy gespeichert" />;
    if (z === "fehler") return <CloudAlert size={20} strokeWidth={1.5} color="var(--red)" aria-label="Nicht gespeichert" />;
    return <CloudDownload size={20} strokeWidth={1.5} color="var(--muted)" aria-label="Wird gespeichert" />;
  };
  const gespeichert = plaene ? plaene.filter(p => stand[p.datei_pfad] === "ok").length : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {fehler && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14, lineHeight: "20px" }}>{fehler}</div>}
      {plaene === null && <div style={{ color: "var(--text2)", fontSize: 14 }}>Pläne werden geladen …</div>}
      {plaene?.length === 0 && !fehler && (
        <div style={{ ...KARTE, padding: 16, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          Für diese Baustelle sind noch keine Pläne freigegeben. Das Büro gibt sie im Planregister der Kalkulation frei.
        </div>
      )}
      {plaene?.length > 0 && (
        <>
          <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
            Jeweils der neueste freigegebene Stand. {gespeichert === plaene.length ? "Alle auf dem Handy gespeichert, auch ohne Netz lesbar." : `${gespeichert} von ${plaene.length} auf dem Handy gespeichert.`}
          </div>
          <div style={{ ...KARTE, overflow: "hidden" }}>
            {plaene.map((p, i) => (
              <Zeile key={p.stand_id} erste={i === 0} Icon={FileText}
                titel={[p.nummer, p.titel].filter(Boolean).join(" · ")}
                unter={[p.index ? `Index ${p.index}` : null, datumDe(p.datum), p.geschoss, p.massstab].filter(Boolean).join(" · ")}
                onClick={() => setOffen(p)} ende={symbol(p)} />
            ))}
          </div>
        </>
      )}
      {offen && <PlanAnsicht projekt={projekt} session={session} stand={offen} onSchliessen={() => setOffen(null)}
        onGeladen={() => setStand(x => ({ ...x, [offen.datei_pfad]: "ok" }))} />}
    </div>
  );
}

function PlanAnsicht({ projekt, session, stand, onSchliessen, onGeladen }) {
  const [bild, setBild] = useState(null);
  const [seite, setSeite] = useState(1);
  const [seiten, setSeiten] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [fehler, setFehler] = useState("");
  const [frueher, setFrueher] = useState(null);
  const [vergleich, setVergleich] = useState(false);
  const blobRef = useRef(null);

  // Gab es einen früheren Stand? Dann lässt er sich überlagern
  useEffect(() => {
    if (!stand.plan_id) return;
    planStaendeLaden(projekt.id, stand.plan_id, session).then(l => {
      const i = l.findIndex(x => x.stand_id === stand.stand_id);
      const vor = (i > 0 ? l.slice(0, i) : l.filter(x => x.stand_id !== stand.stand_id)).filter(x => /pdf|image/i.test(x.datei_typ || "") || /\.(pdf|png|jpe?g)$/i.test(x.datei_name || "")).at(-1);
      setFrueher(vor || null);
    });
  }, [stand.stand_id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let ab = false, url = null;
    setBild(null); setFehler("");
    (async () => {
      try {
        if (!blobRef.current) { blobRef.current = await planDateiHolen(projekt.id, stand, session); onGeladen?.(); }
        if (istPdf(stand)) {
          const { pdfSeiteRendern } = await import("../lib/pdfPlan.js");
          const r = await pdfSeiteRendern(blobRef.current, seite, 3200);
          if (ab) return;
          setSeiten(r.seiten); setBild(r.url);
        } else {
          url = URL.createObjectURL(blobRef.current);
          if (!ab) setBild(url);
        }
      } catch (e) { if (!ab) setFehler(e.message); }
    })();
    return () => { ab = true; if (url) URL.revokeObjectURL(url); };
  }, [seite]); // eslint-disable-line react-hooks/exhaustive-deps

  const runder = { width: 44, height: 44, borderRadius: 22, border: "1px solid var(--border2)", background: "var(--surface)",
    color: "var(--text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 };

  return createPortal(
    <div className="voll-overlay" role="dialog" aria-modal="true" aria-label={`Plan ${stand.nummer}`}
      style={{ position: "fixed", inset: 0, zIndex: 900, background: "var(--bg)", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 8px", paddingTop: "env(safe-area-inset-top)",
        minHeight: 56, boxSizing: "content-box", borderBottom: "1px solid var(--border)", background: "var(--bg)", flexShrink: 0 }}>
        <button onClick={onSchliessen} aria-label="Schließen" style={{ ...runder, border: "none", background: "none" }}><X size={24} strokeWidth={1.5} /></button>
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{stand.nummer} {stand.titel}</div>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>{stand.index ? `Index ${stand.index}` : ""}{seiten > 1 ? ` · Seite ${seite} von ${seiten}` : ""}</div>
        </div>
      </div>
      <div style={{ flexGrow: 1, overflow: "auto", background: "var(--surface2)", WebkitOverflowScrolling: "touch" }}>
        {fehler && <div role="alert" style={{ margin: 16, padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
        {!bild && !fehler && <div style={{ padding: 16, color: "var(--text2)", fontSize: 14 }}>Plan wird geöffnet …</div>}
        {bild && <img src={bild} alt={`Plan ${stand.nummer}`} style={{ display: "block", width: `${zoom * 100}%`, maxWidth: "none", background: "#fff" }} />}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, padding: "8px 16px",
        paddingBottom: "max(8px, env(safe-area-inset-bottom))", borderTop: "1px solid var(--border)", background: "var(--bg)", flexShrink: 0 }}>
        {seiten > 1 && <button style={runder} disabled={seite <= 1} onClick={() => setSeite(s => s - 1)} aria-label="Vorige Seite"><ChevronLeft size={20} strokeWidth={1.5} /></button>}
        <button style={runder} disabled={zoom <= 1} onClick={() => setZoom(z => Math.max(1, z / 1.5))} aria-label="Verkleinern"><ZoomOut size={20} strokeWidth={1.5} /></button>
        <span className="num" style={{ fontSize: 14, color: "var(--text2)", minWidth: 48, textAlign: "center" }}>{Math.round(zoom * 100)} %</span>
        <button style={runder} disabled={zoom >= 8} onClick={() => setZoom(z => Math.min(8, z * 1.5))} aria-label="Vergrößern"><ZoomIn size={20} strokeWidth={1.5} /></button>
        {seiten > 1 && <button style={runder} disabled={seite >= seiten} onClick={() => setSeite(s => s + 1)} aria-label="Nächste Seite"><ChevronRight size={20} strokeWidth={1.5} /></button>}
        {frueher && <button style={runder} onClick={() => setVergleich(true)} aria-label={`Mit Index ${frueher.index || "früher"} vergleichen`} title="Mit früherem Stand vergleichen"><Layers size={20} strokeWidth={1.5} /></button>}
      </div>
      {vergleich && frueher && <PlanVergleich titel={`${stand.nummer} ${stand.titel || ""}`.trim()}
        altText={`Index ${frueher.index || "früher"}`} neuText={`Index ${stand.index || "aktuell"}`} altName={frueher.datei_name} neuName={stand.datei_name}
        altLaden={() => planDateiHolen(projekt.id, frueher, session)} neuLaden={() => planDateiHolen(projekt.id, stand, session)}
        onSchliessen={() => setVergleich(false)} />}
    </div>,
    document.body,
  );
}
