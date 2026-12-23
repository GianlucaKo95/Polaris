// ═══════════════════════════════════════════════════════════════════════
// Supabase Edge Function: Mitteilungen für den Baustellen-Chat
// ═══════════════════════════════════════════════════════════════════════
//
// Die App ruft diese Function nach dem Senden einer Nachricht und nach jedem
// Abgleich offline geschriebener Nachrichten auf (src/lib/chat.js,
// pushAnstossen). Sie sucht selbst alle eigenen Nachrichten der letzten 24
// Stunden, die noch nicht gemeldet sind (gepusht_am leer), und schickt je
// Baustelle eine Mitteilung an alle anderen, die die Baustelle sehen und den
// Chat nicht stummgeschaltet haben. Mehrfaches Aufrufen schadet nicht.
//
// Empfänger: Zugriff über projekt_zugriff, dazu Geschäftsführung und
// Bauleitung der Firma (sehen alle Baustellen).
//
// ─── Deployment (einmalig) ──────────────────────────────────────────────
//   supabase functions deploy baustellen-chat-push
//   (nutzt die Secrets für native Mitteilungen und VAPID wie die anderen)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { nativKonfiguriert, nativSenden } from "../_shared/nativPush.ts";

const SUPABASE_URL      = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY          = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const VAPID_PUBLIC_KEY  = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT     = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Nachricht = { id: number; projekt_id: number; firma_id: number; autor_name: string; text: string; fotos: unknown[]; audio?: { dauer?: number } | null };

function vorschau(liste: Nachricht[]) {
  const n = liste[liste.length - 1];
  const t = (n.text || "").trim() || (n.audio ? "Sprachnachricht" : Array.isArray(n.fotos) && n.fotos.length ? "Foto" : "Neue Nachricht");
  const kurz = t.length > 140 ? `${t.slice(0, 137)}…` : t;
  return liste.length > 1 ? `${n.autor_name || "Jemand"}: ${kurz} (+${liste.length - 1} weitere)` : `${n.autor_name || "Jemand"}: ${kurz}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // Wer ruft? Nur die eigene Sitzung zählt, nichts aus dem Body
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const nutzerClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u } = await nutzerClient.auth.getUser(token);
  const ich = u?.user?.id;
  if (!ich) return json({ error: "Nicht angemeldet" }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const seit = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: offen, error } = await admin.from("baustellen_nachrichten")
    .select("id, projekt_id, firma_id, autor_name, text, fotos, audio")
    .eq("autor_id", ich).is("gepusht_am", null).is("geloescht_am", null).gte("created_at", seit)
    .order("created_at", { ascending: true }).limit(50);
  if (error) return json({ error: error.message }, 500);
  if (!offen?.length) return json({ ok: true, versendet: 0 });

  // Erst als gemeldet markieren, damit parallele Aufrufe nichts doppelt senden
  const ids = offen.map(n => n.id);
  const { data: markiert } = await admin.from("baustellen_nachrichten").update({ gepusht_am: new Date().toISOString() })
    .in("id", ids).is("gepusht_am", null).select("id");
  const meine = new Set((markiert || []).map(m => m.id));
  const jeBaustelle = new Map<number, Nachricht[]>();
  for (const n of offen as Nachricht[]) if (meine.has(n.id)) jeBaustelle.set(n.projekt_id, [...(jeBaustelle.get(n.projekt_id) || []), n]);

  const webpushAktiv = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
  if (!webpushAktiv && !nativKonfiguriert()) return json({ ok: true, versendet: 0 });
  if (webpushAktiv) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  let versendet = 0;
  for (const [projektId, liste] of jeBaustelle) {
    const firmaId = liste[0].firma_id;
    const [{ data: projekt }, { data: zugriff }, { data: leitung }, { data: stumm }] = await Promise.all([
      admin.from("projekte").select("name").eq("id", projektId).maybeSingle(),
      admin.from("projekt_zugriff").select("profil_id").eq("projekt_id", projektId),
      admin.from("profile").select("id").eq("firma_id", firmaId).in("rolle", ["geschaeftsfuehrer", "bauleiter"]),
      admin.from("baustellen_chat_stumm").select("profil_id").eq("projekt_id", projektId),
    ]);
    const aus = new Set([ich, ...(stumm || []).map(s => s.profil_id)]);
    const empfaenger = [...new Set([...(zugriff || []).map(z => z.profil_id), ...(leitung || []).map(l => l.id)])].filter(id => id && !aus.has(id));
    if (!empfaenger.length) continue;

    const titel = projekt?.name ? `Chat · ${projekt.name}` : "Baustellen-Chat";
    const text = vorschau(liste);
    versendet += await nativSenden(admin, empfaenger, { titel, text, tag: `chat-${projektId}`, ziel: `chat:${projektId}` });

    if (!webpushAktiv) continue;
    const { data: subs } = await admin.from("push_subscriptions").select("*").in("profil_id", empfaenger);
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
          JSON.stringify({ title: titel, body: text, tag: `chat-${projektId}`, url: "/" }));
        versendet++;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
      }
    }
  }
  return json({ ok: true, versendet });
});
