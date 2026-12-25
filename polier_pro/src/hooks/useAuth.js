import { useState, useEffect } from "react";
import { sbGetProfile, supabase, sbSignIn, sbSignOut, sbBenutzernameLoginEmails, SUPABASE_URL, sbClientMitToken } from "../lib/supabase.js";

// Konto aus einer SAML-Anmeldung (Supabase setzt provider "sso:<id>")
export const istSsoKonto = user => String(user?.app_metadata?.provider || "").startsWith("sso:")
  || (user?.app_metadata?.providers || []).some(p => String(p).startsWith("sso:"));
import { ROLLEN } from "../config/konstanten.js";
import { App as NativeApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { nativPushAbmelden } from "../lib/nativPush.js";
import { istNativ } from "../lib/plattform.js";
import { offline, offlineAktiv } from "../lib/offline.js";
import { planDateienLeeren } from "../lib/baustellePlaene.js";

// Rücksprung vom Firmen-Login in die installierte App (URL-Schema in
// Info.plist und AndroidManifest; in Supabase unter Auth › URL Configuration
// als Redirect URL eintragen)
export const SSO_APP_RUECKSPRUNG = "de.koeven.polaris://login";

const PROFIL_KEY = "polaris-profil";
// Ablaufzeitpunkt (ms) aus dem Zugangs-Token; 0, wenn nicht lesbar
export function tokenAblauf(token) {
  try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000; } catch { return 0; }
}
function gemerktesProfil(uid) {
  if (!uid) return null;
  try {
    const g = JSON.parse(localStorage.getItem(PROFIL_KEY) || "null");
    return g?.uid === uid && g.profil ? g.profil : null;
  } catch { return null; }
}

