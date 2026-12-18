import { projektAusDb } from "./lib/projekt.js";
import React, { useState, useEffect, useRef, lazy, Suspense } from "react";
import { Bell, LogOut, Plus, MapPin, Hash, TriangleAlert, LayoutGrid, Calculator,
  CircleCheckBig, NotebookPen, Users, Clock, Ellipsis, ChevronRight, ChevronLeft,
  Building2, Calendar, Euro, CloudSun, ChartColumn, FileText, Settings,
  UserCog, RefreshCw, User, Sparkles, FlaskConical, Check, Palmtree, Archive,
  ChartLine, Receipt, Landmark, Wallet, Database, Forklift, FileSignature, CalendarRange, ShieldCheck, Grid3x3, Truck, HardHat } from "lucide-react";
import { useIstDesktop, setzeNurApp } from "./hooks/useIstDesktop.js";
import { useGeraete } from "./hooks/useGeraete.js";
import { useFirmaTabelle } from "./hooks/useFirmaTabelle.js";
import { terminListe, dringend, abnahmeJeProjekt } from "./lib/fristen.js";
import { DesktopShell } from "./components/DesktopShell.jsx";
import { useFirmenUebersicht } from "./hooks/useFirmenUebersicht.js";
import { BaustellenListeView } from "./views/BaustellenListeView.jsx";
import { AngeboteListeView } from "./views/AngeboteListeView.jsx";
import { useTheme } from "./hooks/useTheme.js";
import { useAuth } from "./hooks/useAuth.js";
import { useBackButton } from "./hooks/useBackButton.js";
import { DEFAULT_EINHEITSPREISE, DEFAULT_LV_VORLAGEN, ONBOARDING_KEY, ROLLEN, PROJEKTTYPEN, WEB_ROLLEN, NUR_WEB_TABS, VERWALTUNGS_TABS } from "./config/konstanten.js";
import { usePWA } from "./hooks/usePWA.js";
import { usePushNotifications } from "./hooks/usePushNotifications.js";
import { useOfflineSync } from "./hooks/useOfflineSync.js";
import { useFirmaSpalte } from "./hooks/useFirmaSpalte.js";
import { kalkulationspreiseAbleiten, LEERE_GRUNDLAGEN } from "./lib/kalkulationsgrundlagen.js";
import { sbClientMitToken, SUPABASE_URL, sbAufgabeSpeichern, sbAufgabeLoeschen, sbAufgabeVorschlagen, sbAufgabeVorschlagEntscheiden, sbBerichtSpeichern, sbKolonneSpeichern, sbKolonneLoeschen, sbFirmaParameterSpeichern, sbFirmaStammpositionenSpeichern, sbFirmaAngebotRegelnSpeichern, sbAngebotSpeichern, sbBaufortschrittSpeichern, sbRechnungSpeichern, sbRechnungLoeschen } from "./lib/supabase.js";
import { PasswortSetzenScreen } from "./views/PasswortSetzenScreen.jsx";
import { ErstePinAbfrageScreen } from "./views/ErstePinAbfrageScreen.jsx";
import { EinladungScreen } from "./views/EinladungScreen.jsx";
import { KundenportalScreen } from "./views/KundenportalScreen.jsx";
import { RegieFreigabeScreen } from "./views/RegieFreigabeScreen.jsx";
const BieterPortalScreen = lazy(() => import("./views/BieterPortalScreen.jsx").then(m => ({ default: m.BieterPortalScreen })));
const PlanPortalScreen = lazy(() => import("./views/PlanPortalScreen.jsx").then(m => ({ default: m.PlanPortalScreen })));
import { AngebotAkzeptierenScreen } from "./views/AngebotAkzeptierenScreen.jsx";
import { RegistrierungScreen } from "./views/RegistrierungScreen.jsx";
import { LoginScreen } from "./views/LoginScreen.jsx";
import { PinSperreScreen } from "./views/PinSperreScreen.jsx";
import { RollenBadge } from "./components/RollenBadge.jsx";
import { ThemeToggle } from "./components/ThemeToggle.jsx";
import { OnboardingFlow } from "./views/OnboardingFlow.jsx";
import { ErsteSchritte } from "./components/ErsteSchritte.jsx";
import { HilfeKnopf } from "./components/Hilfe.jsx";
import { hilfeKontextSetzen, oeffneHilfe } from "./lib/hilfeStore.js";
import { ProjektFormular } from "./views/ProjektFormular.jsx";
import { Chip } from "./components/Chip.jsx";
import { SupervisorShell } from "./views/SupervisorShell.jsx";
import { FirmaGesperrtScreen } from "./views/FirmaGesperrtScreen.jsx";
import { Aktenregister } from "./components/Aktenregister.jsx";
import { ProjektInfoStrip } from "./components/ProjektInfoStrip.jsx";
import { PlanGuard } from "./views/PlanGuard.jsx";
import { DashboardView } from "./views/DashboardView.jsx";
import { AufgabenView } from "./views/AufgabenView.jsx";
import { ArchivView } from "./views/ArchivView.jsx";
import { Spinner } from "./components/Spinner.jsx";
import { PWABanner } from "./components/PWABanner.jsx";
import { PushBanner } from "./components/PushBanner.jsx";

// Alles unten: Views, die erst nach Login UND erst beim tatsächlichen
// Öffnen des jeweiligen Tabs gebraucht werden (anders als Dashboard/
// Aufgaben, die praktisch immer die ersten Klicks nach dem Login sind, oder
// Onboarding/Login/ProjektFormular, die auf dem kritischen Erststart-Pfad
// liegen) — lazy statt statisch importiert, damit sie nicht alle im
// initialen Bundle landen. .then(m => ({default: m.X})), weil die Views
// benannte statt default-Exports verwenden; React.lazy() verlangt einen
// default-Export im aufgelösten Modul.
const KalkulationBereich    = React.lazy(() => import("./kalkulation/KalkulationBereich.jsx").then(m => ({ default: m.KalkulationBereich })));
const StempeluhrView        = React.lazy(() => import("./views/StempeluhrView.jsx").then(m => ({ default: m.StempeluhrView })));
const FirmenView            = React.lazy(() => import("./views/FirmenView.jsx").then(m => ({ default: m.FirmenView })));
const GanttView              = React.lazy(() => import("./views/GanttView.jsx").then(m => ({ default: m.GanttView })));
const WeatherView            = React.lazy(() => import("./views/WeatherView.jsx").then(m => ({ default: m.WeatherView })));
const KolonnenView           = React.lazy(() => import("./views/KolonnenView.jsx").then(m => ({ default: m.KolonnenView })));
const TagesbuchView          = React.lazy(() => import("./views/TagesbuchView.jsx").then(m => ({ default: m.TagesbuchView })));
const KiFrageView            = React.lazy(() => import("./views/KiFrageView.jsx").then(m => ({ default: m.KiFrageView })));
const BaustellenAbschlussView = React.lazy(() => import("./views/BaustellenAbschlussView.jsx").then(m => ({ default: m.BaustellenAbschlussView })));
const SimulationView         = React.lazy(() => import("./views/SimulationView.jsx").then(m => ({ default: m.SimulationView })));
const KostenView             = React.lazy(() => import("./views/KostenView.jsx").then(m => ({ default: m.KostenView })));
const FristenView            = React.lazy(() => import("./views/FristenView.jsx").then(m => ({ default: m.FristenView })));
const PlanungView            = React.lazy(() => import("./views/PlanungView.jsx").then(m => ({ default: m.PlanungView })));
const RegieView              = React.lazy(() => import("./views/RegieView.jsx").then(m => ({ default: m.RegieView })));
const GeraeteView            = React.lazy(() => import("./views/GeraeteView.jsx").then(m => ({ default: m.GeraeteView })));
const FinanzenView           = React.lazy(() => import("./views/FinanzenView.jsx").then(m => ({ default: m.FinanzenView })));
const CockpitView            = React.lazy(() => import("./views/CockpitView.jsx").then(m => ({ default: m.CockpitView })));
const LohnView               = React.lazy(() => import("./views/LohnView.jsx").then(m => ({ default: m.LohnView })));
const StundenExportView      = React.lazy(() => import("./views/StundenExportView.jsx").then(m => ({ default: m.StundenExportView })));
const AngebotView            = React.lazy(() => import("./views/AngebotView.jsx").then(m => ({ default: m.AngebotView })));
const AbschnitteView         = React.lazy(() => import("./views/AbschnitteView.jsx").then(m => ({ default: m.AbschnitteView })));
const WareneingangView       = React.lazy(() => import("./views/WareneingangView.jsx").then(m => ({ default: m.WareneingangView })));
const ArbeitsschutzView      = React.lazy(() => import("./views/ArbeitsschutzView.jsx").then(m => ({ default: m.ArbeitsschutzView })));
const BaustelleArbeitsschutzView = React.lazy(() => import("./views/BaustelleArbeitsschutzView.jsx").then(m => ({ default: m.BaustelleArbeitsschutzView })));
const LeistungView           = React.lazy(() => import("./views/LeistungView.jsx").then(m => ({ default: m.LeistungView })));
const RechnungenView         = React.lazy(() => import("./views/RechnungenView.jsx").then(m => ({ default: m.RechnungenView })));
const AdminParameterView     = React.lazy(() => import("./views/AdminParameterView.jsx").then(m => ({ default: m.AdminParameterView })));
const NutzerVerwaltungView   = React.lazy(() => import("./views/NutzerVerwaltungView.jsx").then(m => ({ default: m.NutzerVerwaltungView })));
const MeinProfilView         = React.lazy(() => import("./views/MeinProfilView.jsx").then(m => ({ default: m.MeinProfilView })));
const AbwesenheitenView      = React.lazy(() => import("./views/AbwesenheitenView.jsx").then(m => ({ default: m.AbwesenheitenView })));

// Fallback für den kurzen Moment, in dem einer der obigen Lazy-Chunks noch
// nachlädt — kein Layout-Sprung, einfach ein zentrierter Spinner an der
// Stelle, an der gleich der Tab-Inhalt erscheint.
function TabLadeFallback() {
  return (
    <div style={{ display:"flex", justifyContent:"center", padding:"40px 0" }}>
      <Spinner size={22} />
    </div>
  );
}

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { fehler: null };
  }
  static getDerivedStateFromError(fehler) {
    return { fehler };
  }
  componentDidCatch(fehler, info) {
    // In Produktion könnte hier ein Fehler-Tracking-Dienst angebunden werden.
    // Aktuell bewusst ohne externen Dienst — nur Konsole für lokales Debugging.
    console.error("Polaris Rendering-Fehler:", fehler, info?.componentStack);
  }
  render() {
    if (!this.state.fehler) return this.props.children;
    return (
      <div style={{ background:"var(--bg, #0B1120)", minHeight:"100dvh",
        display:"flex", flexDirection:"column", alignItems:"center",
        justifyContent:"center", padding:17, textAlign:"center" }}>
        <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:"#F5C400" }}><TriangleAlert size={40} /></div>
        <div style={{ color:"#fff", fontWeight:800, fontSize:18,
          marginBottom:6 }}>
          Etwas ist schiefgelaufen
        </div>
        <div style={{ color:"#8B9EC8", fontSize:13, marginBottom:17,
          maxWidth:340, lineHeight:1.5 }}>
          Ein unerwarteter Fehler ist aufgetreten. Deine Daten sind sicher
          gespeichert — ein Neuladen behebt das Problem meistens.
        </div>
        <button onClick={() => window.location.reload()}
          style={{ background:"#F5C400", color:"#1a1200", border:"none",
            borderRadius:12, padding:"14px 28px", fontWeight:800,
            fontSize:15, cursor:"pointer", fontFamily:"inherit",
            display:"flex", alignItems:"center", gap:8 }}>
          <RefreshCw size={15} /> Seite neu laden
        </button>
        {this.state.fehler?.message && (
          <div style={{ color:"#5A6B8C", fontSize:11, marginTop:20,
            maxWidth:320, wordBreak:"break-word" }}>
            {this.state.fehler.message}
          </div>
        )}
      </div>
    );
  }
}

// Sortier-Optionen für "Meine Baustellen" — "zuletzt" lässt die Reihenfolge
// unverändert, da projekte bereits mit created_at.desc von Supabase kommt.
const PROJEKT_SORT_OPTIONEN = [
  { id:"zuletzt", label:"Zuletzt" },
  { id:"name",    label:"Name (A–Z)" },
  { id:"nummer",  label:"Baustellen-Nr." },
];

