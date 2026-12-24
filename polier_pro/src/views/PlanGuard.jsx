import { useState, useEffect } from "react";
import { istIosApp } from "../lib/plattform.js";
import { Lock, Zap, TriangleAlert } from "lucide-react";
import { PLAN_CONFIG } from "../config/konstanten.js";
import { sbStripeCheckoutStarten, sbPlanConfigListe, planConfigAnzeige } from "../lib/supabase.js";
import { Spinner } from "../components/Spinner.jsx";
import IntervallWahl from "../components/IntervallWahl.jsx";

// Nur Administrator/Geschäftsführer können einen Plan wählen oder ein Abo
// verlängern — ein Facharbeiter, der hier auf "Pro wählen, 99 €/Monat"
// stieße, könnte damit nichts anfangen (und sollte vermutlich auch keine
// Preise seiner Firma sehen). Die bekommen deshalb nur den Hinweis, sich an
// ihren Administrator/Geschäftsführer zu wenden, statt der vollen
// Upgrade-Auswahl.
export function PlanGuard({ firma, children, ressource, rolle, session }) {
  const [laedtPlan, setLaedtPlan] = useState(null); // welcher Plan-Key gerade lädt
  const [fehler,    setFehler]    = useState("");
  // PLAN_CONFIG (Frontend-Konstante) nur als Startwert/Fallback, damit beim
  // ersten Render sofort etwas Sinnvolles steht und ein Netzwerkfehler die
  // Anzeige nicht leer lässt — sobald plan_config aus der DB geladen ist
  // (einzige echte Quelle, siehe sbPlanConfigListe), überschreibt das
  // diesen Startwert.
  const [planConfig, setPlanConfig] = useState(PLAN_CONFIG);
  const [intervall, setIntervall] = useState("monat");

  useEffect(() => {
    sbPlanConfigListe(session).then(rows => {
      if (rows) setPlanConfig(Object.fromEntries(rows.map(r => [r.plan, planConfigAnzeige(r)])));
    });
  }, [session?.access_token]);

  if (!firma) return children;

  // Startet den Stripe-Checkout für Starter/Pro — Enterprise hat bewusst
  // keinen Self-Service-Checkout (siehe stripe-checkout-session), dafür
  // bleibt die mailto-Anfrage.
  async function planWaehlen(planKey) {
    setFehler(""); setLaedtPlan(planKey);
    const { url, fehler: f } = await sbStripeCheckoutStarten(planKey, session, intervall);
    if (!url) { setFehler(f || "Checkout konnte nicht gestartet werden."); setLaedtPlan(null); return; }
    window.location.href = url;
  }

  const trial_abgelaufen = firma.plan === "trial" &&
    firma.trial_ends_at && new Date(firma.trial_ends_at) < new Date();
  const abo_inaktiv = firma.plan_status === "cancelled" ||
    firma.plan_status === "expired";

  if (!trial_abgelaufen && !abo_inaktiv) return children;

  // In der iOS-App gibt es keinen Abo-Kauf (Apples Regeln zu digitalen Käufen):
  // dort für alle nur der Hinweis, nie Preise oder ein Kauf-Knopf
  const iosApp = istIosApp();
  const kannHandeln = !iosApp && (rolle === "administrator" || rolle === "geschaeftsfuehrer");

  if (!kannHandeln) {
    return (
      <div style={{ background:"var(--bg)", minHeight:"100dvh",
        display:"flex", flexDirection:"column", alignItems:"center",
        justifyContent:"center", padding:16,
        paddingTop:"calc(16px + env(safe-area-inset-top))",
        paddingBottom:"calc(16px + env(safe-area-inset-bottom))" }}>
        <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:"var(--muted)" }}><Lock size={40} /></div>
        <div style={{ fontWeight: 600, fontSize:24, color:"var(--text)",
          marginBottom:8, textAlign:"center" }}>
          {trial_abgelaufen ? "Testphase abgelaufen" : "Abo inaktiv"}
        </div>
        <div style={{ color:"var(--text2)", fontSize:14, textAlign:"center",
          maxWidth:320, lineHeight:1.6 }}>
          {iosApp && (rolle === "administrator" || rolle === "geschaeftsfuehrer")
            ? "Der Polaris-Zugang deiner Firma ist derzeit nicht aktiv."
            : "Bitte wende dich an deinen Administrator oder Geschäftsführer, um das zu klären."}
        </div>
      </div>
    );
  }

  return (
    <div style={{ background:"var(--bg)", minHeight:"100dvh",
      display:"flex", flexDirection:"column", alignItems:"center",
      justifyContent:"center", padding:16,
      paddingTop:"calc(16px + env(safe-area-inset-top))",
      paddingBottom:"calc(16px + env(safe-area-inset-bottom))" }}>
      <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:"var(--muted)" }}><Lock size={40} /></div>
      <div style={{ fontWeight: 600, fontSize:24, color:"var(--text)",
        marginBottom:8, textAlign:"center" }}>
        {trial_abgelaufen ? "Testphase abgelaufen" : "Abo inaktiv"}
      </div>
      <div style={{ color:"var(--text2)", fontSize:14, textAlign:"center",
        maxWidth:320, marginBottom:20, lineHeight:1.6 }}>
        {trial_abgelaufen
          ? "Deine 14-tägige Testphase ist beendet. Wähle einen Plan um weiterzumachen."
          : "Dein Abo ist nicht mehr aktiv. Bitte erneuere dein Abonnement."}
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:12,
        width:"100%", maxWidth:340 }}>
        <IntervallWahl wert={intervall} onChange={setIntervall} />
        {[
          { key:"starter",    label:planConfig.starter.label,    preis:(intervall === "jahr" && planConfig.starter.preisJahr) || planConfig.starter.preis,
            features:`${planConfig.starter.inklusiveBaustellen} Baustellen inklusive, je weitere ${planConfig.starter.preisJeWeitere}` },
          { key:"pro",        label:planConfig.pro.label,        preis:(intervall === "jahr" && planConfig.pro.preisJahr) || planConfig.pro.preis,
            features:`${planConfig.pro.inklusiveBaustellen} Baustellen inklusive, je weitere ${planConfig.pro.preisJeWeitere}, + KI-Features & Kundenportal` },
          ...(planConfig.bauunternehmen ? [{ key:"bauunternehmen", label:planConfig.bauunternehmen.label, preis:(intervall === "jahr" && planConfig.bauunternehmen.preisJahr) || planConfig.bauunternehmen.preis,
            features:`${planConfig.bauunternehmen.inklusiveBaustellen} Baustellen inklusive, je weitere ${planConfig.bauunternehmen.preisJeWeitere}` }] : []),
          { key:"enterprise", label:planConfig.enterprise.label, preis:planConfig.enterprise.preis,
            features:"Unbegrenzte Baustellen, individuelle Vereinbarung" },
        ].map(p => (
          <div key={p.key} style={{ background:"var(--surface)", borderRadius:14,
            padding:"12px 20px", border:`2px solid ${p.key === "pro" ? "var(--yellow)" : "var(--border)"}` }}>
            <div style={{ display:"flex", justifyContent:"space-between",
              alignItems:"center", marginBottom:8 }}>
              <div style={{ fontWeight: 600, fontSize:16, color:"var(--text)" }}>
                {p.label}
              </div>
              <div style={{ fontWeight: 600, color:"var(--yellow)" }}>{p.preis}</div>
            </div>
            <div style={{ color:"var(--muted)", fontSize:12, marginBottom:8 }}>
              {p.features}
            </div>
            <button
              disabled={laedtPlan !== null}
              onClick={() => p.key === "enterprise"
                ? window.location.href = "mailto:gk@koeven.de?subject=Enterprise-Plan&body=Wir%20interessieren%20uns%20für%20den%20Enterprise-Plan."
                : planWaehlen(p.key)}
              style={{ width:"100%",
                background: p.key === "pro" ? "var(--yellow)" : "var(--surface2)",
                color: p.key === "pro" ? "var(--auf-haupt)" : "var(--text)",
                border:"none", borderRadius:10, padding:12, fontWeight: 600,
                cursor: laedtPlan !== null ? "default" : "pointer", fontFamily:"inherit",
                opacity: laedtPlan !== null && laedtPlan !== p.key ? 0.5 : 1,
                display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
              {laedtPlan === p.key
                ? <Spinner size={14} />
                : p.key === "pro" ? <><Zap size={14} /> Pro wählen</> : `${p.label} wählen`}
            </button>
          </div>
        ))}
      </div>

      {fehler && (
        <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
          padding:"8px 16px", marginTop:16, fontSize:13, maxWidth:340,
          display:"flex", alignItems:"center", gap:8 }}>
          <TriangleAlert size={14} /> {fehler}
        </div>
      )}
    </div>
  );
}