export function useAuth() {
  const [session, setSession]   = useState(() => {
    try { return JSON.parse(localStorage.getItem("polaris-session") || "null"); } catch { return null; }
  });
  // Zuletzt geladenes Profil dieses Kontos sofort benutzen, damit beim Start
  // mit gespeicherter Sitzung nicht erst der Anmeldebildschirm erscheint.
  // Der Server-Stand kommt im Hintergrund und ersetzt es (ladeProfil unten).
  const [profil,      setProfil]      = useState(() => gemerktesProfil(session?.user?.id));
  const [loading,     setLoading]     = useState(false);
  const [fehler,      setFehler]      = useState("");
  const [inviteToken,        setInviteToken]        = useState(null);
  const [inviteRefreshToken, setInviteRefreshToken] = useState(null);
  const [inviteType,         setInviteType]         = useState(null);

  useEffect(() => {
    try {
      if (profil && session?.user?.id) localStorage.setItem(PROFIL_KEY, JSON.stringify({ uid: session.user.id, profil }));
      else if (!session) localStorage.removeItem(PROFIL_KEY);
    } catch { /* privater Modus */ }
  }, [profil, session?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Supabase Invite/Recovery Token aus URL Hash lesen
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash) return;
    const params = new URLSearchParams(hash.replace("#", "?"));
    const token   = params.get("access_token");
    const refresh = params.get("refresh_token");
    const type    = params.get("type"); // invite | recovery | signup
    if (token && (type === "invite" || type === "recovery" || type === "signup")) {
      setInviteToken(token);
      setInviteRefreshToken(refresh || null);
      setInviteType(type);
      // Hash aus URL entfernen
      window.history.replaceState({}, "", window.location.pathname);
    } else if (token && !type && sessionStorage.getItem("polaris-sso")) {
      // Rückkehr vom Single Sign-On (SAML über Supabase): Token prüfen und als
      // Session übernehmen wie bei der Anmeldung mit Passwort.
      sessionStorage.removeItem("polaris-sso");
      window.history.replaceState({}, "", window.location.pathname);
      ssoSitzungUebernehmen(token, refresh, params.get("expires_in"));
    }
  }, []);

  // Token aus dem SSO-Rücksprung prüfen und als Session übernehmen wie bei der
  // Anmeldung mit Passwort (Browser: Adress-Hash, App: URL-Schema)
  function ssoSitzungUebernehmen(token, refresh, laufzeit) {
    supabase.auth.getUser(token).then(({ data, error }) => {
      if (error || !data?.user) { setFehler("Die Anmeldung über Single Sign-On ist fehlgeschlagen."); setLoading(false); return; }
      const neu = { access_token: token, refresh_token: refresh || "", expires_in: Number(laufzeit) || 3600, user: data.user };
      localStorage.setItem("polaris-session", JSON.stringify(neu));
      setSession(neu);
      setLoading(false);
    });
  }

  // Installierte App: Rücksprung vom Firmen-Login über das URL-Schema
  useEffect(() => {
    if (!istNativ()) return;
    const hoerer = NativeApp.addListener("appUrlOpen", ({ url }) => {
      if (!String(url).startsWith(SSO_APP_RUECKSPRUNG)) return;
      Browser.close().catch(() => {});
      const teil = String(url).split("#")[1] || String(url).split("?")[1] || "";
      const p = new URLSearchParams(teil);
      const token = p.get("access_token");
      if (!token) {
        setFehler(p.get("error_description") || "Die Anmeldung über Single Sign-On wurde abgebrochen.");
        setLoading(false);
        return;
      }
      ssoSitzungUebernehmen(token, p.get("refresh_token"), p.get("expires_in"));
    });
    // Schließt jemand den In-App-Browser ohne Anmeldung, nicht ewig „lädt“
    const zu = Browser.addListener("browserFinished", () => setLoading(false));
    return () => { hoerer.then(h => h.remove()); zu.then(h => h.remove()); };
  }, []);

  // Single Sign-On über den Identity Provider der Firma (Azure AD/Entra ID,
  // Okta, Google Workspace …), in Supabase als SAML-Anbieter je Domain eingerichtet.
  async function ssoAnmelden(domain) {
    const d = String(domain || "").trim().toLowerCase().replace(/^.*@/, "");
    if (!d.includes(".")) { setFehler("Bitte die Firmen-Domain angeben, z. B. musterbau.de."); return; }
    setLoading(true); setFehler("");
    try {
      const nativ = istNativ();
      const { data, error } = await supabase.auth.signInWithSSO({ domain: d,
        options: { redirectTo: nativ ? SSO_APP_RUECKSPRUNG : window.location.origin + window.location.pathname } });
      if (error || !data?.url) throw error || new Error("keine Adresse");
      if (nativ) {
        // In-App-Browser; die Sitzung kommt über appUrlOpen zurück
        await Browser.open({ url: data.url, presentationStyle: "popover" });
        return;
      }
      sessionStorage.setItem("polaris-sso", "1");
      window.location.href = data.url;
    } catch {
      setFehler(`Für ${d} ist kein Single Sign-On eingerichtet. Bitte mit Passwort anmelden oder den Administrator fragen.`);
      setLoading(false);
    }
  }

  // Versucht, eine per bestätigtem 401 als ungültig erkannte Session über den
  // (separaten) Refresh-Token zu retten, BEVOR abgemeldet wird. Der
  // Access-Token kann bereits abgelaufen sein, während der länger gültige
  // Refresh-Token noch funktioniert — etwa wenn eine im Hintergrund/gesperrt
  // liegende PWA von iOS so lange pausiert wurde, dass der separate
  // Vorab-Refresh-Timer unten keine Chance hatte zu feuern, bevor der
  // Access-Token schon abgelaufen war. Rückgabe: "ok" (Session gerettet,
  // bereits gesetzt), "ungueltig" (Refresh-Token vom Server wirklich
  // abgelehnt — abmelden gerechtfertigt) oder "fehler" (der Rettungsversuch
  // selbst scheiterte nur an Netzwerk/Timeout — NICHT abmelden, bestehende
  // Session behalten).
  async function versucheTokenErneuern(aktuelleSession) {
    if (!aktuelleSession?.refresh_token) return "ungueltig";
    try {
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: aktuelleSession.refresh_token,
      });
      if (!error && data.session?.access_token) {
        const neueSession = {
          access_token:  data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_in:    data.session.expires_in,
          user:          data.user,
        };
        localStorage.setItem("polaris-session", JSON.stringify(neueSession));
        setSession(neueSession);
        return "ok";
      }
      if (error?.status === 400 || error?.status === 401) return "ungueltig";
      return "fehler";
    } catch {
      return "fehler";
    }
  }

  // Lädt das Profil zur aktuellen Session. Schlägt der Check nur wegen eines
  // Netzwerkfehlers/Timeouts fehl (sessionUngueltig:false), wird die Session
  // NICHT beendet — stattdessen in Kürze erneut versucht. Ein vom Server
  // bestätigtes 401 (Access-Token wirklich abgelehnt) führt erst zum Abmelden,
  // NACHDEM auch ein Rettungsversuch über den Refresh-Token fehlgeschlagen ist.
  useEffect(() => {
    if (!session?.access_token) return;
    let abgebrochen = false;
    let retryTimer;
    let ssoVersucht = false;

    async function ladeProfil() {
      const { profil: p, sessionUngueltig } = await sbGetProfile(session.access_token, session.user?.id);
      if (abgebrochen) return;
      if (p) { setProfil(p); return; }
      // Erste Anmeldung per Single Sign-On: Konto in der Firma der Domain anlegen (firmen_sso)
      if (!sessionUngueltig && !ssoVersucht && istSsoKonto(session.user)) {
        ssoVersucht = true;
        const { error } = await sbClientMitToken(session).rpc("polaris_sso_beitreten");
        if (abgebrochen) return;
        if (error) {
          setFehler(/keine Firma hinterlegt/i.test(error.message || "")
            ? `${error.message}. Bitte den Administrator bitten, die Domain unter Gesellschaften & Rechte → Single Sign-On einzutragen.`
            : "Das Konto konnte nicht angelegt werden. Bitte den Administrator fragen.");
          return;
        }
        ladeProfil();
        return;
      }
      if (sessionUngueltig) {
        const ergebnis = await versucheTokenErneuern(session);
        if (abgebrochen) return;
        if (ergebnis === "ungueltig") {
          localStorage.removeItem("polaris-session");
          setSession(null);
        } else if (ergebnis === "fehler") {
          retryTimer = setTimeout(ladeProfil, 5000);
        }
        // "ok": neue Session gesetzt — dieser Effect läuft mit dem neuen Token erneut.
        return;
      }
      retryTimer = setTimeout(ladeProfil, 5000);
    }
    ladeProfil();

    return () => { abgebrochen = true; clearTimeout(retryTimer); };
  }, [session?.access_token]);

  // Automatischer Token-Refresh vor Ablauf (Supabase Tokens laufen nach 1h ab)
  useEffect(() => {
    if (!session?.refresh_token) return;
    let abgebrochen = false;
    let timer;

    async function refreshSession() {
      const ergebnis = await versucheTokenErneuern(session);
      if (abgebrochen) return;
      if (ergebnis === "ok") return;
      if (ergebnis === "ungueltig") {
        localStorage.removeItem("polaris-session");
        setSession(null);
        setProfil(null);
        return;
      }
      // "fehler" (Netzwerk, 5xx) — Session behalten, in Kürze erneut
      // versuchen statt den Nutzer bei einer vorübergehenden Störung auszuloggen.
      timer = setTimeout(refreshSession, 30 * 1000);
    }

    // Erneuern 5 Minuten vor dem echten Ablauf laut Token. Beim Start mit einer
    // gespeicherten, schon abgelaufenen Sitzung also sofort, damit Firma und
    // Baustellen nicht erst mit dem alten Token scheitern (kurze Fehlermeldung).
    const ablauf = tokenAblauf(session.access_token) || (Date.now() + (session.expires_in || 3600) * 1000);
    const refreshInMs = Math.max(ablauf - Date.now() - 5 * 60 * 1000, 0);
    timer = setTimeout(refreshSession, refreshInMs);
    return () => { abgebrochen = true; clearTimeout(timer); };
  }, [session?.access_token, session?.refresh_token]);

  // Bei Wiederherstellung des Tabs (App aus Hintergrund geholt): Session prüfen —
  // ein bestätigtes 401 löst erst einen Rettungsversuch über den Refresh-Token
  // aus, bevor abgemeldet wird (genau der Fall einer lange gesperrten/im
  // Hintergrund pausierten PWA, deren Access-Token in der Zwischenzeit
  // abgelaufen ist). Ein bloßer Netzwerkfehler beim Check selbst (z.B. WLAN
  // noch nicht reconnected) führt zu keiner Aktion.
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible" && session?.access_token) {
        sbGetProfile(session.access_token, session.user?.id).then(async ({ sessionUngueltig }) => {
          if (!sessionUngueltig) return;
          const ergebnis = await versucheTokenErneuern(session);
          if (ergebnis === "ungueltig") {
            localStorage.removeItem("polaris-session");
            setSession(null);
            setProfil(null);
          }
        });
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [session?.access_token]);

  // 401-Handler: bei ungültigem Token zunächst über den Refresh-Token retten,
  // bevor abgemeldet wird. Ein einzelner fehlgeschlagener Request (z.B. eine
  // RLS-Policy verweigert Zugriff auf eine bestimmte Tabelle) ist kein Beweis,
  // dass die gesamte Session ungültig ist — nur ein vom Server bestätigtes
  // 401 beim Profil-Check UND ein anschließend gescheiterter Refresh-Versuch
  // rechtfertigen den Logout; ein Netzwerkfehler bei einem der beiden Checks
  // führt zu keiner Aktion.
  useEffect(() => {
    async function handleAuthInvalid() {
      if (!session?.access_token) return;
      const { sessionUngueltig } = await sbGetProfile(session.access_token, session.user?.id);
      if (!sessionUngueltig) return;
      const ergebnis = await versucheTokenErneuern(session);
      if (ergebnis === "ungueltig") {
        localStorage.removeItem("polaris-session");
        setSession(null);
        setProfil(null);
        setFehler("Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.");
      }
    }
    window.addEventListener("polaris-auth-invalid", handleAuthInvalid);
    return () => window.removeEventListener("polaris-auth-invalid", handleAuthInvalid);
  }, [session?.access_token]);

  async function anmelden(emailOderBenutzername, password) {
    setLoading(true); setFehler("");
    // Administratoren & Co. melden sich weiterhin mit einer echten E-Mail
    // an — die geht hier unverändert direkt durch, ohne jede Zusatzprüfung
    // oder einen weiteren Request ("das System darf nicht zusätzlich
    // auflösen"). Nur eine Eingabe OHNE "@" ist ein Benutzername (siehe
    // EinladungGenerieren.jsx für zugangsart="benutzername") — die
    // synthetische Adresse dafür ist seit "pro Firma unterschiedliche
    // Mail-Endung" NICHT mehr deterministisch aus dem Benutzernamen allein
    // ableitbar (der Domain-Teil hängt von firma_id ab, die der Client an
    // dieser Stelle nicht kennt), deshalb hier ein Lookup über
    // benutzername_login_emails(). Da zwei Firmen denselben Benutzernamen
    // vergeben dürfen, kann das mehrere Kandidaten liefern (in der Praxis
    // fast immer genau einen) — diese werden mit dem eingegebenen Passwort
    // nacheinander durchprobiert, bis einer passt.
    const wert = (emailOderBenutzername || "").trim();
    let data;
    if (wert.includes("@")) {
      data = await sbSignIn(wert, password);
    } else {
      const kandidaten = await sbBenutzernameLoginEmails(wert);
      data = { error: "invalid_grant", error_description: "Invalid login credentials" };
      for (const kandidat of kandidaten) {
        const versuch = await sbSignIn(kandidat, password);
        if (versuch.access_token) { data = versuch; break; }
      }
    }
    if (data.access_token) {
      localStorage.setItem("polaris-session", JSON.stringify(data));
      setSession(data);
    } else {
      setFehler(data.error_description || data.msg || "Anmeldung fehlgeschlagen");
    }
    setLoading(false);
  }

  async function passwortVergessen(email) {
    setLoading(true); setFehler("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      setLoading(false);
      return !error;
    } catch {
      setFehler("Passwort-Reset konnte nicht angefordert werden.");
      setLoading(false);
      return false;
    }
  }

  async function passwortSetzen(password) {
    if (!inviteToken) return;
    setLoading(true); setFehler("");
    // auth.updateUser() braucht eine echte GoTrue-Session, nicht nur einen
    // REST-Authorization-Header wie ihn sbClientMitToken setzt — ohne
    // vorheriges setSession() kennt der Auth-Client keine Session und wirft
    // AuthSessionMissingError, das Passwort wird nie gesetzt.
    const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
      access_token: inviteToken,
      refresh_token: inviteRefreshToken || "",
    });
    if (sessionError || !sessionData.session) {
      setFehler("Der Link ist abgelaufen oder ungültig. Bitte fordere einen neuen an.");
      setLoading(false);
      return;
    }
    const { data, error } = await supabase.auth.updateUser({ password });
    if (!error && data.user?.id) {
      const session = {
        access_token:  sessionData.session.access_token,
        refresh_token: sessionData.session.refresh_token,
        expires_in:    sessionData.session.expires_in,
        user:          data.user,
      };
      localStorage.setItem("polaris-session", JSON.stringify(session));
      setSession(session);
      setInviteToken(null);
      setInviteRefreshToken(null);
    } else {
      setFehler("Passwort konnte nicht gesetzt werden.");
    }
    setLoading(false);
  }

  async function abmelden() {
    if (session?.access_token) await nativPushAbmelden(session);
    if (session?.access_token) await sbSignOut(session.access_token);
    // Gespeicherten Lesestand dieses Nutzers vom Gerät löschen. Noch nicht
    // übertragene Einträge bleiben und gehen bei der nächsten Anmeldung raus.
    if (offlineAktiv() && session?.user?.id) {
      await offline().cacheLeeren(session.user.id).catch(() => {});
      await planDateienLeeren(session.user.id).catch(() => {});
    }
    // Startspeicher (Profil, Firma, Baustellen) dieses Kontos vom Gerät löschen
    try { if (session?.user?.id) localStorage.removeItem(`polaris-start-${session.user.id}`); localStorage.removeItem(PROFIL_KEY); } catch { /* privat */ }
    localStorage.removeItem("polaris-session");
    setSession(null); setProfil(null);
  }

  // Merged Felder direkt in den lokalen Profil-State, z.B. nachdem die PIN
  // oder pin_abgefragt serverseitig gespeichert wurde — ohne das würden
  // Änderungen aus MeinProfilView/ErstePinAbfrageScreen erst nach einem
  // Seiten-Reload sichtbar (App.jsx prüft z.B. profil.pin für die Sperre).
  function profilAktualisieren(felder) {
    setProfil(p => p ? { ...p, ...felder } : p);
  }

  const rolle = profil?.rolle || null;
  const rolleConfig = rolle ? ROLLEN[rolle] : null;

  // Fallback: wenn Supabase nicht konfiguriert → Demo-Modus
  const supabaseKonfiguriert = !SUPABASE_URL.includes("DEIN");

  // Sitzung vorhanden, Profil noch unterwegs (erster Start auf diesem Gerät)
  const profilLaedt = !!session?.access_token && !profil && !fehler;

  // Token noch mindestens 10 s gültig: erst dann laden Firma, Baustellen usw.
  const tokenGueltig = !!session?.access_token && tokenAblauf(session.access_token) > Date.now() + 10000;

  return { session, profil, profilLaedt, tokenGueltig, rolle, rolleConfig, loading, fehler,
    anmelden, abmelden, profilAktualisieren, supabaseKonfiguriert,
    inviteToken, inviteType, passwortSetzen, passwortVergessen, ssoAnmelden };
}