export default function PolierApp() {
  const theme   = useTheme();
  const auth    = useAuth();
  // Ab 1024 px: Desktop-Layout mit Seitenleiste (components/DesktopShell.jsx).
  const istDesktop = useIstDesktop({ breite: true });
  // Desktop ohne gewählte Baustelle: "cockpit" oder eine Firmen-Seite (Finanzen, Lohn …)
  // #kalkulation in der Adresse öffnet direkt den Kalkulationsbereich (Neuladen, Lesezeichen)
  const [desktopSeite, setDesktopSeite] = useState(() => (typeof location !== "undefined" && location.hash.startsWith("#kalkulation") ? "kalkulation" : "cockpit"));
  // Desktop: aus der Angebotsliste ein bestimmtes Angebot öffnen; Startfrage aus der ⌘K-Suche
  const [angebotOeffnen, setAngebotOeffnen] = useState(null);
  const [kiStartFrage, setKiStartFrage] = useState("");
  const [projekte,      setProjekte]    = useState([]);
  const [projekteLaden, setProjekteLaden] = useState(false);
  // Firmenweite Angebote/Rechnungen für Cockpit und Listen — nur auf dem Desktop geladen
  const firmenDaten = useFirmenUebersicht(istDesktop ? auth.session : null, projekte);
  const [projekteLadeFehler, setProjekteLadeFehler] = useState("");
  const [speicherFehler, setSpeicherFehler] = useState("");

  // ── App-Sperre (PIN) ── Hooks müssen vor jedem bedingten return stehen
  // (Rules of Hooks), deshalb hier ganz oben statt erst beim eigentlichen
  // Einsatz weiter unten.
  const [gesperrt,        setGesperrt]        = useState(false);
  const [pinGeprueftFuer, setPinGeprueftFuer]  = useState(null);
  const versteckSeit = useRef(null);

  const [aktivId,       setAktivId]     = useState(null);
  const [tab,           setTab]         = useState("dashboard");

  // Browser-Zurück mit Baustellen-/Tab-Navigation verbinden — bisher gab es
  // gar kein history.pushState() in der App, ein Klick auf den Browser-
  // Zurück-Pfeil verließ deshalb sofort die Seite statt einen Tab oder die
  // Baustelle zurückzuwechseln. Jede Änderung von aktivId/tab legt jetzt
  // einen Verlaufseintrag an; popstate (Browser-Zurück, Android-Geste)
  // stellt den vorherigen Stand direkt wieder her, ohne die App zu verlassen.
  const historyBereitRef = useRef(false);
  const historySkipRef   = useRef(false);

  useEffect(() => {
    function aufPopState(e) {
      const s = e.state || {};
      historySkipRef.current = true;
      setAktivId(s.aktivId ?? null);
      setTab(s.tab ?? "dashboard");
    }
    window.addEventListener("popstate", aufPopState);
    return () => window.removeEventListener("popstate", aufPopState);
  }, []);

  useEffect(() => {
    if (!historyBereitRef.current) {
      // Erster Lauf: aktuellen Stand ersetzen statt einen Eintrag anlegen —
      // sonst wäre der allererste Zurück-Klick wirkungslos.
      window.history.replaceState({ aktivId, tab }, "");
      historyBereitRef.current = true;
      return;
    }
    if (historySkipRef.current) { historySkipRef.current = false; return; }
    window.history.pushState({ aktivId, tab }, "");
  }, [aktivId, tab]);

  const [aufgabenFilter,setAufgabenFilter] = useState("alle"); // für Dashboard-Sprungziele
  const [aufgabenEditId,setAufgabenEditId] = useState(null);   // Sprung aus Terminplan direkt in eine Aufgabe
  const [zeigeMehr,     setZeigeMehr]    = useState(false);
  const [mehrDragY,     setMehrDragY]    = useState(0);
  const [mehrDragging,  setMehrDragging] = useState(false);
  const mehrDragStartY  = useRef(null);
  const [sbConnected,   setSbConn]      = useState(false);
  const [neuProjekt,    setNeuProjekt]  = useState(false);
  const [editProjekt,   setEditProjekt] = useState(false);
  useBackButton(neuProjekt,  () => setNeuProjekt(false));
  useBackButton(editProjekt, () => setEditProjekt(false));
  const [eigeneFirma,   setEigeneFirma] = useState({ name:"", strasse:"", plz:"", ort:"", telefon:"", email:"", geschaeftsfuehrer:"", steuernummer:"", gewerke:[], logo:null, pin_pflicht:false });
  const [subs,          setSubs]        = useState([]);
  const [homeTab,       setHomeTab]     = useState("projekte");
  const [projektSort,       setProjektSort]       = useState("zuletzt");
  const [projektSortOffen,  setProjektSortOffen]  = useState(false);
  const projektSortRef = useRef(null);
  // Dropdown bei Klick außerhalb schließen — muss vor jedem bedingten
  // return stehen (Rules of Hooks), auch wenn das Dropdown selbst nur auf
  // dem Dashboard ohne aktives Projekt sichtbar ist.
  useEffect(() => {
    if (!projektSortOffen) return;
    function handleClick(e) {
      if (projektSortRef.current && !projektSortRef.current.contains(e.target)) {
        setProjektSortOffen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [projektSortOffen]);
  const [zeitbuchungen, setZeitbuchungen] = useState([]);
  const [einheitspreise,setEinheitspreise]= useState(DEFAULT_EINHEITSPREISE);
  const [lvVorlagen,    setLvVorlagen]    = useState(DEFAULT_LV_VORLAGEN);
  const [angebotVorlage,setAngebotVorlage]= useState(null);
  const [tagebuchVorlage,setTagebuchVorlage]= useState(null);
  const [kalkulationspreise, setKalkulationspreise] = useState([]);
  // Firmenweites Standard-Zuschlagsschema (siehe lib/kalkulation.js +
  // lib/mutterlv.js) — wird bei "Aus Ausschreibung generieren" automatisch
  // auf die als Kostenbasis behandelten Mutter-LV-Preise angewendet.
  const [standardZuschlaege, setStandardZuschlaege] = useState(null);
  // Stammpositionen (Rezeptur je Einheit, siehe lib/stammpositionen.js) —
  // eigene Spalte firmen.stammpositionen (supabase-kalkulation.sql). Wird
  // getrennt vom übrigen Firmen-Datensatz geladen und gespeichert: solange
  // die Spalte in einer Installation noch fehlt, soll nur diese Funktion
  // ausfallen, nicht das Laden der ganzen Firma. null = (noch) nicht geladen
  // bzw. Spalte fehlt → nie zurückschreiben.
  const [stammpositionen, setStammpositionen] = useState([]);
  const [stammpositionenStatus, setStammpositionenStatus] = useState(null); // null | "ok" | "fehlt"
  // Freigaberegeln für Angebote (Kompetenzgrenze Polier, lib/angebotRegeln.js)
  // — eigene Spalte firmen.angebot_regeln, gleiches tolerantes Muster.
  const [angebotRegeln, setAngebotRegeln] = useState(null);
  const [angebotRegelnStatus, setAngebotRegelnStatus] = useState(null);
  // Verhindert, dass der initiale Ladevorgang der Parameter aus Supabase
  // (setzt dieselben Werte, die gerade erst von dort kamen) sie sofort
  // wieder zurückschreibt, bevor der Nutzer überhaupt etwas geändert hat.
  const [parameterGeladen, setParameterGeladen] = useState(false);
  // standard_zuschlaege kommt in einer eigenen Abfrage; vorher nichts speichern,
  // sonst landet null statt der gespeicherten Zuschläge in der Datenbank
  const [zuschlaegeGeladen, setZuschlaegeGeladen] = useState(false);
  const pwa  = usePWA();
  const push = usePushNotifications(projekte, eigeneFirma);
  const offline = useOfflineSync(pwa.online === false ? false : true, sbConnected);

  // Onboarding: gilt als abgeschlossen wenn entweder localStorage es sagt
  // ODER der eingeloggte Nutzer in Supabase bereits einer Firma zugeordnet ist.
  // localStorage allein reicht nicht — bei neuem Gerät/Browser/gelöschtem Cache
  // würde die App sonst fälschlich erneut das Onboarding zeigen, obwohl in der
  // Datenbank längst eine Firma für diesen Nutzer existiert (führt zu
  // wiederholt angelegten Firmen für denselben Account).
  const [onboardingLocal, setOnboardingLocal] = useState(
    () => !!localStorage.getItem(ONBOARDING_KEY)
  );
  const onboardingDone = onboardingLocal || !!auth.profil?.firma_id;

  function setOnboardingDone(val) {
    if (val) localStorage.setItem(ONBOARDING_KEY, "1");
    else localStorage.removeItem(ONBOARDING_KEY);
    setOnboardingLocal(val);
  }

  const [zeigeRegistrierung, setZeigeRegistrierung] = useState(false);
  const [firma,              setFirma]              = useState(null);

  // Einladungs-Token aus URL erkennen (sicher)
  const einladungsToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("einladung")
    : null;

  // Kundenportal-Token aus URL erkennen — komplett unabhängig von Login/
  // Session, da der Bauherr keinen Account hat.
  const kundenportalToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("kunde")
    : null;

  // Regiebericht zum Unterschreiben (1.78) — ebenfalls ohne Konto
  const regieToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("regie")
    : null;

  // Bieterportal (2.18): Nachunternehmer gibt ein Angebot ohne Konto ab
  const bieterToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("bieter")
    : null;

  // Planportal (2.28): Empfänger öffnet Pläne und bestätigt den Empfang ohne Konto
  const planToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("plaene")
    : null;

  // Angebot-Annahme-Token aus URL erkennen — komplett unabhängig von Login/
  // Session, da der Kunde keinen Account hat (siehe Kundenportal-Token oben).
  const angebotFreigabeToken = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("angebot")
    : null;

  // Firma laden wenn eingeloggt — und lokalen eigeneFirma-State (der für
  // PDFs, Onboarding-Anzeige etc. verwendet wird) mit den echten Daten
  // aus der firmen-Tabelle synchronisieren. Ohne dieses Mapping blieb
  // eigeneFirma dauerhaft leer und die App zeigte "Firma hinterlegen"
  // trotz bereits vorhandener Firma in der Datenbank.
  const [firmaLadeFehler, setFirmaLadeFehler] = useState("");
  useEffect(() => {
    // ist_supervisor lädt bewusst keine Firmendaten, selbst wenn das Profil
    // (wie gk@koeven.de) daneben noch firma_id/rolle für die eigene Firma
    // trägt — firma/projekte/subs usw. bleiben dadurch durchgängig leer,
    // nicht nur die SupervisorShell-Weiche in der Render-Logik unten.
    if (auth.profil?.ist_supervisor) return;
    if (auth.profil?.firma_id && auth.session?.access_token) {
      setFirmaLadeFehler("");
      const client = sbClientMitToken(auth.session);
      // Explizite Spaltenliste statt select("*") — anthropic_api_key bewusst
      // ausgeschlossen, damit der KI-Key nie in den Client-State (firma/
      // eigeneFirma) gelangt. Er wird ausschließlich serverseitig in der
      // ki-proxy Edge Function gelesen (siehe supabase/functions/ki-proxy).
      //
      // plan/plan_status/trial_ends_at/plan_ends_at fehlten hier bisher
      // komplett — PlanGuard.jsx weiter unten liest exakt diese vier Felder
      // von firma, um eine abgelaufene Testphase oder ein inaktives Abo zu
      // sperren. Ohne sie war firma.plan im Client immer undefined, die
      // Sperr-Bedingung (firma.plan === "trial" && trial_ends_at < jetzt)
      // also nie erfüllbar — eine abgelaufene Testphase (z.B. Musterbau
      // GmbH (Demo), trial_ends_at 24.09.) sperrte dadurch nie tatsächlich,
      // unabhängig vom echten Datenbankstand.
      client.from("firmen").select("id, name, adresse, plz, ort, telefon, email, steuernummer, logo_url, geschaeftsfuehrer, gewerke, einheitspreise, lv_vorlagen, angebot_vorlage, tagebuch_vorlage, kalkulationspreise, pin_pflicht, gesperrt, plan, plan_status, trial_ends_at, plan_ends_at, plan_naechste_abrechnung, max_baustellen, stripe_customer_id, stripe_subscription_id")
        .eq("id", auth.profil.firma_id)
        .then(({ data: d, error, status }) => {
          if (error) {
            setFirmaLadeFehler(`Firma konnte nicht geladen werden (HTTP ${status}): ${error.message?.slice(0,200) || ""}`);
            return;
          }
          if (d?.[0]) {
            setFirma(d[0]);
            setEigeneFirma(prev => ({
              ...prev,
              name:              d[0].name || "",
              strasse:           d[0].adresse || "",
              plz:               d[0].plz || "",
              ort:               d[0].ort || "",
              telefon:           d[0].telefon || "",
              email:             d[0].email || "",
              steuernummer:      d[0].steuernummer || "",
              logo:              d[0].logo_url || null,
              geschaeftsfuehrer: d[0].geschaeftsfuehrer || "",
              gewerke:           d[0].gewerke || [],
              pin_pflicht:       d[0].pin_pflicht || false,
            }));
            // Leere Liste = neue Firma, die noch nie eigene Parameter
            // gespeichert hat → sinnvolle Beispieldaten statt leerer Liste.
            setEinheitspreise(d[0].einheitspreise?.length ? d[0].einheitspreise : DEFAULT_EINHEITSPREISE);
            setLvVorlagen(d[0].lv_vorlagen?.length ? d[0].lv_vorlagen : DEFAULT_LV_VORLAGEN);
            setAngebotVorlage(d[0].angebot_vorlage || null);
            setTagebuchVorlage(d[0].tagebuch_vorlage || null);
            setKalkulationspreise(d[0].kalkulationspreise || []);
            setStandardZuschlaege(d[0].standard_zuschlaege || null);
            setParameterGeladen(true);
            // Rechnungsdaten (E-Rechnung) separat: fehlt die Spalte noch, bleibt der Rest unberührt.
            client.from("firmen").select("rechnung_stammdaten").eq("id", auth.profil.firma_id)
              .then(({ data: r, error: e }) => { if (!e && r?.[0]?.rechnung_stammdaten) setEigeneFirma(prev => ({ ...prev, rechnung: r[0].rechnung_stammdaten })); });
          } else {
            setFirmaLadeFehler(`Keine Firma mit ID ${auth.profil.firma_id} gefunden — profile.firma_id zeigt ins Leere.`);
          }
        }).catch(e => {
          setFirmaLadeFehler("Netzwerkfehler beim Laden der Firma: " + e.message);
        });
    }
  }, [auth.profil?.firma_id, auth.session?.access_token]);

  // Subunternehmer aus Supabase laden, sobald die Firma bekannt ist — vorher
  // existierten sie nur im Browser-State (setSubs wurde nie mit der DB
  // verbunden, obwohl die Tabelle längst existierte).
  useEffect(() => {
    if (!firma?.id || !auth.session?.access_token) return;
    const client = sbClientMitToken(auth.session);
    client.from("subunternehmer").select("*").eq("firma_id", firma.id)
      .then(({ data }) => { if (Array.isArray(data)) setSubs(data); });
  }, [firma?.id, auth.session?.access_token]);

  // Kalkulationsgrundlagen (Mittellohn, Gerätekosten nach BGL-Schema,
  // lib/kalkulationsgrundlagen.js). Jede Änderung leitet die zugehörigen
  // Kalkulationspreise neu ab — Rezepturen ziehen damit automatisch nach.
  const [kalkulationsgrundlagen, setKalkulationsgrundlagen, kalkulationsgrundlagenStatus] =
    useFirmaSpalte(firma?.id, auth.session, "kalkulationsgrundlagen", null);
  // CO₂-Faktoren der Firma (EPD/ÖKOBAUDAT, lib/co2.js) — vor den Richtwerten.
  const [co2Faktoren, setCo2Faktoren, co2FaktorenStatus] = useFirmaSpalte(firma?.id, auth.session, "co2_faktoren", []);
  // Lohnvorerfassung: Lohnarten, Personalnummern, Sollzeiten (lib/lohnvorerfassung.js).
  const [lohnEinstellungen, setLohnEinstellungen, lohnEinstellungenStatus] = useFirmaSpalte(firma?.id, auth.session, "lohn_einstellungen", null);
  const geraeteApi = useGeraete(auth.session, firma?.id);
  const regieApi = useFirmaTabelle(auth.session, firma?.id, "regieberichte", { filter: { spalte: "projekt_id", wert: aktivId ?? null }, sortierung: "nummer" });
  const sicherheitenApi = useFirmaTabelle(auth.session, firma?.id, "sicherheiten");
  const fristenApi = useFirmaTabelle(auth.session, firma?.id, "fristen");
  const regieAlleApi = useFirmaTabelle(auth.session, firma?.id, "regieberichte");   // firmenweit, für die Erinnerung
  const [erinnerungEinstellungen, setErinnerungEinstellungen] = useFirmaSpalte(firma?.id, auth.session, "erinnerung_einstellungen", null);
  const planApi = useFirmaTabelle(auth.session, firma?.id, "einsatzplan", { sortierung: "woche" });
  // Arbeitsschutz (2.32): Qualifikationen, Unterweisungen, Gefährdungsbeurteilungen
  const asQuali = useFirmaTabelle(auth.session, firma?.id, "as_qualifikationen", { sortierung: "person" });
  const asUnter = useFirmaTabelle(auth.session, firma?.id, "as_unterweisungen", { sortierung: "datum" });
  const asGb = useFirmaTabelle(auth.session, firma?.id, "as_gefaehrdungen", { sortierung: "id" });
  const asApi = { quali: asQuali, unter: asUnter, gb: asGb };
  const [regieEinstellungen, setRegieEinstellungen] = useFirmaSpalte(firma?.id, auth.session, "regie_einstellungen", null);
  function grundlagenAendern(neu) {
    setKalkulationsgrundlagen(neu);
    setKalkulationspreise(prev => kalkulationspreiseAbleiten(prev, neu));
  }

  // standard_zuschlaege und stammpositionen getrennt nachladen (siehe
  // Kommentar beim State oben). standard_zuschlaege fehlte bisher in der
  // Firmen-Abfrage — die gespeicherten Standard-Zuschläge kamen dadurch nach
  // einem Neuladen nie zurück und wurden beim nächsten Speichern mit null
  // überschrieben.
  useEffect(() => {
    if (!firma?.id || !auth.session?.access_token) return;
    const client = sbClientMitToken(auth.session);
    client.from("firmen").select("standard_zuschlaege").eq("id", firma.id)
      .then(({ data, error }) => { if (!error && data?.[0]) setStandardZuschlaege(data[0].standard_zuschlaege || null); setZuschlaegeGeladen(true); });
    client.from("firmen").select("stammpositionen").eq("id", firma.id)
      .then(({ data, error }) => {
        if (error) { setStammpositionenStatus("fehlt"); return; }
        setStammpositionen(Array.isArray(data?.[0]?.stammpositionen) ? data[0].stammpositionen : []);
        setStammpositionenStatus("ok");
      });
    client.from("firmen").select("angebot_regeln").eq("id", firma.id)
      .then(({ data, error }) => {
        if (error) { setAngebotRegelnStatus("fehlt"); return; }
        setAngebotRegeln(data?.[0]?.angebot_regeln || null);
        setAngebotRegelnStatus("ok");
      });
  }, [firma?.id, auth.session?.access_token]);

  // Firmenparameter nur bei echten Änderungen speichern. Der erste Lauf nach
  // dem Laden merkt sich den geladenen Stand, statt ihn zurückzuschreiben:
  // sonst überschreibt jede Anmeldung, was ein Kollege gerade geändert hat.
  const zuletztGespeichert = useRef({});
  const nurBeiAenderung = (schluessel, werte) => {
    const json = JSON.stringify([firma?.id, werte]);
    const alt = zuletztGespeichert.current[schluessel];
    zuletztGespeichert.current[schluessel] = json;
    return alt !== undefined && alt !== json && JSON.parse(alt)[0] === firma?.id;
  };

  useEffect(() => {
    if (angebotRegelnStatus !== "ok" || !firma?.id || !auth.session?.access_token) return;
    if (nurBeiAenderung("angebotRegeln", angebotRegeln)) sbFirmaAngebotRegelnSpeichern(firma.id, angebotRegeln, auth.session);
  }, [angebotRegeln, angebotRegelnStatus]);

  useEffect(() => {
    if (stammpositionenStatus !== "ok" || !firma?.id || !auth.session?.access_token) return;
    if (nurBeiAenderung("stammpositionen", stammpositionen)) sbFirmaStammpositionenSpeichern(firma.id, stammpositionen, auth.session);
  }, [stammpositionen, stammpositionenStatus]);

  // Einheitspreise/LV-Vorlagen nach jeder Änderung in der Firma persistieren.
  useEffect(() => {
    if (!parameterGeladen || !zuschlaegeGeladen || !firma?.id || !auth.session?.access_token) return;
    if (nurBeiAenderung("parameter", [einheitspreise, lvVorlagen, angebotVorlage, tagebuchVorlage, kalkulationspreise, standardZuschlaege]))
      sbFirmaParameterSpeichern(firma.id, einheitspreise, lvVorlagen, angebotVorlage, tagebuchVorlage, auth.session, kalkulationspreise, standardZuschlaege);
  }, [parameterGeladen, zuschlaegeGeladen, einheitspreise, lvVorlagen, angebotVorlage, tagebuchVorlage, kalkulationspreise, standardZuschlaege]);

  // Projekte aus Supabase laden, sobald die Firma bekannt ist.
  // Ohne dies existierten Baustellen nur im Browser-Speicher — Neuladen,
  // Gerätewechsel oder Cache-Verlust hätte alle Baustellen gelöscht.
  useEffect(() => {
    if (!firma?.id || !auth.session?.access_token) return;
    setProjekteLaden(true);
    setProjekteLadeFehler("");
    const client = sbClientMitToken(auth.session);
    client.from("projekte").select("*").eq("firma_id", firma.id)
      .eq("archiviert", false).order("created_at", { ascending: false })
      .then(({ data, error, status }) => {
        if (error) {
          setProjekteLadeFehler(`Baustellen konnten nicht geladen werden (HTTP ${status}): ${error.message?.slice(0,200) || ""}`);
          setProjekteLaden(false);
          return;
        }
        if (Array.isArray(data)) {
          setProjekte(data.map(projektAusDb));
        }
        setProjekteLaden(false);
      }).catch(e => {
        setProjekteLadeFehler("Netzwerkfehler beim Laden der Baustellen: " + e.message);
        setProjekteLaden(false);
      });
  }, [firma?.id, auth.session?.access_token]);

  // Supabase-Verbindungsstatus — MUSS vor allen early returns stehen (Rules of Hooks)
  useEffect(() => {
    if (SUPABASE_URL.includes("DEIN")) { setSbConn(false); return; }
    setSbConn(true);
  }, []);

  // Aufgaben, Kolonnen und Berichte sind normalisierte, eigenständige
  // Tabellen (nicht mehr im Projekt-Objekt verschachtelt) — bei jedem
  // Wechsel der aktiven Baustelle neu aus Supabase laden.
  const [aktProjektAufgaben,  setAktProjektAufgaben]  = useState([]);
  const [aktProjektKolonnen,  setAktProjektKolonnen]  = useState([]);
  const [aktProjektBerichte,  setAktProjektBerichte]  = useState([]);
  const [aktProjektKommentare, setAktProjektKommentare] = useState([]);
  const [aktProjektAngebote,  setAktProjektAngebote]  = useState([]);
  // Baufortschritt/Rechnungen: siehe lib/rechnung.js — eigene Tabellen statt
  // Felder in angebote.positionen, da ein angenommenes Angebot gesperrt
  // wird (angebote.gesperrt), der Leistungsstand aber die ganze Bauzeit über
  // änderbar bleiben muss.
  const [aktProjektBaufortschritt, setAktProjektBaufortschritt] = useState([]);
  const [aktProjektRechnungen,     setAktProjektRechnungen]     = useState([]);
  // Firmenweit statt projektgefiltert geladen (RLS scoped ohnehin auf die
  // eigene Firma, siehe Migration) — vermeidet eine zweite, von
  // aktProjektRechnungen abhängige Ladephase nur für diese kleine Tabelle.
  const [rechnungBestaetigungen,   setRechnungBestaetigungen]    = useState([]);
  const [projektDatenLaden,   setProjektDatenLaden]   = useState(false);
  const [projektDatenFehler,  setProjektDatenFehler]  = useState("");

  useEffect(() => {
    if (!aktivId || !auth.session?.access_token) {
      setAktProjektAufgaben([]); setAktProjektKolonnen([]); setAktProjektBerichte([]);
      setAktProjektAngebote([]); setAktProjektKommentare([]);
      setAktProjektBaufortschritt([]); setAktProjektRechnungen([]); setRechnungBestaetigungen([]);
      setZeitbuchungen([]);
      return;
    }
    let abgebrochen = false;
    setProjektDatenLaden(true);
    setProjektDatenFehler("");

    const client = sbClientMitToken(auth.session);

    Promise.all([
      client.from("aufgaben").select("*").eq("projekt_id", aktivId).order("created_at", { ascending: false }),
      client.from("kolonnen").select("*").eq("projekt_id", aktivId).order("created_at", { ascending: true }),
      client.from("tagesberichte").select("*").eq("projekt_id", aktivId).order("datum", { ascending: false }),
      client.from("zeitbuchungen").select("*").eq("projekt_id", aktivId),
      client.from("angebote").select("*").eq("projekt_id", aktivId).order("created_at", { ascending: false }),
      client.from("baufortschritt").select("*").eq("projekt_id", aktivId),
      client.from("rechnungen").select("*").eq("projekt_id", aktivId).order("created_at", { ascending: true }),
      // Firmenweit statt nach aktivId gefiltert (die Tabelle trägt kein
      // projekt_id-Feld, nur rechnung_id — RLS scoped ohnehin auf die
      // eigene Firma, siehe Migration) — RechnungenView filtert selbst auf
      // die Rechnungen des gerade offenen Auftrags.
      client.from("rechnung_bestaetigungen").select("*"),
      // Für den KI-Projektkontext (baueProjektKontext in lib/ai.js) — nur die
      // letzten 40, sonst wächst der Prompt mit jedem weiteren Kommentar
      // unbegrenzt. aufgaben!inner filtert serverseitig auf diese Baustelle,
      // statt erst alle Kommentare der Firma zu laden und clientseitig zu sieben.
      client.from("aufgaben_kommentare")
        .select("*, aufgaben!inner(projekt_id, titel), autor:erstellt_von(vorname, nachname)")
        .eq("aufgaben.projekt_id", aktivId)
        .order("created_at", { ascending: false })
        .limit(40),
    ]).then(([aRes, kRes, bRes, zRes, anRes, bfRes, reRes, rbRes, koRes]) => {
      if (abgebrochen) return;
      const fehler = [];
      if (aRes.error) fehler.push(`Aufgaben: ${aRes.error.message}`);
      if (kRes.error) fehler.push(`Kolonnen: ${kRes.error.message}`);
      if (bRes.error) fehler.push(`Berichte: ${bRes.error.message}`);
      if (zRes.error) fehler.push(`Zeiterfassung: ${zRes.error.message}`);
      if (anRes.error) fehler.push(`Angebote: ${anRes.error.message}`);
      if (fehler.length) {
        setProjektDatenFehler("Projektdaten konnten nicht vollständig geladen werden: " + fehler.join(", "));
      }

      setAktProjektAufgaben(aRes.data || []);
      setAktProjektKolonnen(kRes.data || []);
      setAktProjektBerichte(bRes.data || []);
      setZeitbuchungen(zRes.data || []);
      setAktProjektAngebote(anRes.data || []);
      // Baufortschritt/Rechnungen bewusst nicht in die fehler-Liste oben
      // aufgenommen (wie die Kommentar-Query) — betreffen nur den neuen
      // Rechnungsstellungs-Tab, ein Fehlschlag dort darf das Laden der
      // Kernprojektdaten nicht als Fehler anzeigen.
      setAktProjektBaufortschritt(bfRes.error ? [] : (bfRes.data || []));
      setAktProjektRechnungen(reRes.error ? [] : (reRes.data || []));
      setRechnungBestaetigungen(rbRes.error ? [] : (rbRes.data || []));
      // Kommentar-Query bewusst nicht in die fehler-Liste oben aufgenommen und
      // bei Fehler einfach als leer behandelt — sie füttert nur den optionalen
      // KI-Kontext, ein Fehlschlag dort darf das Laden der Kernprojektdaten
      // (Aufgaben/Kolonnen/Berichte) nicht als Fehler anzeigen.
      setAktProjektKommentare(koRes.error ? [] : (koRes.data || []));
      setProjektDatenLaden(false);
    }).catch(e => {
      if (abgebrochen) return;
      setProjektDatenFehler("Netzwerkfehler beim Laden der Projektdaten: " + e.message);
      setProjektDatenLaden(false);
    });

    return () => { abgebrochen = true; };
  }, [aktivId, auth.session?.access_token]);

  // ── Demo-Rolle (ohne Supabase) ──
  const demoRolle = localStorage.getItem("polaris-demo-rolle");
  const aktiveProfil = auth.profil || (demoRolle ? {
    id: "demo", vorname: "Demo",
    nachname: ROLLEN[demoRolle]?.label || demoRolle,
    rolle: demoRolle, kolonne_id: demoRolle === "vorarbeiter" ? 1 : null,
  } : null);
  // Doppelrolle: Ein Administrator macht Verwaltung. Mit Zusatzrolle (z. B.
  // Geschäftsführer) arbeitet er auf den Baustellen in dieser Rolle; ohne
  // Zusatzrolle sieht er nur die Verwaltung.
  const istVerwalter = aktiveProfil?.rolle === "administrator";
  const aktiveRolle  = (istVerwalter && aktiveProfil?.zusatzrolle) || aktiveProfil?.rolle || null;
  // Erst wenn die Datenbank die Spalte kennt (Wert null statt undefined); vorher
  // behält ein Administrator alle bisherigen Rechte.
  const nurVerwaltung = istVerwalter && aktiveProfil?.zusatzrolle === null;
  const rolleConfig  = aktiveRolle ? ROLLEN[aktiveRolle] : null;
  // Websicht für Admin, GF, Bauleiter und Polier. Alle anderen bekommen auch
  // am großen Bildschirm die App — mittig in Handybreite. Vor der Anmeldung
  // (keine Rolle) entscheidet weiter die Breite.
  const webRolle = !aktiveRolle || WEB_ROLLEN.includes(aktiveRolle);
  const desktopAnsicht = istDesktop && webRolle;
  useEffect(() => { setzeNurApp(!webRolle); }, [webRolle]);

  // Hilfe (components/Hilfe.jsx): Rolle melden und Sprünge aus Schnellstart und
  // Checkliste ermöglichen. Desktop- und App-Ansicht setzen zielOeffnenRef unten.
  const zielOeffnenRef = useRef(null);
  useEffect(() => {
    // Administratoren sehen ihren Einrichtungs-Schnellstart, auch mit Zusatzrolle
    hilfeKontextSetzen({ rolle: istVerwalter ? "administrator" : aktiveRolle, zielOeffnen: ziel => zielOeffnenRef.current?.(ziel) });
  }, [aktiveRolle, istVerwalter]);

  // Erstmaliges Sperren nach Login/App-Start, sobald ein Profil mit
  // hinterlegter PIN feststeht (pro Profil nur einmal, nicht bei jedem
  // Re-Render).
  useEffect(() => {
    if (!aktiveProfil?.pin) return;
    if (pinGeprueftFuer === aktiveProfil.id) return;
    setGesperrt(true);
    setPinGeprueftFuer(aktiveProfil.id);
  }, [aktiveProfil?.id, aktiveProfil?.pin, pinGeprueftFuer]);

  // Erneut sperren, wenn die App länger im Hintergrund war (Tab/App
  // gewechselt, Bildschirm gesperrt) — kurze Wechsel (z.B. eine
  // Berechtigungs-Abfrage) lösen bewusst keine Sperre aus.
  useEffect(() => {
    function beiSichtbarkeitswechsel() {
      if (document.hidden) {
        versteckSeit.current = Date.now();
      } else if (versteckSeit.current) {
        const dauerMs = Date.now() - versteckSeit.current;
        versteckSeit.current = null;
        if (dauerMs > 30000 && aktiveProfil?.pin) setGesperrt(true);
      }
    }
    document.addEventListener("visibilitychange", beiSichtbarkeitswechsel);
    return () => document.removeEventListener("visibilitychange", beiSichtbarkeitswechsel);
  }, [aktiveProfil?.pin]);

  // ── Planportal (öffentlich, ohne Login) ──
  if (planToken) {
    return <Suspense fallback={null}><PlanPortalScreen token={planToken} /></Suspense>;
  }

  // ── Bieterportal (öffentlich, ohne Login) ──
  if (bieterToken) {
    return <Suspense fallback={null}><BieterPortalScreen token={bieterToken} /></Suspense>;
  }

  // ── Kundenportal (öffentlich, ohne Login) ──
  if (regieToken) {
    return <RegieFreigabeScreen token={regieToken} />;
  }
  if (kundenportalToken) {
    return <KundenportalScreen token={kundenportalToken} />;
  }

  // ── Angebot-Annahme (öffentlich, ohne Login) ──
  if (angebotFreigabeToken) {
    return <AngebotAkzeptierenScreen token={angebotFreigabeToken} />;
  }

  // ── Passwort-Setzen nach Einladung ──
  if (auth.inviteToken) {
    return <PasswortSetzenScreen auth={auth} type={auth.inviteType} />;
  }

  // ── Einladungs-Screen ──
  // Läuft IMMER wenn ein Einladungs-Token in der URL steht — auch wenn im
  // selben Browser noch eine andere Sitzung (z.B. der Admin, der die
  // Einladung erstellt hat) aktiv ist. Vorher wurde der Screen mit
  // "&& !aktiveProfil" übersprungen, sobald jemand eingeloggt war: der
  // Einladungslink öffnete dann einfach die normale App im Kontext des
  // bereits eingeloggten Nutzers, statt das Registrierungsformular zu
  // zeigen — der neue Nutzer wurde nie angelegt.
  if (einladungsToken) {
    return <EinladungScreen
      token={einladungsToken}
      onErfolg={() => {
        window.history.replaceState({}, "", window.location.pathname);
        window.location.reload();
      }}
    />;
  }

  // ── Registrierungs-Screen ──
  if (zeigeRegistrierung) {
    return <RegistrierungScreen
      auth={auth}
      onZurueck={() => setZeigeRegistrierung(false)}
    />;
  }

  // ── Login Screen ──
  if (!aktiveProfil) {
    return <LoginScreen
      auth={auth}
      onDemoLogin={rolle => {
        localStorage.setItem("polaris-demo-rolle", rolle);
        window.location.reload();
      }}
      onRegistrieren={() => setZeigeRegistrierung(true)}
    />;
  }

  async function abmelden() {
    localStorage.removeItem("polaris-demo-rolle");
    // WICHTIG: auth.abmelden() ist async (wartet auf sbSignOut + löscht
    // localStorage danach). Ohne await läuft window.location.reload()
    // bereits BEVOR die Session aus dem localStorage entfernt wurde —
    // die neu geladene Seite findet die alte Session dann sofort wieder
    // und meldet automatisch erneut an.
    await auth.abmelden?.();
    window.location.reload();
  }

  // ── Supervisor: komplett eigene, isolierte Ansicht ──
  // "Der Supervisor soll Zugriff auf keine Unternehmen haben. Er ist nur
  // zur Verwaltung da. Er soll auch nur diese Fenster sehen." — kommt
  // deshalb bewusst VOR jeder firma-/projekt-bezogenen Weiche (PIN-Abfrage,
  // Onboarding, Gesperrt-Screen, PlanGuard, normale Baustellen-Ansicht).
  // gk@koeven.de bleibt dabei weiterhin administrator mit firma_id 1 in der
  // profile-Zeile (für den Fall, dass ist_supervisor je zurückgenommen
  // wird), aber SOLANGE ist_supervisor true ist, wird keine dieser anderen
  // Ansichten je erreicht — unabhängig von rolle/firma_id auf dem Profil.
  if (auth.profil?.ist_supervisor) {
    return <SupervisorShell session={auth.session} onAbmelden={abmelden} />;
  }

  // ── App-Sperre ── vor allem anderen (auch vor der Facharbeiter-Ansicht),
  // damit eine hinterlegte PIN wirklich jede Ansicht abdeckt.
  if (gesperrt && aktiveProfil?.pin) {
    return <PinSperreScreen profil={aktiveProfil}
      onEntsperrt={() => setGesperrt(false)}
      onAbmelden={abmelden} />;
  }

  // ── Erste PIN-Abfrage ── einmalig direkt nach der ersten Anmeldung (echter
  // Login, kein Demo-Modus) für alle Rollen außer Administrator. War die
  // PIN-Pflicht vom Administrator aktiviert, wird der Screen bei jedem Login
  // erneut gezeigt, bis eine PIN gesetzt ist — sonst nur einmal (Feld
  // pin_abgefragt merkt sich das dauerhaft). Wartet auf firma?.id, damit
  // pin_pflicht sicher bekannt ist, bevor entschieden wird ob übersprungen
  // werden darf.
  if (auth.profil && auth.profil.rolle !== "administrator" && !auth.profil.pin && firma?.id
      && (firma.pin_pflicht || !auth.profil.pin_abgefragt)) {
    return <ErstePinAbfrageScreen profil={auth.profil} session={auth.session}
      pflicht={!!firma.pin_pflicht}
      onFertig={felder => auth.profilAktualisieren(felder)} />;
  }

  // ── Facharbeiter → nur Stempeluhr ──
  async function handleOnboardingComplete(firmaDaten, ersterPolier) {
    setEigeneFirma(prev => ({ ...prev, ...firmaDaten }));

    // Falls echter Supabase-Login vorliegt (kein Demo-Modus): Firma jetzt
    // WIRKLICH in der Datenbank anlegen, sonst geht die Zuordnung beim
    // nächsten Login verloren und das Onboarding beginnt erneut von vorn.
    if (auth.session?.access_token && !auth.profil?.firma_id) {
      try {
        const client = sbClientMitToken(auth.session);
        const { data: neueFirmaId, error } = await client.rpc("firma_registrieren", {
          p_user_id:    auth.session.user?.id,
          p_firma_name: firmaDaten?.name || "Meine Firma",
          p_email:      auth.session.user?.email || "",
        });
        // firma_registrieren speichert absichtlich nur Name/E-Mail (schlanke
        // RPC-Signatur) — alles andere, was der Onboarding-Assistent erfragt
        // hat (Adresse, Gewerke, KI-Recherche-Ergebnisse …), sonst wortlos
        // verloren ginge es hier per Update nach, statt nur lokal im State
        // zu stehen und beim gleich folgenden Reload zu verschwinden.
        if (!error && neueFirmaId) {
          await client.from("firmen").update({
            name:              firmaDaten?.name || "",
            adresse:           firmaDaten?.strasse || "",
            plz:               firmaDaten?.plz || "",
            ort:               firmaDaten?.ort || "",
            telefon:           firmaDaten?.telefon || "",
            email:             firmaDaten?.email || "",
            steuernummer:      firmaDaten?.steuernummer || "",
            logo_url:          firmaDaten?.logo || null,
            geschaeftsfuehrer: firmaDaten?.geschaeftsfuehrer || "",
            gewerke:           firmaDaten?.gewerke || [],
          }).eq("id", neueFirmaId);
        }
        if (!error) {
          setOnboardingDone(true);
          // auth.profil kennt die neue firma_id erst nach einem frischen
          // Profil-Fetch. useAuth lädt das Profil beim Mounten anhand des
          // Tokens neu — ein Reload ist der zuverlässigste Weg, damit
          // auth.profil.firma_id ab sofort korrekt gesetzt ist.
          window.location.reload();
          return;
        }
      } catch {
        // Bei Netzwerkfehler bleibt Onboarding zumindest lokal abgeschlossen;
        // die Firma kann bei Bedarf später über den Registrierungs-Flow nachgeholt werden.
      }
    }

    setOnboardingDone(true);
    // neuProjekt wird im Home-Screen durch leere Projektliste gezeigt
  }

  // Onboarding anzeigen wenn noch nicht abgeschlossen

  if (!onboardingDone) {
    return <OnboardingFlow onComplete={handleOnboardingComplete} session={auth.session} onAbmelden={abmelden} />;
  }

  // Zugangssperre durch den Supervisor (firmen.gesperrt) — siehe
  // FirmaGesperrtScreen.jsx für die Begründung, warum das hier aktiv
  // abgefangen wird statt die App einfach mit leeren Projekt-/Aufgaben-
  // listen weiterlaufen zu lassen.
  if (firma?.gesperrt) {
    return <FirmaGesperrtScreen onAbmelden={abmelden} rolle={aktiveRolle} />;
  }

  const projekt = projekte.find(p => p.id === aktivId) || null;

  // Projekt-Daten updaten
  function updateProjekt(id, changes) {
    setProjekte(prev => prev.map(p => p.id===id ? { ...p, ...changes } : p));
  }

  // Aus dem Archiv heraus eine abgeschlossene Baustelle öffnen — die liegt
  // (anders als aktive Baustellen) nicht schon im projekte-State, weil die
  // Hauptabfrage oben bewusst nur archiviert=false lädt. Komplette Zeile
  // einmalig nachladen und einhängen, statt einen zweiten, parallelen
  // "aktives Projekt"-Mechanismus zu bauen.
  async function archivProjektOeffnen(id) {
    if (!projekte.find(p => p.id === id)) {
      const client = sbClientMitToken(auth.session);
      const { data } = await client.from("projekte").select("*").eq("id", id).single();
      if (data) setProjekte(prev => [...prev, data]);
    }
    setAktivId(id);
    setTab("abschluss");
  }


  const felder    = aktProjektAufgaben;
  const berichte  = aktProjektBerichte;
  const kolonnen  = aktProjektKolonnen;
  const angebote  = aktProjektAngebote;

  // Angebot speichern (neu oder Änderung) — direkt gegen Supabase, dann
  // lokalen State nachziehen. Analog zu setFelder/sbAufgabeSpeichern unten,
  // nur ohne Offline-Queue, da Angebote (anders als Aufgaben) admin-only
  // und nicht baustellen-typisch offline erfasst werden.
  async function angebotSpeichern(a, istNeu) {
    const gespeichert = await sbAngebotSpeichern(a, aktivId, auth.session, istNeu);
    if (!gespeichert) return null;
    setAktProjektAngebote(prev => istNeu
      ? [gespeichert, ...prev]
      : prev.map(x => x.id === gespeichert.id ? gespeichert : x));
    return gespeichert;
  }

  const baufortschritt = aktProjektBaufortschritt;
  const rechnungen     = aktProjektRechnungen;

  // Leistungsstand einer Position erfassen/ändern — siehe lib/rechnung.js.
  async function baufortschrittSpeichern(angebotId, positionId, prozent) {
    const { daten, fehler } = await sbBaufortschrittSpeichern(
      angebotId, aktivId, positionId, prozent, aktiveProfil?.id, auth.session);
    if (fehler || !daten) return fehler || "Speichern fehlgeschlagen.";
    setAktProjektBaufortschritt(prev => {
      const bestehende = prev.find(b => b.angebot_id === angebotId && b.position_id === positionId);
      return bestehende
        ? prev.map(b => b === bestehende ? daten : b)
        : [...prev, daten];
    });
    return null;
  }

  async function rechnungSpeichern(r, istNeu) {
    const payload = istNeu ? { ...r, erstellt_von: aktiveProfil?.id || null } : r;
    const { daten, fehler } = await sbRechnungSpeichern(payload, aktivId, auth.session, istNeu);
    if (fehler || !daten) return { daten: null, fehler: fehler || "Speichern fehlgeschlagen." };
    setAktProjektRechnungen(prev => istNeu
      ? [...prev, daten]
      : prev.map(x => x.id === daten.id ? daten : x));
    return { daten, fehler: null };
  }

  async function rechnungLoeschen(id) {
    const ok = await sbRechnungLoeschen(id, auth.session);
    if (ok) setAktProjektRechnungen(prev => prev.filter(x => x.id !== id));
    return ok;
  }

  // Terminplan aus der Kalkulation (lib/terminplan.js): Vorgänge der Reihe
  // nach anlegen, jeder hängt vom vorherigen ab (echte Server-IDs nötig).
  async function aufgabenAusKalkulationAnlegen(vorgaenge) {
    let vorher = null;
    const neu = [];
    for (const v of vorgaenge) {
      const { beginn, ...aufgabe } = v;
      const { daten, fehler } = await sbAufgabeSpeichern({ ...aufgabe, abhaengig_von: vorher ? [vorher] : [] }, aktivId, auth.session, true);
      if (!daten) return { ok: false, fehler, anzahl: neu.length };
      neu.push(daten); vorher = daten.id;
    }
    setAktProjektAufgaben(prev => [...prev, ...neu]);
    return { ok: true, anzahl: neu.length };
  }

  // ── Aufgaben: laden + speichern direkt gegen Supabase ──
  async function setFelder(fn) {
    const neu = typeof fn === "function" ? fn(felder) : fn;
    // Diff bestimmen: was ist neu, was geändert, was gelöscht
    const alteIds = new Set(felder.map(a => a.id));
    const neueIds = new Set(neu.map(a => a.id));

    setSpeicherFehler("");
    let fehlermeldung = "";
    const gespeichert = [];
    for (const a of neu) {
      const istNeu = !alteIds.has(a.id) || typeof a.id !== "number" || a.id > 1e12;
      const { daten, fehler } = await sbAufgabeSpeichern(a, aktivId, auth.session, istNeu);
      if (!daten) { fehlermeldung = fehlermeldung || fehler; gespeichert.push(a); continue; }
      // Nach einem Insert die client-seitige Date.now()-ID durch die echte
      // Server-ID ersetzen — sonst hält sie jede Folge-Bearbeitung weiter
      // für "neu" (id > 1e12) und erzeugt bei jedem Speichern einen neuen
      // Datensatz statt eines Updates (genau der Kolonnen-Vervielfachungs-Bug).
      gespeichert.push(istNeu ? { ...a, id: daten.id } : a);
    }
    for (const alteId of alteIds) {
      if (!neueIds.has(alteId)) await sbAufgabeLoeschen(alteId, auth.session);
    }
    setAktProjektAufgaben(gespeichert);
    // Die lokale Ansicht wird trotzdem aktualisiert (kein Datenverlust in der
    // UI), aber der Nutzer erfährt, dass die Änderung nicht auf dem Server
    // angekommen ist — vorher wurde ein fehlgeschlagenes Speichern still als
    // Erfolg behandelt. Die Meldung kommt jetzt konkret vom Server (z.B.
    // "Keine Berechtigung für diese Aktion"), statt pauschal auf die
    // Verbindung zu verweisen — das war bei RLS-Ablehnungen irreführend.
    if (fehlermeldung) setSpeicherFehler(`Eine Aufgabe konnte nicht gespeichert werden: ${fehlermeldung}`);
  }

  // Facharbeiter schlagen eine Aufgabe nur als erledigt vor (Status
  // "zur_pruefung"); Vorarbeiter/Polier/Administrator bestätigen oder lehnen
  // ab. Läuft über eigene RPCs statt sbAufgabeSpeichern — ein Facharbeiter
  // hat kein UPDATE-Recht auf die aufgaben-Tabelle, und ein normaler
  // Full-Row-Save würde an der RLS scheitern.
  async function aufgabeVorschlagen(a, behebungFotos = null) {
    setSpeicherFehler("");
    const { ok, fehler } = await sbAufgabeVorschlagen(a.id, auth.session, behebungFotos);
    if (!ok) { setSpeicherFehler(fehler || "Vorschlag konnte nicht gespeichert werden."); return; }
    setAktProjektAufgaben(prev => prev.map(x => x.id === a.id
      ? { ...x, status:"zur_pruefung", vorschlag_von: auth.session?.user?.id, vorschlag_am: new Date().toISOString(),
          behebung_fotos: behebungFotos ?? x.behebung_fotos }
      : x));
  }

  async function aufgabeEntscheiden(a, akzeptiert) {
    setSpeicherFehler("");
    const { ok, fehler } = await sbAufgabeVorschlagEntscheiden(a.id, akzeptiert, auth.session);
    if (!ok) { setSpeicherFehler(fehler || "Entscheidung konnte nicht gespeichert werden."); return; }
    setAktProjektAufgaben(prev => prev.map(x => x.id === a.id
      ? { ...x, status: akzeptiert ? "abgeschlossen" : "offen", vorschlag_von:null, vorschlag_am:null }
      : x));
  }

  // ── Berichte: laden + speichern direkt gegen Supabase ──
  async function setBerichte(fn) {
    const neu = typeof fn === "function" ? fn(berichte) : fn;
    const alteIds = new Set(berichte.map(b => b.id));
    setSpeicherFehler("");
    let fehlermeldung = "";
    for (const b of neu) {
      if (!alteIds.has(b.id)) {
        const { daten, fehler } = await sbBerichtSpeichern(b, aktivId, auth.session);
        if (!daten) fehlermeldung = fehlermeldung || fehler;
      }
    }
    setAktProjektBerichte(neu);
    if (fehlermeldung) setSpeicherFehler(`Der Tagesbericht konnte nicht gespeichert werden: ${fehlermeldung}`);
  }

  // ── Kolonnen: laden + speichern direkt gegen Supabase ──
  async function setKolonnen(fn) {
    const neu = typeof fn === "function" ? fn(kolonnen) : fn;
    const alteIds = new Set(kolonnen.map(k => k.id));
    const neueIds = new Set(neu.map(k => k.id));

    setSpeicherFehler("");
    let fehlermeldung = "";
    const gespeichert = [];
    for (const k of neu) {
      const istNeu = !alteIds.has(k.id) || typeof k.id !== "number" || k.id > 1e12;
      const { daten, fehler } = await sbKolonneSpeichern(k, aktivId, auth.session, istNeu);
      if (!daten) { fehlermeldung = fehlermeldung || fehler; gespeichert.push(k); continue; }
      // Nach einem Insert die client-seitige Date.now()-ID durch die echte
      // Server-ID ersetzen — sonst hält sie jede Folge-Bearbeitung (z.B.
      // "Mitarbeiter hinzufügen") weiter für "neu" (id > 1e12) und erzeugt
      // bei jedem Speichern einen weiteren Datensatz statt eines Updates.
      // Das war der Grund für die Kolonnen-Vervielfachung im UI.
      gespeichert.push(istNeu ? { ...k, id: daten.id } : k);
    }
    if (fehlermeldung) setSpeicherFehler(`Eine Kolonne konnte nicht gespeichert werden: ${fehlermeldung}`);
    for (const alteId of alteIds) {
      if (!neueIds.has(alteId)) await sbKolonneLoeschen(alteId, auth.session);
    }
    setAktProjektKolonnen(gespeichert);
  }

  // Einzelne Spalten einer Baustelle ändern, ohne das Formular zu durchlaufen
  async function projektTeilSpeichern(id, teil) {
    const vorher = projekte;
    setProjekte(prev => prev.map(x => x.id === id ? { ...x, ...teil } : x));
    if (!auth.session?.access_token) return true;
    const { error } = await sbClientMitToken(auth.session).from("projekte").update(teil).eq("id", id);
    if (error) { setProjekte(vorher); setProjekteLadeFehler(`Baustelle konnte nicht gespeichert werden: ${error.message?.slice(0, 200) || ""}`); return false; }
    return true;
  }

  async function handleSaveProjekt(p) {
    const istNeu = !projekte.find(x => x.id === p.id);
    const payload = {
      firma_id:      firma?.id,
      name:          p.name || "",
      adresse:       p.adresse || "",
      plz:           p.plz || "",
      ort:           p.ort || "",
      projektnummer: p.projektnummer || "",
      bauleiter:     p.bauleiter || "",
      auftraggeber:  p.auftraggeber || "",
      typ:           p.typ || "hochbau",
      farbe:         p.farbe || "#F5C400",
      sub_ids:       p.sub_ids || [],
      // Abnahme (1.77): Grundlage für Gewährleistung und Bürgschaftsrückgabe
      ...(p.abnahme_datum !== undefined ? { abnahme_datum: p.abnahme_datum || null } : {}),
      ...(p.abnahme_art !== undefined ? { abnahme_art: p.abnahme_art || null } : {}),
      ...(p.abnahme_vorbehalte !== undefined ? { abnahme_vorbehalte: p.abnahme_vorbehalte || "" } : {}),
      // Regiesätze dieser Baustelle (1.78), null = Sätze der Firma
      ...(p.regie_saetze !== undefined ? { regie_saetze: p.regie_saetze || null } : {}),
    };

    // Ohne Firma (z.B. Demo-Modus ohne echten Login, ODER weil die Firma
    // noch nicht fertig geladen wurde) NICHT lautlos nur lokal speichern —
    // das sah für den Nutzer aus wie ein erfolgreiches Speichern, obwohl
    // in Supabase nichts ankam. Bei echtem Login mit fehlender firma?.id
    // ist das ein klarer Fehlerfall, kein Demo-Fallback.
    if (!auth.session?.access_token) {
      // Wirklich kein Login (Demo-Modus) → lokal ist hier korrekt und erwartet
      if (istNeu) setProjekte(prev => [...prev, p]);
      else setProjekte(prev => prev.map(x => x.id===p.id ? p : x));
      setNeuProjekt(false); setEditProjekt(false);
      if (!aktivId) setAktivId(p.id);
      return;
    }
    if (!firma?.id) {
      // Echter Login, aber Firma ist noch nicht geladen — häufigste Ursache:
      // direkt nach Firmenregistrierung ist der firma-State im Root-App
      // noch nicht synchronisiert (der Lade-Effect braucht einen Moment).
      setProjekteLadeFehler(
        "Deine Firma wurde noch nicht vollständig geladen. Bitte warte einen Moment und versuche es erneut — falls das Problem bestehen bleibt, lade die Seite neu."
      );
      return;
    }

    try {
      const client = sbClientMitToken(auth.session);
      const query = istNeu
        ? client.from("projekte").insert(payload).select()
        : client.from("projekte").update(payload).eq("id", p.id).select();
      const { data, error, status } = await query;
      if (error) {
        setProjekteLadeFehler(`Baustelle konnte nicht gespeichert werden (HTTP ${status}): ${error.message?.slice(0,200) || ""}`);
        return;
      }
      const gespeichert = data?.[0];
      if (gespeichert) {
        const normalisiert = projektAusDb(gespeichert);
        if (istNeu) setProjekte(prev => [...prev, normalisiert]);
        else setProjekte(prev => prev.map(x => x.id===p.id ? normalisiert : x));
        setNeuProjekt(false); setEditProjekt(false);
        if (!aktivId) setAktivId(normalisiert.id);

        // Im Formular ausgewählte Polier-Zuweisung in projekt_zugriff
        // übernehmen — auf polierOptionenIds eingegrenzt (die im Formular
        // geladene Liste aller Polier-Nutzer), damit hier nie versehentlich
        // ein Zugriff einer anderen Rolle auf dieses Projekt entfernt wird.
        if (Array.isArray(p.polierIds) && Array.isArray(p.polierOptionenIds)) {
          try {
            const sollIds = new Set(p.polierIds);
            const { data: bestehend } = await client.from("projekt_zugriff")
              .select("profil_id").eq("projekt_id", gespeichert.id)
              .in("profil_id", p.polierOptionenIds);
            const bestehendeIds = new Set((bestehend || []).map(z => z.profil_id));
            const hinzuzufuegen = p.polierOptionenIds.filter(id => sollIds.has(id) && !bestehendeIds.has(id));
            const zuEntfernen   = [...bestehendeIds].filter(id => !sollIds.has(id));
            await Promise.all([
              ...(hinzuzufuegen.length
                ? [client.from("projekt_zugriff").insert(hinzuzufuegen.map(id => ({ profil_id:id, projekt_id:gespeichert.id })))]
                : []),
              ...zuEntfernen.map(id => client.from("projekt_zugriff").delete().eq("profil_id", id).eq("projekt_id", gespeichert.id)),
            ]);
          } catch (e) {
            // Baustelle ist bereits gespeichert — nur die Zugriffsvergabe
            // separat melden, statt das als kompletten Speicherfehler
            // darzustellen (das würde einen erfolgreichen Save verschleiern).
            setProjekteLadeFehler("Baustelle gespeichert, aber Polier-Zugriff konnte nicht aktualisiert werden: " + e.message);
          }
        }
      }
    } catch (e) {
      setProjekteLadeFehler("Netzwerkfehler beim Speichern der Baustelle: " + e.message);
    }
  }

  // ── Home Screen (Baustellen + Firmen) ──
  // ── Baustellen-Ansicht ──
  // Rollenbasierte Tabs
  const ALLE_TABS = [
    { id:"dashboard",     icon:"📊",  label:"Übersicht",   rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    { id:"aufgaben",      icon:"✅",  label:"Aufgaben",    rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter","facharbeiter"] },
    { id:"gantt",         icon:"📅",  label:"Zeitplan",    rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    { id:"kosten",        icon:"💰",  label:"Kosten",      rollen:["administrator","geschaeftsfuehrer"] },
    { id:"wetter",        icon:"🌤️", label:"Wetter",      rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    { id:"kolonnen",      icon:"👷",  label:"Kolonnen",    rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    { id:"tagebuch",      icon:"📋",  label:"Tagebuch",    rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    // Stundenlohnzettel nach § 15 VOB/B mit Unterschrift des AG (views/RegieView.jsx, lib/regie.js).
    { id:"regie",         icon:"✍️",  label:"Regie",       rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    { id:"stempeln",      icon:"⏱️",  label:"Stempeln",    rollen:["administrator","polier","vorarbeiter","facharbeiter"] },
    { id:"stunden",       icon:"📊",  label:"Stunden",     rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    // Monatliche Lohnvorerfassung für das Lohnbüro (views/LohnView.jsx).
    { id:"lohn",          icon:"💶",  label:"Lohn",        rollen:["administrator","geschaeftsfuehrer","bauleiter"] },
    { id:"ki_frage",      icon:"💬",  label:"KI fragen",   rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    { id:"simulation",    icon:"🧪",  label:"Simulation",  rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    // Polier: erstellt Angebote (v.a. per KI-Assistent) und reicht sie zur
    // internen Freigabe beim GF ein — versenden darf er erst danach (siehe
    // interne_freigabe in AngebotEditor.jsx).
    { id:"angebot",       icon:"📄",  label:"Angebot",     rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    { id:"rechnungen",    icon:"🧾",  label:"Rechnungen",  rollen:["administrator","geschaeftsfuehrer"] },
    // Offene Posten, Eingangsrechnungen, Mahnungen, DATEV (views/FinanzenView.jsx).
    { id:"finanzen",      icon:"🏦",  label:"Finanzen",    rollen:["administrator","geschaeftsfuehrer"] },
    // Bürgschaften, Einbehalte, Gewährleistung und Vertragsfristen (views/FristenView.jsx, lib/fristen.js).
    { id:"fristen",       icon:"🛡️",  label:"Fristen",     rollen:["administrator","geschaeftsfuehrer","bauleiter"] },
    // Kolonnen und Geräte je Kalenderwoche über alle Baustellen (views/PlanungView.jsx, lib/planung.js).
    { id:"planung",       icon:"🗓️",  label:"Planung",     rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    { id:"arbeitsschutz", icon:"⛑️",  label:"Arbeitsschutz", rollen:["administrator","geschaeftsfuehrer","bauleiter"] },
    // Inventar, Standort, Prüffristen, interne Miete (views/GeraeteView.jsx, lib/geraete.js).
    { id:"geraete",       icon:"🚜",  label:"Geräte",      rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    // Stunden je LV-Position, Leistungsstand, Soll-Ist und Prognose
    // (views/LeistungView.jsx, lib/arbeitskalkulation.js).
    { id:"leistung",      icon:"📊",  label:"Soll-Ist",    rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    // Ein Vorarbeiter führt eine Kolonne, keine ganze Baustelle (siehe
    // Kommentar bei der vorarbeiter-Rolle weiter unten) — deshalb weder
    // Abschluss-Button noch Lese-Zugriff auf die Abschlussakte für ihn.
    { id:"abschluss",     icon:"🗂️",  label:"Abschluss",   rollen:["administrator","geschaeftsfuehrer","bauleiter","polier"] },
    { id:"admin_params",  icon:"⚙️",  label:"Parameter",   rollen:["administrator"] },
    { id:"nutzer",        icon:"👥",  label:"Nutzer",      rollen:["administrator"] },
    // Fehlte bisher komplett in dieser Liste, obwohl ROLLEN.administrator.tabs
    // (konstanten.js) "firmen" längst als vorgesehenen Tab führt — dadurch
    // gab es innerhalb einer Baustelle überhaupt keinen Weg zu "Unternehmen"
    // mehr: homeTab==="firmen" (FirmenView) ist nur auf dem Übersicht-Screen
    // sichtbar (!aktivId), und nirgends in der App wird aktivId je wieder auf
    // null gesetzt, um dorthin zurückzukommen — nur der native Zurück-Button
    // (Browser/Android) tat das zufällig mit, in einer installierten iOS-PWA
    // ganz ohne Browser-Chrome also faktisch nie.
    { id:"firmen",        icon:"🏢",  label:"Unternehmen", rollen:["administrator"] },
    // Abschnitt fertig melden (Polier) und im Büro übernehmen (views/AbschnitteView.jsx).
    { id:"abschnitte",    icon:"📐",  label:"Abschnitte",  rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    // Lieferungen zu Bestellungen der Kalkulation bestätigen (views/WareneingangView.jsx).
    { id:"wareneingang",  icon:"🚚",  label:"Wareneingang", rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    // Unterweisung mit Unterschrift, Gefährdungsbeurteilung der Baustelle (views/BaustelleArbeitsschutzView.jsx).
    { id:"sicherheit",    icon:"⛑️",  label:"Arbeitsschutz", rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"] },
    { id:"abwesenheiten", icon:"🌴",  label:"Abwesenheit", rollen:["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter","facharbeiter"] },
    { id:"profil",        icon:"👤",  label:"Mein Profil", rollen:["geschaeftsfuehrer","bauleiter","polier","vorarbeiter","facharbeiter"] },
  ];
  // GF und Admin arbeiten Büro-Themen (Kosten, Rechnungen, Finanzen, Fristen,
  // Lohn, Stammdaten) in der Webansicht. In der App behalten sie Cockpit,
  // Baustellenstatus, Freigaben und die Baustellen-Funktionen des Poliers.
  const appSchlank = !desktopAnsicht && (aktiveRolle === "administrator" || aktiveRolle === "geschaeftsfuehrer");
  const TABS = ALLE_TABS.filter(t => {
    if (nurVerwaltung) return VERWALTUNGS_TABS.includes(t.id);
    const erlaubt = !aktiveRolle || t.rollen.includes(aktiveRolle) || (istVerwalter && VERWALTUNGS_TABS.includes(t.id));
    return erlaubt && !(appSchlank && NUR_WEB_TABS.includes(t.id));
  });

  // ── Navigation gruppieren: Hauptfunktionen sichtbar, Rest unter "Mehr" ──
  const HAUPT_TAB_IDS = ["dashboard", "aufgaben", "tagebuch", "kolonnen", "stempeln"];
  let hauptTabs = TABS.filter(t => HAUPT_TAB_IDS.includes(t.id))
    .sort((a,b) => HAUPT_TAB_IDS.indexOf(a.id) - HAUPT_TAB_IDS.indexOf(b.id));
  let mehrTabs  = TABS.filter(t => !HAUPT_TAB_IDS.includes(t.id));
  // Ein "Mehr"-Menü mit nur einem Eintrag ist ein unnötiger Umweg (z.B.
  // Facharbeiter: dahinter versteckte sich bislang nur "Mein Profil") —
  // dann direkt in die Hauptleiste zeigen statt hinter einem Tippschritt.
  if (mehrTabs.length === 1) {
    hauptTabs = [...hauptTabs, ...mehrTabs];
    mehrTabs = [];
  }
  const aktivInMehr = mehrTabs.some(t => t.id === tab);
  const TAB_ICONS = { dashboard:LayoutGrid, aufgaben:CircleCheckBig, tagebuch:NotebookPen,
    kolonnen:Users, stempeln:Clock, gantt:Calendar, kosten:Euro, wetter:CloudSun,
    stunden:ChartColumn, angebot:FileText, admin_params:Settings, nutzer:UserCog, firmen:Building2, profil:User, ki_frage:Sparkles, simulation:FlaskConical, abwesenheiten:Palmtree, abschluss:Archive,
    leistung:ChartLine, rechnungen:Receipt, finanzen:Landmark, lohn:Wallet, geraete:Forklift, regie:FileSignature, planung:CalendarRange, fristen:ShieldCheck, abschnitte:Grid3x3, wareneingang:Truck, arbeitsschutz:HardHat, sicherheit:HardHat };

  // Inhalt des aktiven Tabs — von der Handy-Ansicht und vom Desktop-Rahmen genutzt.
  function tabInhalt() {
    return (
      <>
        {tab === "dashboard" && (
          <PushBanner erlaubt={push.erlaubt} berechtigung={() => push.berechtigung(auth.session)} />
        )}
        {speicherFehler && (
          <div style={{ background:"var(--rbg)", color:"var(--red)",
            padding:"9px 16px", marginBottom:10, fontSize:12,
            border:"1px solid var(--red)", display:"flex",
            justifyContent:"space-between", alignItems:"center", gap:10 }}>
            <span>{speicherFehler}</span>
            <button onClick={() => setSpeicherFehler("")}
              style={{ background:"none", border:"none", color:"var(--red)",
                cursor:"pointer", fontSize:15, fontFamily:"inherit", flexShrink:0 }}>✕</button>
          </div>
        )}
        {tab === "dashboard" && <DashboardView aufgaben={felder} kolonnen={kolonnen} sbConnected={sbConnected} projekt={projekt}
            onEdit={rolleConfig?.kannBearbeiten !== false ? () => setEditProjekt(true) : undefined}
            onNavigate={(tabId, filter) => {
              if (filter) setAufgabenFilter(filter);
              else setAufgabenFilter("alle");
              setTab(tabId);
            }} />}
        <React.Suspense fallback={<TabLadeFallback />}>
        {tab === "gantt"     && <GanttView felder={felder}
            onAufgabeKlick={id => { setAufgabenEditId(id); setAufgabenFilter("alle"); setTab("aufgaben"); }} />}
        {tab === "wetter"    && <WeatherView ort={projekt?.ort} plz={projekt?.plz} projektId={projekt?.id} />}
        {tab === "kolonnen"  && <KolonnenView kolonnen={kolonnen} projekt={projekt} subs={subs} setKolonnen={setKolonnen}
            darfBearbeiten={rolleConfig?.kannBearbeiten !== false}
            kannKolonneLoeschen={rolleConfig?.kannKolonneLoeschen === true}
            profil={aktiveProfil} session={auth.session} />}
        {tab === "tagebuch"  && <TagesbuchView
            berichte={berichte} setBerichte={setBerichte} sbConnected={sbConnected}
            projekt={projekt} eigeneFirma={eigeneFirma} kolonnen={kolonnen}
            zeitbuchungen={zeitbuchungen}
            tagebuchVorlage={tagebuchVorlage}
            offlineSpeichern={offline.speichereOffline}
            aufgaben={felder} setAufgaben={setFelder}
            session={auth.session}
            onNavigate={(tabId, filter) => {
              if (filter) setAufgabenFilter(filter);
              else setAufgabenFilter("alle");
              setTab(tabId);
            }}
          />}
        {tab === "aufgaben"      && <AufgabenView aufgaben={felder} setAufgaben={setFelder} kolonnen={kolonnen} sbConnected={sbConnected} darfBearbeiten={rolleConfig?.kannAufgabenBearbeiten !== false} initialFilter={aufgabenFilter}
            initialEditId={aufgabenEditId}
            kannVorschlagen={["facharbeiter","vorarbeiter"].includes(aktiveRolle)}
            darfEntscheiden={["administrator","polier","bauleiter"].includes(aktiveRolle)}
            onVorschlagen={aufgabeVorschlagen} onEntscheiden={aufgabeEntscheiden}
            zeitbuchungen={zeitbuchungen} projekt={projekt}
            session={auth.session} firmaId={firma?.id} profil={aktiveProfil} />}
        {/* key={projekt?.id}: KostenView hält Budget-Positionen/Stundensatz
            in lokalem State, initialisiert nur aus dem projekt-Prop beim
            ersten Mount — ohne key blieb beim Wechsel der Baustelle (ohne
            Tab-Wechsel weg von "kosten") der Stand der vorherigen Baustelle
            stehen, "Speichern" hätte dann sogar das falsche Projekt
            überschrieben. Der key erzwingt einen frischen Mount pro Baustelle. */}
        {tab === "kosten"        && <KostenView key={projekt?.id} projekt={projekt} geraete={geraeteApi.geraete} grundlagen={kalkulationsgrundlagen} land={lohnEinstellungen?.bundesland || "NW"} aufgaben={felder} kolonnen={kolonnen} zeitbuchungen={zeitbuchungen} angebote={angebote} kalkulationspreise={kalkulationspreise} baufortschritt={baufortschritt} stammpositionen={stammpositionen} setStammpositionen={stammpositionenStatus === "ok" ? setStammpositionen : null} istAdmin={aktiveRolle === "administrator" || aktiveRolle === "geschaeftsfuehrer"} session={auth.session} onKostenGespeichert={changes => updateProjekt(projekt.id, changes)} />}
        {tab === "stempeln"      && <StempeluhrView profil={aktiveProfil}
            projekte={aktiveProfil?.kolonne_id
              ? projekte.filter(p => (p.kolonnen||[]).some(k => k.id === aktiveProfil.kolonne_id)).length > 0
                ? projekte.filter(p => (p.kolonnen||[]).some(k => k.id === aktiveProfil.kolonne_id))
                : projekte
              : projekte}
            session={auth.session} kolonnen={kolonnen} aufgaben={felder} />}
        {tab === "stunden"       && <StundenExportView profil={aktiveProfil} session={auth.session} projekte={projekte} eigeneFirma={eigeneFirma}
            // darfAlleSehen steuert hier nur die Mitarbeiter-Filter-Anzeige
            // innerhalb der bereits per RLS eingeschränkten Treffermenge —
            // bei Vorarbeiter ist das durch die zeitbuchungen-Policy schon
            // auf die eigene Kolonne begrenzt, "alle" heißt für ihn also
            // "alle aus seiner Kolonne", nicht firmenweit.
            darfAlleSehen={["administrator","geschaeftsfuehrer","polier","vorarbeiter"].includes(aktiveRolle)} />}
        {tab === "finanzen"      && <FinanzenView session={auth.session} firmaId={firma?.id} projekte={projekte} eigeneFirma={eigeneFirma} datevEinstellungen={kalkulationsgrundlagen?.datev} />}
        {tab === "fristen"       && <FristenView projekte={projekte} sicherheitenApi={sicherheitenApi} fristenApi={fristenApi}
            geraete={geraeteApi.geraete} regieberichte={regieAlleApi.zeilen} erinnerung={erinnerungEinstellungen} setErinnerung={setErinnerungEinstellungen}
            darfErinnerungAendern={["administrator","geschaeftsfuehrer"].includes(aktiveRolle)} session={auth.session} firmaName={eigeneFirma?.name || firma?.name || ""}
            land={lohnEinstellungen?.bundesland || "NW"} fristWerktage={regieEinstellungen?.fristWerktage || 6} />}
        {tab === "planung"       && <PlanungView session={auth.session} firmaId={firma?.id} projekte={projekte} geraete={geraeteApi.geraete} plan={planApi}
            darfPlanen={["administrator","geschaeftsfuehrer","bauleiter"].includes(aktiveRolle)} />}
        {tab === "regie"         && <RegieView key={projekt?.id} projekt={projekt} api={regieApi} geraete={geraeteApi.geraete} grundlagen={kalkulationsgrundlagen}
            kolonnen={kolonnen} einstellungen={regieEinstellungen} setEinstellungen={setRegieEinstellungen} angebote={angebote}
            onProjektSaetze={saetze => projektTeilSpeichern(projekt.id, { regie_saetze: saetze })}
            onAngebotSpeichern={angebotSpeichern} eigeneFirma={eigeneFirma} land={lohnEinstellungen?.bundesland || "NW"}
            darfErfassen={["administrator","geschaeftsfuehrer","bauleiter","polier","vorarbeiter"].includes(aktiveRolle)}
            darfAbrechnen={["administrator","geschaeftsfuehrer","bauleiter"].includes(aktiveRolle)} />}
        {tab === "geraete"       && <GeraeteView geraeteApi={geraeteApi} projekte={projekte} grundlagen={kalkulationsgrundlagen}
            darfBearbeiten={["administrator","geschaeftsfuehrer","bauleiter","polier"].includes(aktiveRolle)}
            darfStammdaten={["administrator","geschaeftsfuehrer","bauleiter"].includes(aktiveRolle)} land={lohnEinstellungen?.bundesland || "NW"} />}
        {tab === "lohn"          && <LohnView session={auth.session} firmaId={firma?.id} projekte={projekte} einstellungen={lohnEinstellungen}
            setEinstellungen={setLohnEinstellungen} status={lohnEinstellungenStatus} darfEinstellen={aktiveRolle === "administrator" || aktiveRolle === "geschaeftsfuehrer"} />}
        {tab === "ki_frage"      && <KiFrageView key={kiStartFrage} startFrage={kiStartFrage} projekt={projekt} aufgaben={felder} kolonnen={kolonnen} tagesberichte={aktProjektBerichte} kommentare={aktProjektKommentare} session={auth.session} />}
        {tab === "abschnitte"    && <AbschnitteView key={projekt?.id} projekt={projekt} rolle={aktiveRolle} session={auth.session} firmaId={firma?.id} />}
        {tab === "wareneingang"  && <WareneingangView key={projekt?.id} projekt={projekt} session={auth.session} firmaId={firma?.id} />}
        {tab === "sicherheit"    && <BaustelleArbeitsschutzView key={projekt?.id} projekt={projekt} kolonnen={kolonnen} api={asApi} rolle={aktiveRolle}
            nutzerName={[aktiveProfil?.vorname, aktiveProfil?.nachname].filter(Boolean).join(" ")} firmaName={eigeneFirma?.name || firma?.name || ""} />}
        {tab === "arbeitsschutz" && <ArbeitsschutzView session={auth.session} projekte={projekte} api={asApi} firmaName={eigeneFirma?.name || firma?.name || ""}
            darfBearbeiten={["administrator","geschaeftsfuehrer","bauleiter"].includes(aktiveRolle)} />}
        {tab === "abschluss"     && <BaustellenAbschlussView projekt={projekt} aufgaben={felder} tagesberichte={berichte} eigeneFirma={eigeneFirma} session={auth.session} onAbgeschlossen={changes => updateProjekt(projekt.id, changes)} />}
        {tab === "simulation"    && <SimulationView aufgaben={felder} kolonnen={kolonnen} projekt={projekt} projekte={projekte} session={auth.session} />}
        {tab === "angebot"       && <AngebotView projekt={projekt} aufgaben={felder} einheitspreise={einheitspreise} lvVorlagen={lvVorlagen} angebotVorlage={angebotVorlage} kalkulationspreise={kalkulationspreise} standardZuschlaege={standardZuschlaege} stammpositionen={stammpositionen} onStammpositionenAendern={stammpositionenStatus === "ok" ? setStammpositionen : null} eigeneFirma={eigeneFirma} angebote={angebote} onAngebotSpeichern={angebotSpeichern} firmaId={firma?.id} profil={aktiveProfil} rolle={aktiveRolle} angebotRegeln={angebotRegeln} kalkulationsgrundlagen={kalkulationsgrundlagen} onTerminplanErzeugen={aufgabenAusKalkulationAnlegen} co2Faktoren={co2Faktoren || []} oeffneAngebotId={angebotOeffnen} onGeoeffnet={() => setAngebotOeffnen(null)} session={auth.session} />}
        {tab === "leistung"      && <LeistungView projekt={projekt} angebote={angebote} baufortschritt={baufortschritt} zeitbuchungen={zeitbuchungen} kalkulationspreise={kalkulationspreise} onBaufortschrittSpeichern={baufortschrittSpeichern} stammpositionen={stammpositionen} setStammpositionen={stammpositionenStatus === "ok" ? setStammpositionen : null} istAdmin={aktiveRolle === "administrator" || aktiveRolle === "geschaeftsfuehrer"} session={auth.session} />}
        {tab === "rechnungen"    && <RechnungenView projekt={projekt} angebote={angebote} baufortschritt={baufortschritt} rechnungen={rechnungen} rechnungBestaetigungen={rechnungBestaetigungen} eigeneFirma={eigeneFirma} onBaufortschrittSpeichern={baufortschrittSpeichern} onRechnungSpeichern={rechnungSpeichern} onRechnungLoeschen={rechnungLoeschen} profil={aktiveProfil} datevEinstellungen={kalkulationsgrundlagen?.datev} />}
        {tab === "admin_params" && <AdminParameterView einheitspreise={einheitspreise} setEinheitspreise={setEinheitspreise} lvVorlagen={lvVorlagen} setLvVorlagen={setLvVorlagen} angebotVorlage={angebotVorlage} setAngebotVorlage={setAngebotVorlage} tagebuchVorlage={tagebuchVorlage} setTagebuchVorlage={setTagebuchVorlage} kalkulationspreise={kalkulationspreise} setKalkulationspreise={setKalkulationspreise} standardZuschlaege={standardZuschlaege} setStandardZuschlaege={setStandardZuschlaege} stammpositionen={stammpositionen} setStammpositionen={setStammpositionen} stammpositionenStatus={stammpositionenStatus} angebotRegeln={angebotRegeln} setAngebotRegeln={setAngebotRegeln} angebotRegelnStatus={angebotRegelnStatus} kalkulationsgrundlagen={kalkulationsgrundlagen || LEERE_GRUNDLAGEN} setKalkulationsgrundlagen={grundlagenAendern} kalkulationsgrundlagenStatus={kalkulationsgrundlagenStatus} co2Faktoren={co2Faktoren || []} setCo2Faktoren={setCo2Faktoren} co2FaktorenStatus={co2FaktorenStatus} projekte={projekte} session={auth.session} />}
        {tab === "nutzer"       && <NutzerVerwaltungView session={auth.session} kolonnen={kolonnen} firmaId={firma?.id} projekte={projekte} />}
        {tab === "firmen"       && <FirmenView owneFirma={eigeneFirma} setEigeneFirma={setEigeneFirma} subs={subs} setSubs={setSubs}
            onOnboardingReset={() => setOnboardingDone(false)} session={auth.session} firmaId={firma?.id} firma={firma} projekte={projekte} />}
        {tab === "profil"       && <MeinProfilView profil={aktiveProfil} session={auth.session} onProfilAktualisiert={auth.profilAktualisieren} pinPflicht={!!firma?.pin_pflicht} />}
        {tab === "abwesenheiten" && <AbwesenheitenView session={auth.session} profil={aktiveProfil} />}
        </React.Suspense>
      </>
    );
  }

  // ── Desktop-Rahmen (ab 1024 px) ──
  // Navigation nach Arbeitsbereichen; eine Baustelle ist eine Detailseite mit
  // Reitern. Firmen-Seiten (Finanzen, Lohn …) nutzen die Ansichten aus
  // tabInhalt() über den passenden tab-Wert.
  if (desktopAnsicht && !editProjekt && !neuProjekt) {
    const erlaubt = id => TABS.some(t => t.id === id);
    const istBuero = !nurVerwaltung && ["administrator", "geschaeftsfuehrer", "bauleiter"].includes(aktiveRolle);
    const UNTERSEITEN = {
      finanzen: ["finanzen"], lohn: ["lohn", "stunden"], planung: ["planung"], arbeitsschutz: ["arbeitsschutz"], fristen: ["fristen"], geraete: ["geraete"], stammdaten: ["admin_params"],
      einstellungen: ["firmen", "nutzer"], profil: ["profil"], abwesenheiten: ["abwesenheiten"],
    };
    const LABEL = { lohn: "Lohnvorerfassung", stunden: "Stunden-Export", firmen: "Unternehmen", nutzer: "Nutzer", dashboard: "Übersicht",
      gantt: "Zeitplan", regie: "Regieberichte", leistung: "Leistung & Soll-Ist", angebot: "Angebote & Nachträge", ki_frage: "KI fragen", simulation: "Simulation", wetter: "Wetter" };
    const label = id => LABEL[id] || ALLE_TABS.find(t => t.id === id)?.label || id;
    const aktiveProjekte = projekte.filter(p => !p.archiviert);
    const freigaben = firmenDaten.angebote.filter(a => a.interne_freigabe?.status === "angefragt").length;
    const fristenDringend = dringend(terminListe({ fristen: fristenApi.zeilen, sicherheiten: sicherheitenApi.zeilen, heute: new Date().toLocaleDateString("sv-SE"),
      abnahmeJeProjekt: abnahmeJeProjekt(projekte) }));
    const nav = [
      istBuero && { id: "cockpit", label: "Cockpit", Icon: LayoutGrid },
      !nurVerwaltung && { id: "baustellen", label: "Baustellen", Icon: Building2, zahl: aktiveProjekte.length || null },
      erlaubt("angebot") && { id: "angebote", label: "Angebote", Icon: FileText, zahl: freigaben || null },
      istBuero && erlaubt("angebot") && { id: "kalkulation", label: "Kalkulation", Icon: Calculator },
      erlaubt("finanzen") && { id: "finanzen", label: "Finanzen", Icon: Landmark },
      erlaubt("planung") && { id: "planung", label: "Planung", Icon: CalendarRange },
      erlaubt("fristen") && { id: "fristen", label: "Sicherheiten & Fristen", Icon: ShieldCheck, zahl: fristenDringend || null },
      erlaubt("arbeitsschutz") && { id: "arbeitsschutz", label: "Arbeitsschutz", Icon: HardHat },
      (erlaubt("lohn") || erlaubt("stunden")) && { id: "lohn", label: "Lohn & Zeiten", Icon: Wallet },
      erlaubt("geraete") && { id: "geraete", label: "Geräte", Icon: Forklift },
      erlaubt("admin_params") && { id: "stammdaten", label: "Stammdaten", Icon: Database },
      (erlaubt("firmen") || erlaubt("nutzer")) && { id: "einstellungen", label: "Einstellungen", Icon: Settings },
    ].filter(Boolean);
    const startSeite = nurVerwaltung ? "einstellungen" : istBuero ? "cockpit" : "baustellen";
    const seite = aktivId ? "baustelle" : (nav.some(n => n.id === desktopSeite) || UNTERSEITEN[desktopSeite] ? desktopSeite : startSeite);

    const geheZu = id => {
      setAktivId(null);
      setDesktopSeite(id);
      const unter = (UNTERSEITEN[id] || []).filter(erlaubt);
      if (unter.length) setTab(unter[0]);
      if (id === "angebote" || id === "cockpit" || id === "baustellen") firmenDaten.neuLaden();
    };
    const baustelleOeffnen = (id, tabId = "dashboard") => {
      const p = projekte.find(x => String(x.id) === String(id));
      if (!p) return;
      setAktivId(p.id);
      // Rollen ohne Übersicht (z. B. Facharbeiter) landen im ersten erlaubten Reiter,
      // sonst zeigt die Seite Inhalt, zu dem kein Reiter markiert ist
      setTab(erlaubt(tabId) ? tabId : (["aufgaben", "stempeln", "tagebuch", "kolonnen"].find(erlaubt) || tabId));
    };
    // Sprungziele aus Schnellstart und Checkliste (hilfe/schnellstart.js)
    zielOeffnenRef.current = ziel => {
      if (ziel.seite && (nav.some(n => n.id === ziel.seite) || UNTERSEITEN[ziel.seite])) {
        geheZu(ziel.seite);
        if (ziel.tab && erlaubt(ziel.tab)) setTab(ziel.tab);
      } else if (ziel.tab && erlaubt(ziel.tab)) {
        const p = projekte.find(x => String(x.id) === String(aktivId)) || aktiveProjekte[0];
        if (p) baustelleOeffnen(p.id, ziel.tab); else geheZu("baustellen");
      }
    };
    const ersteSchritte = <ErsteSchritte rolle={istVerwalter ? "administrator" : aktiveRolle} profilId={aktiveProfil?.id} onZiel={z => zielOeffnenRef.current?.(z)}
      kontext={{ eigeneFirma, kalkulationsgrundlagen, stammpositionen, projekte, profil: aktiveProfil }} />;
    const projektReiter = (projekt?.archiviert ? ["abschluss"]
      : ["dashboard", "aufgaben", "gantt", "tagebuch", "regie", "kolonnen", ...(istBuero ? [] : ["stempeln"]), "leistung", "abschnitte", "wareneingang", "sicherheit", "kosten", "angebot", "rechnungen", "abschluss"])
      .filter(erlaubt).map(id => ({ id, label: label(id) }));

    const knopf = (text, onClick, haupt = false) => (
      <button onClick={onClick} style={{ height: 40, padding: "0 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, fontWeight: 500, cursor: "pointer",
        border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" }}>{text}</button>
    );
    const kannNeu = rolleConfig?.kannBearbeiten !== false;
    const kannAnlegen = !!rolleConfig?.kannBaustelleAnlegen;

    // Eigener Bereich mit eigener Navigation (src/kalkulation)
    if (seite === "kalkulation") {
      return (
        <React.Suspense fallback={<TabLadeFallback />}>
          <KalkulationBereich session={auth.session} firmaId={firma?.id} rolle={aktiveRolle} firmenName={eigeneFirma?.name || firma?.name}
            baustellen={projekte} alteAngebote={firmenDaten.angebote} dark={theme.dark} onThemeWechsel={theme.toggle}
            stammdaten={{ kalkulationspreise, stammpositionen, kalkulationsgrundlagen, standardZuschlaege, eigeneFirma, einheitspreise, lvVorlagen, bundesland: lohnEinstellungen?.bundesland || "NW",
              onStammpositionenAendern: stammpositionenStatus === "ok" || !auth.session ? setStammpositionen : null }}
            onZurueck={() => geheZu(startSeite)} />
        </React.Suspense>
      );
    }

    let titel, untertitel = null, kopfzeile = null, aktionen = null, reiter = null, aktiverReiter = null, onReiter = null, inhalt;
    if (seite === "baustelle") {
      titel = projekt?.name || "Baustelle";
      untertitel = [projekt?.projektnummer, [projekt?.plz, projekt?.ort].filter(Boolean).join(" "), projekt?.auftraggeber].filter(Boolean).join(" · ") || null;
      kopfzeile = <button onClick={() => geheZu("baustellen")} style={{ all: "unset", cursor: "pointer", color: "var(--text2)" }}>Baustellen</button>;
      reiter = projektReiter; aktiverReiter = tab; onReiter = setTab;
      aktionen = <>
        {tab === "dashboard" && erlaubt("ki_frage") && knopf("KI fragen", () => { setKiStartFrage(""); setTab("ki_frage"); })}
        {tab === "gantt" && erlaubt("simulation") && knopf("Simulation", () => setTab("simulation"))}
        {["ki_frage", "simulation", "wetter"].includes(tab) && knopf("Zurück zur Übersicht", () => setTab("dashboard"))}
        {tab === "dashboard" && kannNeu && knopf("Baustelle bearbeiten", () => setEditProjekt(true))}
      </>;
      inhalt = tabInhalt();
    } else if (seite === "cockpit") {
      titel = "Cockpit";
      const jetzt = new Date();
      untertitel = jetzt.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      aktionen = kannAnlegen ? knopf("Neue Baustelle", () => setNeuProjekt(true), true) : null;
      inhalt = <>{ersteSchritte}<CockpitView session={auth.session} projekte={aktiveProjekte} firmenDaten={firmenDaten} kalkulationspreise={kalkulationspreise}
        onProjektOeffnen={(id, tabId) => id == null ? geheZu(tabId) : baustelleOeffnen(id, tabId)} /></>;
    } else if (seite === "baustellen") {
      titel = "Baustellen";
      aktionen = kannAnlegen ? knopf("Neue Baustelle", () => setNeuProjekt(true), true) : null;
      inhalt = <BaustellenListeView projekte={projekte} firmenDaten={firmenDaten} geldSichtbar={istBuero} onOeffnen={id => baustelleOeffnen(id)}
        archiv={<ArchivView firmaId={firma?.id} session={auth.session} onOeffnen={archivProjektOeffnen} />} />;
    } else if (seite === "angebote") {
      titel = "Angebote";
      untertitel = "Angebote und Nachträge aller Baustellen";
      inhalt = <AngeboteListeView projekte={projekte} firmenDaten={firmenDaten}
        onOeffnen={(projektId, angebotId) => { setAngebotOeffnen(angebotId); baustelleOeffnen(projektId, "angebot"); }} />;
    } else {
      const TITEL = { finanzen: "Finanzen", lohn: "Lohn & Zeiten", geraete: "Geräte", planung: "Planung", arbeitsschutz: "Arbeitsschutz", fristen: "Sicherheiten & Fristen", stammdaten: "Stammdaten", einstellungen: "Einstellungen", profil: "Mein Profil", abwesenheiten: "Abwesenheit" };
      titel = TITEL[seite];
      const unter = (UNTERSEITEN[seite] || []).filter(erlaubt);
      if (unter.length > 1) { reiter = unter.map(id => ({ id, label: label(id) })); aktiverReiter = tab; onReiter = setTab; }
      if (seite === "fristen") untertitel = "Bürgschaften, Einbehalte, Gewährleistung und Vertragsfristen aller Baustellen";
      if (seite === "planung") untertitel = "Kolonnen und Geräte je Kalenderwoche über alle Baustellen";
      if (seite === "arbeitsschutz") untertitel = "Qualifikationen, Unterweisungen und Gefährdungsbeurteilungen aller Baustellen";
      if (seite === "geraete") untertitel = "Standort, Prüffristen und interne Miete";
      if (seite === "stammdaten") untertitel = "Stammpositionen, Preise, Vorlagen und Regeln für die Kalkulation";
      // Ohne passenden Reiter (z. B. Startseite des Administrators) den ersten wählen
      if (!unter.includes(tab) && unter.length) setTab(unter[0]);
      inhalt = unter.includes(tab) ? tabInhalt() : null;
    }

    const befehle = [
      { id: "hilfe", label: "Hilfe und Handbuch", gruppe: "Hilfe", immer: true,
        anzeige: t => t ? `Im Handbuch suchen: „${t}“` : "Hilfe und Handbuch öffnen",
        aktion: t => oeffneHilfe(t ? { suche: t } : null) },
      { id: "ki", label: "KI fragen", gruppe: "KI", immer: true,
        anzeige: t => aktivId ? (t ? `KI fragen: „${t}“` : `KI zu ${projekt?.name || "dieser Baustelle"} fragen`) : "KI fragen (zuerst eine Baustelle öffnen)",
        aktion: t => { if (!aktivId) { geheZu("baustellen"); return; } setKiStartFrage(t); setTab("ki_frage"); } },
      ...(aktivId ? projektReiter.map(r => ({ id: `r-${r.id}`, label: r.label, gruppe: projekt?.name || "Baustelle", aktion: () => setTab(r.id) })) : []),
      ...nav.map(n => ({ id: `n-${n.id}`, label: n.label, gruppe: "Seiten", aktion: () => geheZu(n.id) })),
      ...aktiveProjekte.map(p => ({ id: `p-${p.id}`, label: p.name, suchtext: [p.projektnummer, p.ort, p.auftraggeber].join(" "), gruppe: "Baustellen",
        hinweis: p.projektnummer || p.ort || "", aktion: () => baustelleOeffnen(p.id) })),
    ];

    return (
      <DesktopShell
        nav={nav} aktivNav={seite === "baustelle" ? "baustellen" : seite} onNav={geheZu}
        titel={titel} untertitel={untertitel} kopfzeile={kopfzeile} aktionen={aktionen}
        reiter={reiter} aktiverReiter={aktiverReiter} onReiter={onReiter} befehle={befehle}
        firmenName={eigeneFirma?.name || firma?.name} rolleLabel={ROLLEN[aktiveRolle]?.label}
        nutzerName={[aktiveProfil?.vorname, aktiveProfil?.nachname].filter(Boolean).join(" ")}
        onProfil={erlaubt("profil") ? () => geheZu("profil") : null}
        onAbwesenheit={erlaubt("abwesenheiten") ? () => geheZu("abwesenheiten") : null}
        dark={theme.dark} onThemeWechsel={theme.toggle} onAbmelden={abmelden} verbunden={sbConnected}>
        <PlanGuard firma={firma} ressource="app" rolle={aktiveRolle} session={auth.session}>
          <React.Suspense fallback={<TabLadeFallback />}>{inhalt}</React.Suspense>
        </PlanGuard>
      </DesktopShell>
    );
  }

  // Sprungziele aus Schnellstart und Checkliste in der App-Ansicht
  zielOeffnenRef.current = ziel => {
    const SEITE_ZU_TAB = { stammdaten: "admin_params", planung: "planung", fristen: "fristen", finanzen: "finanzen", lohn: "lohn",
      arbeitsschutz: "arbeitsschutz", geraete: "geraete", profil: "profil", abwesenheiten: "abwesenheiten" };
    if (ziel.seite === "einstellungen" && ziel.tab === "firmen" && !appSchlank) { setAktivId(null); setHomeTab("firmen"); return; }
    const tabId = ziel.tab || SEITE_ZU_TAB[ziel.seite];
    if (tabId && TABS.some(x => x.id === tabId)) {
      const p = projekte.find(x => String(x.id) === String(aktivId)) || projekte.find(x => !x.archiviert);
      if (p) { setAktivId(p.id); setTab(tabId); return; }
    }
    setAktivId(null); setHomeTab("projekte");
  };

  if (!aktivId) {

    // Baustelle anlegen → direkt Formular zeigen
    if (neuProjekt) {
      return (
        <ProjektFormular
          subs={subs}
          onSave={handleSaveProjekt}
          onClose={() => setNeuProjekt(false)}
          speicherFehler={projekteLadeFehler}
          session={auth.session}
          istAdmin={aktiveRolle === "administrator"}
        />
      );
    }

    const verzugGesamt = projekte.reduce((s,p) => {
      const eltern = (p.felder||[]).filter(f=>!f.parentId);
      return s + eltern.filter(f=>f.status!=="done" && f.geplant && new Date(f.geplant)<new Date()).length;
    }, 0);

    // Nur für die Anzeige sortieren, "projekte" selbst bleibt unangetastet
    // (andere Stellen wie der Stempeln-Tab verlassen sich auf projekte[0]
    // als Default-Auswahl). .sort() ist stabil, "zuletzt" behält also die
    // von Supabase gelieferte created_at.desc-Reihenfolge einfach bei.
    // Archivierte Baustellen (siehe archivProjektOeffnen) können in diesem
    // selben projekte-Array landen, sobald man sie aus dem Archiv öffnet —
    // hier trotzdem ausblenden, die gehören in den Archiv-Tab, nicht in
    // "Meine Baustellen".
    const projekteSortiert = [...projekte].filter(p => !p.archiviert).sort((a, b) => {
      if (projektSort === "name")   return (a.name||"").localeCompare(b.name||"", "de");
      if (projektSort === "nummer") return (a.projektnummer||"").localeCompare(b.projektnummer||"", "de", { numeric:true });
      return 0;
    });

    return (
      <>
        <div style={{ background:"var(--bg)", minHeight:"100dvh", color:"var(--text)" }}>

          {/* Header — dunkler Anker */}
          <div style={{ background:"var(--ink)", color:"#fff", padding:"20px 18px 0",
            paddingTop:"calc(20px + env(safe-area-inset-top))" }}>
            <div style={{ display:"flex", justifyContent:"space-between",
              alignItems:"flex-start" }}>
              <div>
                <div style={{ fontSize:11, fontWeight:700, letterSpacing:2.4,
                  textTransform:"uppercase", color:"var(--yellow)" }}>Polaris</div>
                <div style={{ fontSize:25, fontWeight:800, letterSpacing:-0.8,
                  marginTop:6, lineHeight:1.1 }}>
                  Moin{aktiveProfil?.vorname ? `, ${aktiveProfil.vorname}` : ""}
                </div>
                <div style={{ fontSize:12.5, color:"var(--ink-text2)", marginTop:2 }}>
                  {new Date().toLocaleDateString("de-DE", { weekday:"long", day:"2-digit", month:"long" })}
                </div>
              </div>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <HilfeKnopf hell />
                <ThemeToggle dark={theme.dark} toggle={theme.toggle} />
                <div style={{ width:40, height:40, background:"rgba(255,255,255,.08)",
                  display:"flex", alignItems:"center", justifyContent:"center", position:"relative" }}>
                  <Bell size={18} />
                  {(firmaLadeFehler || projekteLadeFehler) && (
                    <div style={{ position:"absolute", top:9, right:10, width:7, height:7,
                      background:"var(--yellow)", borderRadius:"50%" }} />
                  )}
                </div>
                <button onClick={abmelden} title="Abmelden"
                  style={{ width:40, height:40, background:"rgba(255,255,255,.08)", border:"none",
                    color:"#fff", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
                  <LogOut size={17} />
                </button>
              </div>
            </div>

            <div style={{ display:"flex", gap:8, marginTop:14 }}>
              <RollenBadge rolle={aktiveRolle} />
            </div>

            {/* Stat-Streifen */}
            <div style={{ display:"flex", gap:10, marginTop:16 }}>
              <div style={{ flex:1, background:"rgba(255,255,255,.07)", padding:"9px 14px",
                borderLeft:"3px solid var(--yellow)" }}>
                <div className="num" style={{ fontSize:24, fontWeight:800, lineHeight:1 }}>{projekte.length}</div>
                <div style={{ fontSize:10.5, color:"var(--ink-text2)", fontWeight:700, marginTop:3 }}>
                  {projekte.length === 1 ? "Baustelle" : "Baustellen"}
                </div>
              </div>
              <div style={{ flex:1, background:"rgba(255,255,255,.07)", padding:"9px 14px",
                borderLeft:`3px solid ${verzugGesamt > 0 ? "#EF4444" : "#22C55E"}` }}>
                <div className="num" style={{ fontSize:24, fontWeight:800, lineHeight:1 }}>{verzugGesamt}</div>
                <div style={{ fontSize:10.5, color:"var(--ink-text2)", fontWeight:700, marginTop:3 }}>Verzug</div>
              </div>
            </div>

            {/* Home Tabs — kein "Supervisor"-Tab mehr hier: ein
                ist_supervisor-Profil erreicht diese Ansicht serverseitig gar
                nicht mehr, siehe SupervisorShell-Weiche weiter oben in
                App.jsx ("Der Supervisor soll Zugriff auf keine Unternehmen
                haben, nur diese Fenster sehen"). */}
            <div style={{ display:"flex", gap:22, marginTop:18 }}>
              {[["projekte","Baustellen"],["firmen","Unternehmen"],["archiv","Archiv"]].filter(([id]) => !(id === "firmen" && appSchlank))
                .map(([id,label]) => (
                <button key={id} onClick={() => setHomeTab(id)}
                  style={{ background:"none", border:"none", cursor:"pointer",
                    padding:"0 0 10px", fontFamily:"inherit", fontSize:13, fontWeight:700,
                    color: homeTab===id ? "#fff" : "var(--ink-text2)",
                    borderBottom:`3px solid ${homeTab===id ? "var(--yellow)" : "transparent"}` }}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding:"18px 14px 100px" }}>
            {firmaLadeFehler && (
              <div style={{ background:"var(--rbg)", color:"var(--red)",
                padding:"9px 16px", marginBottom:10, fontSize:12,
                border:"1px solid var(--red)" }}>
                {firmaLadeFehler}
              </div>
            )}

            {projekteLadeFehler && (
              <div style={{ background:"var(--rbg)", color:"var(--red)",
                padding:"9px 16px", marginBottom:10, fontSize:12,
                border:"1px solid var(--red)" }}>
                {projekteLadeFehler}
              </div>
            )}

            {homeTab === "projekte" && (
              <>
                <ErsteSchritte rolle={istVerwalter ? "administrator" : aktiveRolle} profilId={aktiveProfil?.id} onZiel={z => zielOeffnenRef.current?.(z)}
                  kontext={{ eigeneFirma, kalkulationsgrundlagen, stammpositionen, projekte, profil: aktiveProfil }} />
                <div style={{ display:"flex", justifyContent:"space-between",
                  alignItems:"center", marginBottom:9 }}>
                  <div style={{ color:"var(--text)", fontWeight:800, fontSize:13 }}>
                    Meine Baustellen
                  </div>
                  <div style={{ position:"relative" }} ref={projektSortRef}>
                    <button onClick={() => setProjektSortOffen(o => !o)}
                      style={{ display:"flex", alignItems:"center", gap:5, color:"var(--muted)",
                        fontSize:12, fontWeight:600, background:"none", border:"none",
                        padding:0, cursor:"pointer", fontFamily:"inherit" }}>
                      <Ellipsis size={14} />
                      {PROJEKT_SORT_OPTIONEN.find(o => o.id===projektSort)?.label}
                    </button>
                    {projektSortOffen && (
                      <div style={{ position:"absolute", top:"calc(100% + 6px)", right:0, zIndex:20,
                        background:"var(--surface)", border:"1px solid var(--border)",
                        minWidth:160, boxShadow:"0 4px 16px rgba(0,0,0,.18)" }}>
                        {PROJEKT_SORT_OPTIONEN.map(o => (
                          <div key={o.id}
                            onClick={() => { setProjektSort(o.id); setProjektSortOffen(false); }}
                            style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
                              gap:10, padding:"10px 12px", cursor:"pointer", fontSize:12.5,
                              fontWeight: projektSort===o.id ? 700 : 500,
                              color: projektSort===o.id ? "var(--text)" : "var(--muted)" }}>
                            {o.label}
                            {projektSort===o.id && <Check size={13} />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {projekte.length === 0 && (
                  <div style={{ textAlign:"center", padding:"29px 20px",
                    color:"var(--muted)", fontSize:14 }}>
                    <Building2 size={44} style={{ marginBottom:12, opacity:0.5 }} />
                    <div style={{ fontWeight:700, color:"var(--text)", marginBottom:6 }}>
                      Noch keine Baustellen
                    </div>
                    <div style={{ marginBottom:14 }}>{rolleConfig?.kannBaustelleAnlegen
                      ? "Leg deine erste Baustelle an um loszulegen."
                      : "Sobald das Büro dich einer Baustelle zuordnet, erscheint sie hier."}</div>
                    {!rolleConfig?.kannBaustelleAnlegen ? null : auth.session?.access_token && !firma?.id ? (
                      <div style={{ color:"var(--muted)", fontSize:13 }}>
                        Firmendaten werden geladen…
                      </div>
                    ) : (
                      <button onClick={() => setNeuProjekt(true)}
                        style={{ background:"var(--yellow)", color:"#1a1200",
                          border:"none", padding:"14px 28px",
                          fontWeight:800, fontSize:16, cursor:"pointer",
                          fontFamily:"inherit" }}>
                        Erste Baustelle anlegen
                      </button>
                    )}
                  </div>
                )}

                {projekteSortiert.map(p => {
                  const eltern  = (p.felder||[]).filter(f=>!f.parentId);
                  const done    = eltern.filter(f=>f.status==="done").length;
                  const total   = eltern.length;
                  const pct     = total > 0 ? Math.round(done/total*100) : 0;
                  const delayed = eltern.filter(f=>f.status!=="done" && f.geplant && new Date(f.geplant)<new Date()).length;
                  return (
                    <div key={p.id} onClick={() => { setAktivId(p.id); setTab("dashboard"); }}
                      style={{ background:"var(--surface)",
                        border:"1px solid var(--border)", marginBottom:9, cursor:"pointer" }}>
                      <div style={{ height:4, background:p.farbe }} />
                      <div style={{ padding:"12px 18px" }}>
                        <div style={{ display:"flex", justifyContent:"space-between",
                          alignItems:"flex-start", gap:10 }}>
                          <div style={{ flex:1 }}>
                            <div style={{ color:"var(--text)", fontWeight:700,
                              fontSize:16.5, letterSpacing:-0.3 }}>{p.name}</div>
                            <div style={{ display:"flex", alignItems:"center", gap:5,
                              color:"var(--muted)", fontSize:12, marginTop:4 }}>
                              <MapPin size={13} />
                              {[p.adresse, [p.plz, p.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
                            </div>
                          </div>
                          {total > 0 && (
                            <div className="num" style={{ fontSize:22, fontWeight:800, color:"var(--text)", lineHeight:1 }}>
                              {pct}<span style={{ fontSize:13, color:"var(--muted)" }}>%</span>
                            </div>
                          )}
                        </div>

                        {total > 0 && (
                          <div style={{ height:6, background:"var(--surface2)", marginTop:12 }}>
                            <div style={{ height:"100%", width:`${pct}%`, background:p.farbe,
                              transition:"width 0.5s" }} />
                          </div>
                        )}

                        <div style={{ display:"flex", gap:6, marginTop:12, flexWrap:"wrap" }}>
                          <Chip icon={PROJEKTTYPEN[p.typ]?.icon||"🏗️"} label={PROJEKTTYPEN[p.typ]?.label||p.typ} />
                          {p.projektnummer && <Chip icon={<Hash size={11} />} label={p.projektnummer} />}
                          {delayed > 0 && (
                            <div style={{ display:"flex", alignItems:"center", gap:5,
                              background:"var(--rbg)", color:"var(--red)", padding:"5px 9px",
                              fontSize:11, fontWeight:700 }}>
                              <TriangleAlert size={13} />{delayed} Verzug
                            </div>
                          )}
                        </div>
                        {total === 0 && (
                          <div style={{ color:"var(--muted)", fontSize:12,
                            marginTop:10 }}>Noch keine Felder angelegt</div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Neue Baustelle — nur wenn schon mindestens eine existiert:
                    im Leerzustand übernimmt der große "Erste Baustelle
                    anlegen"-Button oben dieselbe Aktion, zwei Buttons dafür
                    wären doppelt. */}
                {projekte.length > 0 && rolleConfig?.kannBaustelleAnlegen && (
                  <div onClick={() => setNeuProjekt(true)}
                    style={{ border:"2px dashed var(--yellow)",
                      display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                      padding:"12px", textAlign:"center", cursor:"pointer",
                      background:"var(--ybg)", color:"var(--ydark)",
                      fontWeight:700, fontSize:14 }}>
                    <Plus size={18} />Neue Baustelle
                  </div>
                )}
              </>
            )}

            {homeTab === "archiv" && (
              <ArchivView firmaId={firma?.id} session={auth.session} onOeffnen={archivProjektOeffnen} />
            )}

            {homeTab === "firmen" && !appSchlank && (
              <React.Suspense fallback={<TabLadeFallback />}>
                <FirmenView
                  owneFirma={eigeneFirma}
                  setEigeneFirma={setEigeneFirma}
                  subs={subs}
                  setSubs={setSubs}
                  onOnboardingReset={() => setOnboardingDone(false)}
                  session={auth.session}
                  firmaId={firma?.id}
                />
              </React.Suspense>
            )}
          </div>
        </div>

      </>
    );
  }

  // ── Projekt bearbeiten ──
  if (editProjekt && projekt) {
    return (
      <ProjektFormular
        initial={projekt}
        subs={subs}
        onSave={handleSaveProjekt}
        onClose={() => setEditProjekt(false)}
        speicherFehler={projekteLadeFehler}
        session={auth.session}
        istAdmin={aktiveRolle === "administrator"}
        firmaId={firma?.id}
        profil={aktiveProfil}
      />
    );
  }

  // ── Neue Baustelle (aus dem Aktenregister heraus aufrufbar) ──
  if (neuProjekt) {
    return (
      <ProjektFormular
        subs={subs}
        onSave={handleSaveProjekt}
        onClose={() => setNeuProjekt(false)}
        speicherFehler={projekteLadeFehler}
        session={auth.session}
        istAdmin={aktiveRolle === "administrator"}
      />
    );
  }


  return (
    // position:fixed auf html/body war der Bug (siehe theme.css) — aber
    // eine weitere Lücke zur Referenz-PWA blieb: die hat zusätzlich
    // #root { height:100dvh } in ihrem globalen CSS, wir hatten height
    // bisher nur auf diesem Shell-Div selbst gesetzt, nie auf #root
    // (siehe theme.css). Jetzt exakt nachgezogen, statt auf einen anderen
    // Mechanismus (window.screen.height) auszuweichen.
    // Scroll-Eindämmung kommt allein über overscroll-behavior (html/body,
    // siehe theme.css) plus das eigene overflow:"hidden" hier.
    <div style={{ height:"100dvh", width:"100%",
      display:"flex", flexDirection:"column", overflow:"hidden",
      background:"var(--bg)", color:"var(--text)" }}>

      {/* ── TOP BAR — dunkler Anker ──
          Kein zusätzlicher Abstand über den Notch/Dynamic-Island-Bereich
          hinaus — jeder Pixel Platz zählt auf dem kleinen Bildschirm. */}
      <div data-navigation style={{ background:"var(--ink)", padding:"13px 16px 0",
        paddingTop:"env(safe-area-inset-top)",
        flexShrink:0, zIndex:60 }}>
        <div style={{ display:"flex", justifyContent:"space-between",
          alignItems:"center", marginBottom:7 }}>
          {/* Zurück zur Übersicht — bisher gab es dafür keinen Weg in der
              App selbst (aktivId wurde nirgends außer per Browser-Zurück
              wieder auf null gesetzt), in einer installierten PWA ganz ohne
              Browser-Chrome kam man faktisch nie mehr zurück. */}
          <button onClick={() => { setAktivId(null); setTab("dashboard"); }}
            style={{ display:"flex", alignItems:"center", gap:4, minWidth:0, flexShrink:1,
              overflow:"hidden", background:"none", border:"none", padding:0, cursor:"pointer" }}>
            <ChevronLeft size={18} color="var(--ink-text2)" style={{ flexShrink:0 }} />
            <div style={{ fontWeight:800, fontSize:18, letterSpacing:-0.6,
              color:"#fff", lineHeight:1, whiteSpace:"nowrap" }}>
              <span style={{ color:"var(--yellow)" }}>★</span> POLARIS
            </div>
          </button>
          <div style={{ display:"flex", gap:6, alignItems:"center", flexShrink:0 }}>
            <div style={{ width:8, height:8, borderRadius:4, flexShrink:0,
              background: sbConnected ? "#22C55E" : "var(--ink-text2)" }} />
            <HilfeKnopf hell groesse={34} />
            <span data-navigation-frei style={{ display:"contents" }}><ThemeToggle dark={theme.dark} toggle={theme.toggle} /></span>
            <button onClick={abmelden}
              style={{ width:34, height:34, flexShrink:0,
                background:"rgba(255,255,255,.08)", border:"none", color:"#fff",
                cursor:"pointer", display:"flex",
                alignItems:"center", justifyContent:"center" }}
              title="Abmelden">
              <LogOut size={15} />
            </button>
          </div>
        </div>

        {/* ── AKTENREGISTER ── */}
        <Aktenregister
          projekte={projekte}
          aktivId={aktivId}
          onSelect={id => { setAktivId(id); setTab("dashboard"); }}
          onNeu={rolleConfig?.kannBaustelleAnlegen ? () => setNeuProjekt(true) : undefined}
        />
      </div>

      {/* ── PROJEKT INFO STRIP — nur auf dem Dashboard, stört sonst nur ── */}
      {tab === "dashboard" && <ProjektInfoStrip projekt={projekt} aufgaben={felder}
        onEdit={rolleConfig?.kannBearbeiten !== false ? () => setEditProjekt(true) : undefined} />}

      {/* ── CONTENT — einziger scrollender Bereich ── */}
      <PlanGuard firma={firma} ressource="app" rolle={aktiveRolle} session={auth.session}>
      <div style={{ padding:"16px 14px 20px", background:"var(--bg)",
        flex:"1 1 0", minHeight:0, overflowY:"auto", WebkitOverflowScrolling:"touch",
        overscrollBehaviorY:"contain" }}>
        {tabInhalt()}
      </div>
      </PlanGuard>

      {/* ── BOTTOM NAV — Flex-Geschwister statt position:fixed, siehe Kommentar oben ──
          Der Home-Indicator-Sicherheitsabstand bleibt (Labels/Buttons sollen
          nicht unter der Wisch-Geste liegen), aber so knapp wie möglich —
          14px weniger als der volle Sicherheitsabstand, nie unter 4px.
          Bei einer archivierten Baustelle (BaustellenAbschlussView, nur
          lesend) komplett ausgeblendet: Dashboard/Aufgaben/Tagebuch/
          Kolonnen & Co. sind Live-Bearbeitungs-Tabs einer aktiven Baustelle
          — bei einer bereits abgeschlossenen Akte gäbe es darüber sonst
          einen Weg, sie nachträglich doch noch zu bearbeiten, und die Tabs
          passen inhaltlich schlicht nicht zu einer geschlossenen Baustelle. */}
      {!projekt?.archiviert && (
      <div data-navigation style={{ flexShrink:0,
        background:"var(--surface)", borderTop:"1px solid var(--border)",
        display:"flex", padding:"6px 6px",
        paddingBottom:"max(4px, calc(env(safe-area-inset-bottom) - 14px))" }}>
        {hauptTabs.map(t => {
          const Icon = TAB_ICONS[t.id];
          const aktiv = tab===t.id;
          return (
            <button key={t.id} onClick={() => { setTab(t.id); setZeigeMehr(false); }}
              style={{ flex:1, minWidth:0, display:"flex", flexDirection:"column", alignItems:"center",
                gap:4, background:"none", border:"none", cursor:"pointer", fontFamily:"inherit",
                color: aktiv ? "var(--ink)" : "var(--muted)" }}>
              <div style={{ background: aktiv ? "var(--yellow)" : "transparent",
                padding:"7px 12px", display:"flex" }}>
                {Icon ? <Icon size={20} /> : <span style={{ fontSize:20 }}>{t.icon}</span>}
              </div>
              <div style={{ fontSize:10, fontWeight: aktiv ? 700 : 600 }}>{t.label}</div>
            </button>
          );
        })}
        {mehrTabs.length > 0 && (
          <button onClick={() => setZeigeMehr(m => !m)} data-navigation-frei
            style={{ flex:1, minWidth:0, display:"flex", flexDirection:"column", alignItems:"center",
              gap:4, background:"none", border:"none", cursor:"pointer", fontFamily:"inherit",
              color: (aktivInMehr || zeigeMehr) ? "var(--ink)" : "var(--muted)" }}>
            <div style={{ background: (aktivInMehr || zeigeMehr) ? "var(--yellow)" : "transparent",
              padding:"7px 12px", display:"flex" }}>
              <Ellipsis size={20} />
            </div>
            <div style={{ fontSize:10, fontWeight: (aktivInMehr || zeigeMehr) ? 700 : 600 }}>Mehr</div>
          </button>
        )}
      </div>
      )}

      {/* ── MEHR-MENÜ (Bottom Sheet) ── */}
      {zeigeMehr && !projekt?.archiviert && (
        <div style={{ position:"fixed", top:0, left:0, right:0, bottom:0,
          background:"rgba(11,17,32,0.55)", zIndex:60 }}
          onClick={() => setZeigeMehr(false)}>
          <div onClick={e => e.stopPropagation()} data-navigation
            style={{ position:"absolute", bottom:0, left:0, right:0,
              background:"var(--surface)", transform:`translateY(${mehrDragY}px)`,
              transition: mehrDragging ? "none" : "transform 0.25s ease",
              padding:"14px 16px", paddingBottom:"calc(20px + env(safe-area-inset-bottom))" }}>
            {/* Der sichtbare Griff ist nur 4px hoch — als alleiniges Touch-
                Ziel auf einem echten Finger (~40-44px) praktisch nicht
                sicher zu treffen, das Wischen landete also meist neben dem
                Element und onTouchStart feuerte nie. Die Touch-Handler
                sitzen jetzt auf einem deutlich größeren, unsichtbaren
                Bereich darum herum statt direkt auf dem 4px-Strich. */}
            <div
              onTouchStart={e => { mehrDragStartY.current = e.touches[0].clientY; setMehrDragging(true); }}
              onTouchMove={e => {
                if (mehrDragStartY.current == null) return;
                const delta = e.touches[0].clientY - mehrDragStartY.current;
                if (delta > 0) setMehrDragY(delta);
              }}
              onTouchEnd={() => {
                if (mehrDragY > 80) setZeigeMehr(false);
                setMehrDragY(0);
                mehrDragStartY.current = null;
                setMehrDragging(false);
              }}
              style={{ display:"flex", justifyContent:"center",
                padding:"12px 0 20px", margin:"-12px 0 -2px", touchAction:"none" }}>
              <div style={{ width:40, height:4, background:"rgba(0,0,0,.15)" }} />
            </div>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
              <div style={{ color:"var(--text)", fontWeight:800, fontSize:15 }}>Weitere Funktionen</div>
              <button onClick={() => setZeigeMehr(false)}
                style={{ width:30, height:30, background:"var(--surface2)", border:"none",
                  color:"var(--text2)", cursor:"pointer" }}>✕</button>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
              {mehrTabs.map(t => {
                const Icon = TAB_ICONS[t.id];
                return (
                <button key={t.id} onClick={() => { setTab(t.id); setZeigeMehr(false); }}
                  style={{ background: tab===t.id ? "var(--ybg)" : "var(--surface2)",
                    border:`1px solid ${tab===t.id ? "var(--yellow)" : "var(--border)"}`,
                    padding:"14px 8px", cursor:"pointer",
                    display:"flex", flexDirection:"column", alignItems:"center",
                    gap:6, fontFamily:"inherit" }}>
                  <span style={{ display:"flex", color: tab===t.id ? "var(--ydark)" : "var(--text2)" }}>
                    {Icon ? <Icon size={20} /> : <span style={{ fontSize:22 }}>{t.icon}</span>}
                  </span>
                  <span style={{ color: tab===t.id ? "var(--ydark)" : "var(--text2)",
                    fontSize:11, fontWeight:600, textAlign:"center" }}>{t.label}</span>
                </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <PWABanner pwa={pwa} />
    </div>
  );
}
