// Native Mitteilungen der installierten App: iOS über Apple (APNs), Android
// über Firebase (FCM). Das Gerät meldet ein Token, das in der Tabelle
// push_geraete landet; die Edge Functions (send-push-reminders,
// kundenportal-mangel-push) schicken darüber dieselben Erinnerungen wie per
// Web-Push. Vorbereitung siehe supabase-push-geraete.sql und README
// „Native Mitteilungen“.
//
// Android braucht eine Firebase-Konfiguration (google-services.json). Fehlt
// sie im Build, würde register() die App abstürzen lassen – deshalb nur mit
// VITE_FCM_AKTIV=1 (setzt der APK-Workflow, sobald das Secret da ist).
import { PushNotifications } from "@capacitor/push-notifications";
import { sbClientMitToken } from "./supabase.js";
import { istNativ, plattform } from "./plattform.js";

const FCM_AKTIV = import.meta.env?.VITE_FCM_AKTIV === "1";
// TestFlight und App Store nutzen die Produktionsumgebung von APNs; nur ein
// Debug-Build direkt aus Xcode bräuchte „sandbox“
const APNS_UMGEBUNG = import.meta.env?.VITE_APNS_UMGEBUNG || "production";

export const nativPushMoeglich = () => istNativ() && (plattform() === "ios" || (plattform() === "android" && FCM_AKTIV));

let eingerichtet = false;

async function tokenSpeichern(session, token) {
  if (!session?.access_token || !session.user?.id || !token) return;
  try {
    try { localStorage.setItem("polaris-push-token", token); } catch { /* privat */ }
    // Über die Funktion, damit ein Gerät nach Nutzerwechsel dem neuen gehört
    await sbClientMitToken(session).rpc("push_geraet_melden", {
      p_token: token,
      p_plattform: plattform(),
      p_umgebung: plattform() === "ios" ? APNS_UMGEBUNG : null,
    });
  } catch {
    // Tabelle fehlt noch (supabase-push-geraete.sql nicht ausgeführt): leise
  }
}

// Zustand der Erlaubnis: "granted" | "denied" | "prompt" | "nicht-verfuegbar"
export async function nativPushStatus() {
  if (!nativPushMoeglich()) return "nicht-verfuegbar";
  try { return (await PushNotifications.checkPermissions()).receive; }
  catch { return "nicht-verfuegbar"; }
}

// Fragt (falls nötig) nach der Erlaubnis und meldet das Gerät an. Liefert
// true, wenn Mitteilungen erlaubt sind.
export async function nativPushAktivieren(session, { fragen = true } = {}) {
  if (!nativPushMoeglich()) return false;
  try {
    let recht = (await PushNotifications.checkPermissions()).receive;
    if (recht !== "granted" && fragen) recht = (await PushNotifications.requestPermissions()).receive;
    if (recht !== "granted") return false;
    if (!eingerichtet) {
      eingerichtet = true;
      await PushNotifications.addListener("registration", t => tokenSpeichern(session, t.value));
      await PushNotifications.addListener("registrationError", e => console.warn("Push-Anmeldung fehlgeschlagen", e));
      // Tipp auf eine Mitteilung: Ziel wie bei Web-Push (data.ziel, z. B. "aufgaben")
      await PushNotifications.addListener("pushNotificationActionPerformed", a => {
        const ziel = a?.notification?.data?.ziel;
        if (ziel) window.dispatchEvent(new CustomEvent("polaris-ziel", { detail: ziel }));
      });
    }
    await PushNotifications.register();
    return true;
  } catch (e) {
    console.warn("Native Mitteilungen nicht verfügbar", e);
    return false;
  }
}

// Beim Abmelden: dieses Gerät soll dem bisherigen Nutzer keine Mitteilungen
// mehr zeigen
export async function nativPushAbmelden(session) {
  let token = null;
  try { token = localStorage.getItem("polaris-push-token"); } catch { /* privat */ }
  if (!token || !session?.access_token) return;
  try {
    await sbClientMitToken(session).from("push_geraete").delete().eq("token", token);
    localStorage.removeItem("polaris-push-token");
  } catch { /* offline: beim nächsten Anmelden übernimmt der neue Nutzer das Token */ }
}
