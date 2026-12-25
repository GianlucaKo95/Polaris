// Stempeln ohne Oberfläche: von „Heute“ genutzt. Die Stempeluhr
// (views/StempeluhrView.jsx) hat dieselben Schritte noch eigenständig.
import { sbFetch, sbClientMitToken } from "./supabase.js";
import { getGPSPosition, reverseGeocode } from "./geo.js";

const kopf = token => ({ "Authorization": `Bearer ${token}` });

export async function heutigeBuchungenLaden(profilId, token) {
  if (!token || !profilId) return [];
  // Tagesbeginn nach Ortszeit (nicht UTC), dazu eine noch offene Buchung von
  // gestern. sbFetch kennt kein or=, daher direkt über den Client.
  const mitternacht = new Date(); mitternacht.setHours(0, 0, 0, 0);
  const { data, error, status } = await sbClientMitToken({ access_token: token }).from("zeitbuchungen").select("*")
    .eq("profil_id", profilId)
    .or(`eingestempelt_at.gte.${mitternacht.toISOString()},status.neq.abgeschlossen`)
    .order("eingestempelt_at", { ascending: true });
  // Abgelaufener Token (Start nach langer Pause): kein Fehler zeigen, nach der
  // Erneuerung lädt die Karte mit dem neuen Token erneut
  if (status === 401) return null;
  if (error) throw error;
  return data || [];
}

export async function standortHolen() {
  try {
    const pos = await getGPSPosition();
    return { ...pos, adresse: await reverseGeocode(pos.lat, pos.lng) };
  } catch {
    return null;
  }
}

async function aendern(id, update, token) {
  const data = await sbFetch(`zeitbuchungen?id=eq.${id}`, {
    method: "PATCH", headers: kopf(token), body: JSON.stringify(update),
  });
  if (!data?.length) throw new Error("Keine Verbindung zum Server");
  return data[0];
}

export const pauseStarten = (b, token) =>
  aendern(b.id, { pause_start_at: new Date().toISOString(), status: "pause" }, token);

export const pauseBeenden = (b, token) =>
  aendern(b.id, { pause_ende_at: new Date().toISOString(), status: "aktiv" }, token);

export function pausenMinuten(b) {
  if (!b.pause_start_at) return 0;
  const ende = b.pause_ende_at ? new Date(b.pause_ende_at) : new Date();
  return Math.max(0, Math.round((ende - new Date(b.pause_start_at)) / 60000));
}

export function nettoMinuten(b, jetzt = new Date()) {
  if (b.status === "abgeschlossen" && b.netto_minuten != null) return b.netto_minuten;
  const ende = b.ausgestempelt_at ? new Date(b.ausgestempelt_at) : jetzt;
  return Math.max(0, Math.round((ende - new Date(b.eingestempelt_at)) / 60000) - pausenMinuten(b));
}

export async function ausstempeln(b, token) {
  const pos = await standortHolen();
  const aus = new Date();
  const update = {
    ausgestempelt_at: aus.toISOString(),
    aus_lat: pos?.lat, aus_lng: pos?.lng, aus_adresse: pos?.adresse || null,
    netto_minuten: nettoMinuten({ ...b, ausgestempelt_at: aus.toISOString(), status: "aktiv" }, aus),
    status: "abgeschlossen",
  };
  return aendern(b.id, update, token);
}

// Stunden und Minuten als „7:42“
export const dauerText = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
export const uhrzeit = iso => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
