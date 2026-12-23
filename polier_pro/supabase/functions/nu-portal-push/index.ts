// ═══════════════════════════════════════════════════════════════════════
// Supabase Edge Function: Mitteilung, wenn ein Nachunternehmer meldet
// ═══════════════════════════════════════════════════════════════════════
//
// Aufruf aus dem Nachunternehmer-Portal (src/lib/nachunternehmer.js, src/lib/chat.js)
// direkt nach nu_portal_melden oder einer Nachricht (art "chat"), ohne Konto (Anon-Key). Berechtigt ist, wer einen
// gültigen Link kennt; die Mitteilung geht nur an Polier mit Zugriff auf die
// Baustelle, Bauleitung und Geschäftsführung derselben Firma.
//
//   supabase functions deploy nu-portal-push

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { nativKonfiguriert, nativSenden } from "../_shared/nativPush.ts";

const SUPABASE_URL      = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY  = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT     = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let token = "", aufgabeId = 0, art = "erledigt";
  try {
    const b = await req.json();
    token = typeof b.token === "string" ? b.token : "";
    aufgabeId = Number(b.aufgabe_id) || 0;
    art = b.art === "frage" ? "frage" : b.art === "chat" ? "chat" : "erledigt";
  } catch { return json({ error: "Ungültiger Body" }, 400); }
  if (token.length < 32 || (!aufgabeId && art !== "chat")) return json({ error: "Ungültig" }, 400);

  const webpushAktiv = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
  if (!webpushAktiv && !nativKonfiguriert()) return json({ ok: true, versendet: 0 });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: z } = await admin.from("nu_zugaenge").select("id, firma_id, projekt_id, name").eq("token", token).eq("aktiv", true).maybeSingle();
  if (!z) return json({ error: "Link ungültig" }, 404);
  const frisch = new Date(Date.now() - 2 * 60000).toISOString();
  let a: { id: number; titel: string } | null = null;
  let vorschau = "";
  if (art === "chat") {
    // Nur eine frische Nachricht über den Link löst eine Mitteilung aus
    const { data: n } = await admin.from("baustellen_nachrichten").select("id, text, fotos, autor_name").eq("nu_zugang_id", z.id).eq("von_nu", true)
      .gte("created_at", frisch).order("created_at", { ascending: false }).limit(1);
    if (!n?.length) return json({ ok: true, versendet: 0 });
    const t = (n[0].text || "").trim() || "Foto";
    vorschau = `${n[0].autor_name}: ${t.length > 140 ? `${t.slice(0, 137)}…` : t}`;
  } else {
    const { data } = await admin.from("aufgaben").select("id, titel").eq("id", aufgabeId).eq("nu_zugang_id", z.id).maybeSingle();
    a = data;
    if (!a) return json({ error: "Eintrag nicht gefunden" }, 404);
    // Nur eine frische Meldung löst eine Mitteilung aus (kein Dauerfeuer über den Link)
    const { data: m } = await admin.from("nu_meldungen").select("id").eq("aufgabe_id", a.id).eq("zugang_id", z.id).gte("created_at", frisch).limit(1);
    if (!m?.length) return json({ ok: true, versendet: 0 });
  }

  const [{ data: projekt }, { data: zugriff }, { data: leitung }] = await Promise.all([
    admin.from("projekte").select("name").eq("id", z.projekt_id).maybeSingle(),
    admin.from("projekt_zugriff").select("profil_id, profile!inner(rolle)").eq("projekt_id", z.projekt_id).eq("profile.rolle", "polier"),
    admin.from("profile").select("id").eq("firma_id", z.firma_id).in("rolle", ["geschaeftsfuehrer", "bauleiter"]),
  ]);
  let empfaenger = [...new Set([...(zugriff || []).map((x: { profil_id: string }) => x.profil_id), ...(leitung || []).map(l => l.id)])];
  if (art === "chat") {
    const { data: stumm } = await admin.from("baustellen_chat_stumm").select("profil_id").eq("projekt_id", z.projekt_id);
    const aus = new Set((stumm || []).map(s => s.profil_id));
    empfaenger = empfaenger.filter(id => !aus.has(id));
  }
  if (!empfaenger.length) return json({ ok: true, versendet: 0 });

  const titel = art === "chat" ? `Nachricht von ${z.name}` : art === "erledigt" ? `${z.name} meldet erledigt` : `Rückfrage von ${z.name}`;
  const text = art === "chat" ? `${projekt?.name || "Baustelle"} · ${vorschau}` : `${projekt?.name || "Baustelle"}: ${a?.titel || "Mangel"}`;
  const tag = art === "chat" ? `chat-nu-${z.id}` : `nu-${a?.id}`;
  let versendet = await nativSenden(admin, empfaenger, { titel, text, tag, ziel: art === "chat" ? `chat:${z.projekt_id}` : art === "erledigt" ? "freigaben" : "aufgaben" });
  if (webpushAktiv) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const { data: subs } = await admin.from("push_subscriptions").select("*").in("profil_id", empfaenger);
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } }, JSON.stringify({ title: titel, body: text, tag, url: "/" }));
        versendet++;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
      }
    }
  }
  return json({ ok: true, versendet });
});
