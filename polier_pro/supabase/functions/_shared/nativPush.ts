// Native Mitteilungen an die Polaris-App: iOS über APNs, Android über FCM.
// Geräte stehen in push_geraete (supabase-push-geraete.sql). Ohne Secrets
// (APNS_* bzw. FCM_SERVICE_ACCOUNT) wird die jeweilige Plattform übersprungen.
//   APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY (Inhalt der .p8), optional APNS_BUNDLE_ID
//   FCM_SERVICE_ACCOUNT (JSON des Firebase-Dienstkontos)
// Werte wie bei Meeterz: Ein APNs-Schlüssel gilt für alle Apps des Teams, das
// Dienstkonto für alle Android-Apps im selben Firebase-Projekt.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { apnsBundleId, apnsConfigured, apnsTokenGone, sendApns } from "./apns.ts";
import { fcmConfigured, sendFcm } from "./fcm.ts";

type Geraet = { token: string; plattform: "ios" | "android"; umgebung: string | null };
export type Mitteilung = { titel: string; text: string; tag?: string; ziel?: string };

export const nativKonfiguriert = () => apnsConfigured() || fcmConfigured();

/** Sendet an alle Geräte der genannten Profile (ohne profilIds: an alle Geräte). Liefert die Anzahl. */
export async function nativSenden(admin: SupabaseClient, profilIds: string[] | null, m: Mitteilung): Promise<number> {
  if (!nativKonfiguriert()) return 0;
  if (profilIds && !profilIds.length) return 0;
  let abfrage = admin.from("push_geraete").select("token, plattform, umgebung");
  if (profilIds) abfrage = abfrage.in("profil_id", profilIds);
  const { data, error } = await abfrage;
  if (error || !data?.length) return 0;

  let gesendet = 0;
  for (const g of data as Geraet[]) {
    if (g.plattform === "android") {
      if (!fcmConfigured()) continue;
      const r = await sendFcm(g.token, { ziel: m.ziel ?? "", tag: m.tag ?? "" }, { title: m.titel, body: m.text });
      if (r === "ok") gesendet++;
      if (r === "gone") await admin.from("push_geraete").delete().eq("token", g.token);
    } else {
      if (!apnsConfigured()) continue;
      const r = await sendApns(g.token, g.umgebung ?? "production", {
        "apns-topic": apnsBundleId(),
        "apns-push-type": "alert",
        "apns-priority": "10",
        ...(m.tag ? { "apns-collapse-id": m.tag.slice(0, 64) } : {}),
      }, { aps: { alert: { title: m.titel, body: m.text }, sound: "default" }, ziel: m.ziel ?? "" });
      if (r.status === 200) gesendet++;
      else console.log(`APNs ${r.host} → ${r.status} ${r.reason}`);
      if (apnsTokenGone(r)) await admin.from("push_geraete").delete().eq("token", g.token);
    }
  }
  return gesendet;
}
