import { useState, useEffect } from "react";
import { istIosApp } from "../lib/plattform.js";
import { Building2, MapPin, User, Phone, Euro, RefreshCw, Pencil, Plus, CircleX, Trash2, ChevronLeft, ChevronRight, Lock, CreditCard, TriangleAlert, Check } from "lucide-react";
import IntervallWahl from "../components/IntervallWahl.jsx";
import { sbClientMitToken, sbSubSpeichern, sbSubLoeschen, sbStripeCheckoutStarten, sbStripePortalOeffnen, sbPlanConfigListe, planConfigAnzeige } from "../lib/supabase.js";
import { ALLE_GEWERKE, ONBOARDING_KEY, PLAN_CONFIG, PLAN_STATUS_LABEL } from "../config/konstanten.js";
import { Chip } from "../components/Chip.jsx";
import { Label, inputStyle } from "../components/Label.jsx";
import { SwipeToDelete } from "../components/SwipeToDelete.jsx";
import { Spinner } from "../components/Spinner.jsx";
import { useFormularSchutz } from "../hooks/useUngespeichert.js";

export function FirmenView({ owneFirma, setEigeneFirma, subs, setSubs, onOnboardingReset, session = null, firmaId = null, firma = null, projekte = [] }) {
  const [screen, setScreen]     = useState("home"); // home | eigene | subs | subEdit
  const [editSub, setEditSub]   = useState(null);
  const [editOwn, setEditOwn]   = useState(false);
  const [tmpFirma, setTmpFirma] = useState(owneFirma);
  const [speichern, setSpeichern] = useState(false);
  const [speicherFehler, setSpeicherFehler] = useState("");
  // Rückfrage beim Zurückgehen mit ungespeicherten Firmendaten bzw. Nachunternehmer-Angaben
  const schutzEigene = useFormularSchutz(tmpFirma, { titel: "Das Formular Firmendaten", aktiv: screen === "eigene", basisSchluessel: screen });
  const schutzSub = useFormularSchutz(editSub, { titel: "Der Nachunternehmer", aktiv: screen === "subEdit", basisSchluessel: `${screen}:${editSub?.id ?? "neu"}` });
  const zurueck = async () => { if (await schutzEigene.pruefen() && await schutzSub.pruefen()) setScreen("home"); };
  // PLAN_CONFIG nur als Startwert/Fallback — siehe PlanGuard.jsx für
  // dieselbe Begründung, einzige echte Quelle ist plan_config in der DB.
  const [planConfig, setPlanConfig] = useState(PLAN_CONFIG);
  const [intervall, setIntervall] = useState("monat");

  useEffect(() => {
    sbPlanConfigListe(session).then(rows => {
      if (rows) setPlanConfig(Object.fromEntries(rows.map(r => [r.plan, planConfigAnzeige(r)])));
    });
  }, [session?.access_token]);
  // Der KI-Key wird bewusst NIE aus der Datenbank geladen/vorausgefüllt
  // (siehe App.jsx: die firmen-Abfrage lässt anthropic_api_key explizit
  // aus) — das Feld ist reines "write-only": leer lassen behält den
  // bestehenden Key, ein neuer Wert überschreibt ihn.
  const [neuerKiKey, setNeuerKiKey] = useState("");
  const [subFehler, setSubFehler] = useState("");
  const [subSpeichert, setSubSpeichert] = useState(false);
  const [abrechnungLaedt, setAbrechnungLaedt] = useState(null); // "portal" | Plan-Key | null
  const [abrechnungFehler, setAbrechnungFehler] = useState("");

  // Checkout (Trial → erstes Abo) oder Portal (alles danach: Zahlungsmittel,
  // Plan wechseln, Overage anpassen, kündigen) — siehe PlanGuard.jsx für
  // dieselbe Logik, hier zusätzlich auch VOR einer Sperre erreichbar, falls
  // jemand proaktiv upgraden will statt erst nach Ablauf der Testphase.
  async function abrechnungOeffnen(planOderPortal) {
    setAbrechnungFehler(""); setAbrechnungLaedt(planOderPortal);
    const { url, fehler } = planOderPortal === "portal"
      ? await sbStripePortalOeffnen(session)
      : await sbStripeCheckoutStarten(planOderPortal, session, intervall);
    if (!url) { setAbrechnungFehler(fehler || "Konnte nicht geöffnet werden."); setAbrechnungLaedt(null); return; }
    window.location.href = url;
  }

  async function subLoeschen(id) {
    setSubs(prev => prev.filter(x => x.id !== id));
    const ok = await sbSubLoeschen(id, session);
    if (!ok) setSubFehler("Subunternehmer konnte nicht auf dem Server gelöscht werden.");
  }

  async function subSpeichern(sub) {
    setSubSpeichert(true);
    setSubFehler("");
    const gespeichert = await sbSubSpeichern(sub, firmaId, session, !sub.id);
    if (!gespeichert) {
      setSubFehler("Subunternehmer konnte nicht auf dem Server gespeichert werden.");
      setSubSpeichert(false);
      return;
    }
    setSubs(prev => sub.id
      ? prev.map(s => s.id === sub.id ? gespeichert : s)
      : [...prev, gespeichert]);
    setSubSpeichert(false);
    setScreen("home");
  }

  async function firmaSpeichern() {
    setEigeneFirma(tmpFirma);

    // Bei echtem Login (mit firmaId aus Supabase) auch in der Datenbank
    // aktualisieren — sonst gehen Änderungen beim nächsten Login/Gerät
    // wieder verloren, weil sie nur lokal im State standen.
    if (session?.access_token && firmaId) {
      setSpeichern(true); setSpeicherFehler("");
      try {
        const client = sbClientMitToken(session);
        const payload = {
          name:              tmpFirma.name || "",
          adresse:           tmpFirma.strasse || "",
          plz:               tmpFirma.plz || "",
          ort:               tmpFirma.ort || "",
          telefon:           tmpFirma.telefon || "",
          email:             tmpFirma.email || "",
          steuernummer:      tmpFirma.steuernummer || "",
          logo_url:          tmpFirma.logo || null,
          geschaeftsfuehrer: tmpFirma.geschaeftsfuehrer || "",
          gewerke:           tmpFirma.gewerke || [],
          pin_pflicht:       !!tmpFirma.pin_pflicht,
        };
        if (neuerKiKey.trim()) payload.anthropic_api_key = neuerKiKey.trim();
        const { error } = await client.from("firmen").update(payload).eq("id", firmaId);
        if (error) {
          setSpeicherFehler("Änderungen konnten nicht auf dem Server gespeichert werden.");
        }
        // Rechnungsdaten für die E-Rechnung in eigener Spalte, damit ein noch
        // nicht ausgeführtes SQL-Update die übrigen Firmendaten nicht blockiert.
        if (tmpFirma.rechnung) {
          const { error: e2 } = await client.from("firmen").update({ rechnung_stammdaten: tmpFirma.rechnung }).eq("id", firmaId);
          if (e2 && !error) setSpeicherFehler("Rechnungsdaten nicht gespeichert. Bitte das SQL-Update „E-Rechnung“ ausführen.");
        }
      } catch {
        setSpeicherFehler("Netzwerkfehler beim Speichern.");
      }
      setSpeichern(false);
    }

    setNeuerKiKey("");
    setScreen("home");
  }

  return (
    <div>
      {/* Home */}
      {screen === "home" && (
        <>
          {/* Eigene Firma Karte (Desktop: mit Abo zusammen eine Tafel) */}
          <div className="listen-gruppe desk-abstand">
          <div onClick={() => { setTmpFirma({...owneFirma}); setScreen("eigene"); }}
            style={{ background: "var(--surface)", borderRadius:14, padding:"12px 20px", marginBottom:12,
              border:`2px solid ${'var(--yellow)'}`, cursor:"pointer" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <div>
                <div style={{ color: "var(--muted)", fontSize:12, marginBottom:2,
                  display:"flex", alignItems:"center", gap:4 }}><Building2 size={11} /> Eigenes Unternehmen</div>
                <div style={{ color: "var(--text)", fontWeight: 600, fontSize:16 }}>{owneFirma.name || "Firma hinterlegen"}</div>
                {owneFirma.ort && <div style={{ color: "var(--muted)", fontSize:12, marginTop:2,
                  display:"flex", alignItems:"center", gap:4 }}><MapPin size={11} /> {owneFirma.plz} {owneFirma.ort}</div>}
                {owneFirma.gewerke?.length > 0 && (
                  <div style={{ display:"flex", gap:4, flexWrap:"wrap", marginTop:8 }}>
                    {owneFirma.gewerke.map(k => {
                      const g = ALLE_GEWERKE.find(x=>x.key===k);
                      return g ? <Chip key={k} icon={g.icon} label={g.label} /> : null;
                    })}
                  </div>
                )}
              </div>
              <div style={{ color: "var(--muted)", display:"flex" }}><ChevronRight size={20} /></div>
            </div>
          </div>

          {/* Abo & Abrechnung — eigene Karte statt im Formular "Eigenes
              Unternehmen" versteckt, nur sichtbar, wenn eine echte (nicht
              Demo-) Firma mit Session geladen ist. */}
          {firma?.id && session && (
            <div onClick={() => setScreen("abo")}
              style={{ background: "var(--surface)", borderRadius:14, padding:"12px 20px", marginBottom:16,
                border:"1px solid var(--border)", cursor:"pointer" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div>
                  <div style={{ color: "var(--muted)", fontSize:12, marginBottom:2,
                    display:"flex", alignItems:"center", gap:4 }}><CreditCard size={11} /> Abo &amp; Abrechnung</div>
                  <div style={{ color: "var(--text)", fontWeight: 600, fontSize:16,
                    display:"flex", alignItems:"center", gap:8 }}>
                    {planConfig[firma.plan]?.label || firma.plan || "—"}
                    {firma.plan_status && firma.plan_status !== "active" && (() => {
                      const s = PLAN_STATUS_LABEL[firma.plan_status] || { label: firma.plan_status, farbe:"var(--muted)" };
                      return (
                        <span style={{ color:s.farbe, fontWeight: 600, fontSize:12,
                          border:`1px solid ${s.farbe}`, borderRadius:999, padding:"1px 8px" }}>
                          {s.label}
                        </span>
                      );
                    })()}
                  </div>
                </div>
                <div style={{ color: "var(--muted)", display:"flex" }}><ChevronRight size={20} /></div>
              </div>
            </div>
          )}
          </div>

          {/* Subunternehmer */}
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
            <div style={{ color: "var(--text)", fontWeight: 600 }}>Subunternehmer ({subs.length})</div>
            <button onClick={() => { setEditSub({ id:null, name:"", gewerke:[], kontakt:"", telefon:"", email:"", status:"aktiv", stundensatz:0 }); setScreen("subEdit"); }}
              style={{ background: "var(--yellow)", color:"#1C2027", border:"none", borderRadius:9,
                padding:"8px 16px", fontWeight: 600, cursor:"pointer", fontSize:13,
                display:"flex", alignItems:"center", gap:4 }}>
              <Plus size={13} /> Sub
            </button>
          </div>

          {subFehler && (
            <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
              padding:"8px 16px", marginBottom:8, fontSize:12,
              border:"1px solid var(--red)" }}>
              {subFehler}
            </div>
          )}

          {subs.length === 0 ? (
            <div className="desk-leer" style={{ background: "var(--surface)", borderRadius:12, padding:16, textAlign:"center" }}>
              <div style={{ display:"flex", justifyContent:"center", color:"var(--muted)" }}><Building2 size={28} /></div>
              <div style={{ color: "var(--muted)", marginTop:8 }}>Noch keine Subunternehmer angelegt.</div>
            </div>
          ) : subs.map(s => (
            <SwipeToDelete key={s.id} style={{ marginBottom:8 }}
              onDelete={() => subLoeschen(s.id)}
              onClick={() => { setEditSub({...s}); setScreen("subEdit"); }}>
            <div
              style={{ background: "var(--surface)", borderRadius:11, padding:"8px 16px",
                border:`1.5px solid ${s.status==="aktiv" ? "var(--border)" : "var(--red)"}`, cursor:"pointer" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                <div style={{ flex:1 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <div style={{ color: "var(--text)", fontWeight: 600 }}>{s.name}</div>
                    <div style={{ background: s.status==="aktiv" ? "var(--green)" : "var(--red)",
                      color:"#fff", fontSize:12, padding:"2px 8px", borderRadius:20 }}>
                      {s.status}
                    </div>
                  </div>
                  <div style={{ color: "var(--muted)", fontSize:12, marginTop:4,
                    display:"flex", alignItems:"center", gap:4 }}><User size={11} /> {s.kontakt} · <Phone size={11} /> {s.telefon}</div>
                  <div style={{ display:"flex", gap:4, flexWrap:"wrap", marginTop:8 }}>
                    {s.gewerke.map(k => {
                      const g = ALLE_GEWERKE.find(x=>x.key===k);
                      return g ? <Chip key={k} icon={g.icon} label={g.label} /> : null;
                    })}
                  </div>
                  {s.stundensatz > 0 && (
                    <div style={{ color: "var(--muted)", fontSize:12, marginTop:4,
                      display:"flex", alignItems:"center", gap:4 }}><Euro size={10} /> {s.stundensatz} €/Std.</div>
                  )}
                </div>
                <div style={{ color: "var(--muted)", display:"flex" }}><ChevronRight size={17} /></div>
              </div>
            </div>
            </SwipeToDelete>
          ))}

          {/* Onboarding zurücksetzen */}
          {onOnboardingReset && (
            <div style={{ marginTop:24, borderTop:`1px solid ${'var(--border)'}`, paddingTop:16 }}>
              <button onClick={() => {
                  if (window.confirm("Onboarding zurücksetzen? Die App startet beim nächsten Laden neu mit dem Einrichtungsassistenten.")) {
                    localStorage.removeItem(ONBOARDING_KEY);
                    onOnboardingReset();
                  }
                }}
                className="desk-knopf-auto"
                style={{ width:"100%", background: "var(--border)", color: "var(--muted)",
                  border:`1px solid ${'var(--border)'}`, borderRadius:10, padding:12,
                  cursor:"pointer", fontSize:13,
                  display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                <RefreshCw size={13} /> Einrichtungsassistent erneut starten
              </button>
            </div>
          )}
        </>
      )}

      {/* Eigene Firma bearbeiten */}
      {screen === "eigene" && (
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:12 }}>
            <button onClick={zurueck}
              style={{ background: "var(--border)", border:"none", color: "var(--text)", borderRadius:8,
                padding:"8px 12px", cursor:"pointer", display:"flex" }}><ChevronLeft size={16} /></button>
            <div style={{ color: "var(--yellow)", fontWeight: 600, fontSize:16,
              display:"flex", alignItems:"center", gap:8 }}><Building2 size={15} /> Eigenes Unternehmen</div>
          </div>

          {[
            ["Firmenname",          "name",              "Bauunternehmen GmbH"],
            ["Geschäftsführer",     "geschaeftsfuehrer", "Max Mustermann"],
            ["Straße + Nr.",        "strasse",           "Musterstraße 12"],
            ["PLZ",                 "plz",               "80331"],
            ["Ort",                 "ort",               "München"],
            ["Telefon",             "telefon",           "+49 89 123456"],
            ["E-Mail",              "email",             "info@firma.de"],
            ["Steuernummer",        "steuernummer",      "123/456/78900"],
          ].map(([label, key, ph]) => (
            <div key={key} style={{ marginBottom:8 }}>
              <Label>{label}</Label>
              <input value={tmpFirma[key]||""} onChange={e => setTmpFirma(p=>({...p,[key]:e.target.value}))}
                placeholder={ph} style={inputStyle()} />
            </div>
          ))}

          {/* Rechnungsdaten für E-Rechnung (XRechnung) */}
          <div style={{ fontWeight:600, fontSize:14, margin:"16px 0 4px" }}>Rechnungsdaten für E-Rechnung</div>
          <div style={{ color:"var(--muted)", fontSize:12, marginBottom:8 }}>Pflicht für XRechnung: IBAN, Ansprechpartner, Telefon und E-Mail. Die USt-IdNr. ersetzt die Steuernummer in der Rechnung und ist bei § 13b nötig.</div>
          {[
            ["USt-IdNr.",               "ust_id",          "DE123456789"],
            ["IBAN",                    "iban",            "DE02 1203 0000 0000 2020 51"],
            ["BIC",                     "bic",             "BYLADEM1001"],
            ["Kontoinhaber",            "kontoinhaber",    "Bauunternehmen GmbH"],
            ["Ansprechpartner Rechnung","ansprechpartner", "Max Mustermann"],
            ["E-Mail für Rechnungen",   "email",           "rechnung@firma.de"],
          ].map(([label, key, ph]) => (
            <div key={"r-" + key} style={{ marginBottom:8 }}>
              <Label>{label}</Label>
              <input value={tmpFirma.rechnung?.[key]||""} onChange={e => setTmpFirma(p=>({...p, rechnung: { ...(p.rechnung || {}), [key]: e.target.value }}))}
                placeholder={ph} style={inputStyle()} />
            </div>
          ))}

          {/* KI-Anbindung — write-only: der bestehende Key wird nie geladen/
              angezeigt, nur ein neu eingegebener Wert wird beim Speichern
              übernommen. Wird serverseitig für alle KI-Funktionen (z.B.
              KI-Tagesabschluss) genutzt, erreicht den Browser sonst nie. */}
          <div style={{ marginBottom:16 }}>
            <Label>Anthropic API-Key (für KI-Funktionen)</Label>
            <input type="password" value={neuerKiKey}
              onChange={e => setNeuerKiKey(e.target.value)}
              placeholder="sk-ant-… (leer lassen = unverändert)"
              autoComplete="off" style={inputStyle()} />
            <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>
              Wird nur zum Speichern übertragen, aus Sicherheitsgründen nie wieder angezeigt.
              Ohne eigenen Key funktionieren KI-Funktionen wie der KI-Tagesabschluss nicht.
            </div>
          </div>

          {/* Gewerke */}
          <div style={{ marginBottom:16 }}>
            <Label>Ausgeführte Gewerke</Label>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginTop:8 }}>
              {ALLE_GEWERKE.map(g => {
                const aktiv = (tmpFirma.gewerke||[]).includes(g.key);
                return (
                  <div key={g.key} onClick={() => setTmpFirma(p => ({
                    ...p, gewerke: aktiv
                      ? p.gewerke.filter(x=>x!==g.key)
                      : [...(p.gewerke||[]), g.key]
                  }))}
                    style={{ background: aktiv ? "var(--surface2)" : "var(--border)",
                      border:`2px solid ${aktiv ? "var(--yellow)" : "transparent"}`,
                      borderRadius:9, padding:"8px 12px", cursor:"pointer",
                      display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:16 }}>{g.icon}</span>
                    <span style={{ color: aktiv ? "var(--text)" : "var(--muted)", fontSize:12, fontWeight: aktiv ? 700 : 400 }}>{g.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* App-Sperre für alle Mitarbeiter erzwingen */}
          <div style={{ background:"var(--surface2)", border:"1px solid var(--border)",
            borderRadius:10, padding:"12px 16px", marginBottom:16 }}>
            <div onClick={() => setTmpFirma(p => ({ ...p, pin_pflicht: !p.pin_pflicht }))}
              style={{ display:"flex", justifyContent:"space-between", alignItems:"center", cursor:"pointer" }}>
              <div style={{ color:"var(--text)", fontWeight: 600, fontSize:13,
                display:"flex", alignItems:"center", gap:8 }}>
                <Lock size={14} /> 4-stelliger App-Code verpflichtend
              </div>
              <div style={{ width:38, height:22, borderRadius:11,
                background: tmpFirma.pin_pflicht ? "var(--yellow)" : "var(--border)",
                position:"relative", transition:"background 0.15s", flexShrink:0 }}>
                <div style={{ width:18, height:18, borderRadius:9, background:"#fff",
                  position:"absolute", top:2, left: tmpFirma.pin_pflicht ? 18 : 2,
                  transition:"left 0.15s" }} />
              </div>
            </div>
            <div style={{ color:"var(--muted)", fontSize:12, marginTop:8, lineHeight:1.5 }}>
              Aktiv: alle Mitarbeiter (außer Administratoren) müssen bei der Anmeldung
              einen 4-stelligen App-Code einrichten, bevor sie die App nutzen können —
              ohne diese Option ist die Einrichtung freiwillig.
            </div>
          </div>

          {speicherFehler && (
            <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
              padding:"8px 16px", marginBottom:8, fontSize:12,
              border:"1px solid var(--red)",
              display:"flex", alignItems:"center", gap:8 }}>
              <CircleX size={13} /> {speicherFehler}
            </div>
          )}

          <button onClick={firmaSpeichern} disabled={speichern}
            style={{ width:"100%", background: "var(--yellow)", color:"#1C2027", border:"none",
              borderRadius:10, padding:16, fontWeight: 600, cursor:"pointer", fontSize:16,
              display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
            {speichern ? <><Spinner size={14} /> Speichert…</> : "Speichern"}
          </button>
        </div>
      )}

      {/* Abo & Abrechnung — eigener Screen statt kompaktem Umschalter im
          Formular "Eigenes Unternehmen": Status oben (aktueller Plan, ggf.
          Kündigungshinweis, Baustellen-Nutzung, Portal-/Checkout-Button),
          darunter die vollständigen Plan-Karten zum Vergleich. Vor dem
          ersten Checkout sind Starter/Pro direkt wählbar (proaktives
          Upgrade, nicht erst nach Ablauf der Testphase wie in
          PlanGuard.jsx). Danach nur noch der Portal-Link — alles Weitere
          (Plan wechseln, Overage anpassen, kündigen) übernimmt Stripe
          selbst. */}
      {screen === "abo" && firma?.id && session && (
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:12 }}>
            <button onClick={zurueck}
              style={{ background: "var(--border)", border:"none", color: "var(--text)", borderRadius:8,
                padding:"8px 12px", cursor:"pointer", display:"flex" }}><ChevronLeft size={16} /></button>
            <div style={{ color: "var(--yellow)", fontWeight: 600, fontSize:16,
              display:"flex", alignItems:"center", gap:8 }}><CreditCard size={15} /> Abo &amp; Abrechnung</div>
          </div>

          <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12,
            padding:16, marginBottom:20 }}>
            <div style={{ color:"var(--muted)", fontSize:12, marginBottom:8,
              display:"flex", alignItems:"center", flexWrap:"wrap", gap:8 }}>
              Aktueller Plan: <strong style={{ color:"var(--text)" }}>{planConfig[firma.plan]?.label || firma.plan || "—"}</strong>
              {firma.plan === "trial" && firma.trial_ends_at &&
                ` · Testphase bis ${new Date(firma.trial_ends_at).toLocaleDateString("de-DE")}`}
              {firma.plan_status && (() => {
                const s = PLAN_STATUS_LABEL[firma.plan_status] || { label: firma.plan_status, farbe:"var(--muted)" };
                return (
                  <span style={{ color:s.farbe, fontWeight: 600, fontSize:12,
                    border:`1px solid ${s.farbe}`, borderRadius:999, padding:"1px 8px" }}>
                    {s.label}
                  </span>
                );
              })()}
            </div>

            <div style={{ color:"var(--muted)", fontSize:12, marginBottom:4 }}>
              Baustellen genutzt: <strong style={{ color:"var(--text)" }}>
                {projekte.length}{firma.max_baustellen != null ? ` / ${firma.max_baustellen}` : " (unbegrenzt)"}
              </strong>
            </div>

            {/* Nur bei aktivem, nicht gekündigtem Abo — bei einer
                Kündigung zum Periodenende steht ohnehin derselbe Termin
                schon im roten Hinweis darunter ("läuft am ... aus"), eine
                zweite Anzeige desselben Datums wäre redundant. */}
            {firma.stripe_subscription_id && !firma.plan_ends_at && firma.plan_naechste_abrechnung && (
              <div style={{ color:"var(--muted)", fontSize:12, marginBottom:12 }}>
                Nächste Abrechnung: <strong style={{ color:"var(--text)" }}>
                  {new Date(firma.plan_naechste_abrechnung).toLocaleDateString("de-DE")}
                </strong>
              </div>
            )}

            {firma.plan_ends_at && (
              <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:9,
                padding:"8px 12px", marginBottom:12, fontSize:12 }}>
                Gekündigt — läuft am {new Date(firma.plan_ends_at).toLocaleDateString("de-DE")} aus
              </div>
            )}

            {/* iOS-App: kein Abo-Kauf und keine Abo-Verwaltung (Apples Regeln) */}
            {istIosApp() ? null : firma.stripe_subscription_id ? (
              <button onClick={() => abrechnungOeffnen("portal")} disabled={abrechnungLaedt !== null}
                style={{ width:"100%", background:"var(--yellow)", color:"var(--auf-haupt)", border:"none", borderRadius:8,
                  padding:"8px 16px", cursor: abrechnungLaedt ? "default" : "pointer", fontWeight: 600,
                  fontSize:13, fontFamily:"inherit", display:"flex", alignItems:"center",
                  justifyContent:"center", gap:8 }}>
                {abrechnungLaedt === "portal" ? <Spinner size={13} /> : <>Zahlungsmittel, Plan & Kündigung verwalten</>}
              </button>
            ) : (
              <>
              <IntervallWahl wert={intervall} onChange={setIntervall} />
              <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                {["starter", "pro", "bauunternehmen"].filter(k => planConfig[k]).map(k => (
                  <button key={k} onClick={() => abrechnungOeffnen(k)} disabled={abrechnungLaedt !== null}
                    style={{ flex:"1 1 200px", background: k === "pro" ? "var(--yellow)" : "var(--surface2)",
                      color: k === "pro" ? "var(--auf-haupt)" : "var(--text)",
                      border:"1px solid var(--border)", borderRadius:8, padding:"8px 12px",
                      cursor: abrechnungLaedt ? "default" : "pointer", fontWeight: 600, fontSize:13,
                      fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                    {abrechnungLaedt === k ? <Spinner size={13} /> : `${planConfig[k].label} wählen — ${(intervall === "jahr" && planConfig[k].preisJahr) || planConfig[k].preis}`}
                  </button>
                ))}
              </div>
              </>
            )}

            {abrechnungFehler && (
              <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:8,
                padding:"8px 12px", fontSize:12, marginTop:8, display:"flex", alignItems:"center", gap:8 }}>
                <TriangleAlert size={12} />{abrechnungFehler}
              </div>
            )}
          </div>

          <div style={{ display:"flex", justifyContent:"center", marginBottom:12 }}>
            <div style={{ color:"var(--green)", fontSize:12, fontWeight: 600,
              display:"flex", alignItems:"center", gap:8 }}>
              <Check size={14} /> Keine Mindestlaufzeit, monatlich kündbar
            </div>
          </div>

          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            {["starter", "pro", "bauunternehmen", "enterprise"].filter(k => planConfig[k]).map(k => {
              const p = planConfig[k];
              // Solange kein kostenpflichtiger Plan aktiv ist (Trial), wird
              // Pro als Empfehlung hervorgehoben — sobald die Firma
              // tatsächlich einen Plan gebucht hat, weicht das der
              // Markierung des wirklich aktiven Plans.
              const istAktiv = k === firma.plan;
              const istEmpfohlen = !["starter", "pro", "bauunternehmen"].includes(firma.plan) && k === "pro";
              const hervorgehoben = istAktiv || istEmpfohlen;
              return (
                <div key={k} style={{ background:"var(--surface)", borderRadius:14,
                  padding:"16px 16px", border:`2px solid ${hervorgehoben ? "var(--yellow)" : "var(--border)"}`,
                  position:"relative" }}>
                  {hervorgehoben && (
                    <div style={{ position:"absolute", top:-10, right:16, background:"var(--yellow)",
                      color:"var(--auf-haupt)", fontSize:12, fontWeight: 600, padding:"4px 12px", borderRadius:999 }}>
                      {istAktiv ? "DERZEIT AKTIV" : "AM BELIEBTESTEN"}
                    </div>
                  )}
                  <div style={{ display:"flex", justifyContent:"space-between",
                    alignItems:"center", marginBottom:12 }}>
                    <div style={{ fontWeight: 600, fontSize:16, color:"var(--text)",
                      display:"flex", alignItems:"center", gap:8 }}>
                      <span>{p.icon}</span>{p.label}
                    </div>
                    <div style={{ fontWeight: 600, color:"var(--yellow)", fontSize:13 }}>{p.preis}</div>
                  </div>
                  <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                    {p.features.map((f, i) => (
                      <div key={i} style={{ display:"flex", alignItems:"flex-start", gap:8,
                        color:"var(--text2)", fontSize:13, lineHeight:1.4 }}>
                        <Check size={13} style={{ color:"var(--green)", marginTop:2, flexShrink:0 }} />
                        {f}
                      </div>
                    ))}
                  </div>
                  {k === "enterprise" && (
                    <button onClick={() => window.location.href = "mailto:gk@koeven.de?subject=Enterprise-Plan&body=Wir%20interessieren%20uns%20für%20den%20Enterprise-Plan."}
                      style={{ width:"100%", background:"var(--surface2)", color:"var(--text)",
                        border:"1px solid var(--border)", borderRadius:8, padding:"8px 12px", marginTop:12,
                        cursor:"pointer", fontWeight: 600, fontSize:13, fontFamily:"inherit" }}>
                      Kontakt aufnehmen
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub bearbeiten / anlegen */}
      {screen === "subEdit" && editSub && (
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:12 }}>
            <button onClick={zurueck}
              style={{ background: "var(--border)", border:"none", color: "var(--text)", borderRadius:8,
                padding:"8px 12px", cursor:"pointer", display:"flex" }}><ChevronLeft size={16} /></button>
            <div style={{ color: "var(--yellow)", fontWeight: 600, fontSize:16,
              display:"flex", alignItems:"center", gap:8 }}>
              {editSub.id ? <><Pencil size={14} /> Subunternehmer</> : <><Plus size={14} /> Neuer Subunternehmer</>}
            </div>
          </div>

          {[
            ["Firmenname *",     "name",     "Elektro Huber GmbH"],
            ["Ansprechpartner",  "kontakt",  "Max Mustermann"],
            ["Telefon",          "telefon",  "+49 89 123456"],
            ["E-Mail",           "email",    "info@firma.de"],
          ].map(([label, key, ph]) => (
            <div key={key} style={{ marginBottom:8 }}>
              <Label>{label}</Label>
              <input value={editSub[key]||""} onChange={e => setEditSub(p=>({...p,[key]:e.target.value}))}
                placeholder={ph} style={inputStyle()} />
            </div>
          ))}

          <div style={{ marginBottom:8 }}>
            <Label>Stundensatz (€)</Label>
            <input type="number" value={editSub.stundensatz||""} onChange={e => setEditSub(p=>({...p,stundensatz:+e.target.value}))}
              placeholder="85" style={inputStyle()} />
          </div>

          {/* Status */}
          <div style={{ marginBottom:12 }}>
            <Label>Status</Label>
            <div style={{ display:"flex", gap:8, marginTop:8 }}>
              {["aktiv","inaktiv","gesperrt"].map(s => (
                <button key={s} onClick={() => setEditSub(p=>({...p,status:s}))}
                  style={{ flex:1, background: editSub.status===s ? "var(--yellow)" : "var(--border)",
                    color: editSub.status===s ? "#1C2027" : "var(--muted)",
                    border:"none", borderRadius:8, padding:12, cursor:"pointer",
                    fontWeight: editSub.status===s ? 700 : 400, fontSize:12 }}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Gewerke des Subs */}
          <div style={{ marginBottom:16 }}>
            <Label>Gewerke dieses Subunternehmers</Label>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginTop:8 }}>
              {ALLE_GEWERKE.map(g => {
                const aktiv = (editSub.gewerke||[]).includes(g.key);
                return (
                  <div key={g.key} onClick={() => setEditSub(p => ({
                    ...p, gewerke: aktiv
                      ? p.gewerke.filter(x=>x!==g.key)
                      : [...(p.gewerke||[]), g.key]
                  }))}
                    style={{ background: aktiv ? "var(--surface2)" : "var(--border)",
                      border:`2px solid ${aktiv ? "var(--blue)" : "transparent"}`,
                      borderRadius:9, padding:"8px 12px", cursor:"pointer",
                      display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:16 }}>{g.icon}</span>
                    <span style={{ color: aktiv ? "var(--text)" : "var(--muted)", fontSize:12, fontWeight: aktiv ? 700 : 400 }}>{g.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {subFehler && (
            <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
              padding:"8px 16px", marginBottom:8, fontSize:12,
              border:"1px solid var(--red)" }}>
              {subFehler}
            </div>
          )}

          <div style={{ display:"flex", gap:12 }}>
            {editSub.id && (
              <button onClick={() => { subLoeschen(editSub.id); setScreen("home"); }}
                style={{ background:"var(--rbg)", color: "var(--red)", border:`1px solid ${'var(--red)'}`,
                  borderRadius:10, padding:"12px 16px", cursor:"pointer", display:"flex" }}><Trash2 size={16} /></button>
            )}
            <button onClick={zurueck}
              style={{ flex:1, background: "var(--border)", color: "var(--muted)", border:"none", borderRadius:10, padding:12, cursor:"pointer" }}>
              Abbrechen
            </button>
            <button disabled={!editSub.name || subSpeichert} onClick={() => subSpeichern(editSub)}
              style={{ flex:2, background: editSub.name ? "var(--yellow)" : "var(--border)",
                color: editSub.name ? "#1C2027" : "var(--muted)",
                border:"none", borderRadius:10, padding:12, fontWeight: 600, cursor:"pointer", fontSize:16,
                display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
              {subSpeichert ? <><Spinner size={14} /> Speichert…</> : "Speichern"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
