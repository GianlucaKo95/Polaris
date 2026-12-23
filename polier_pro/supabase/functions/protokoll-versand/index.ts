// Polaris – protokoll-versand
//
// Schickt ein abgeschlossenes Besprechungsprotokoll als PDF an alle
// Teilnehmer mit E-Mail-Adresse (Resend, wie fristen-erinnerung).
// Die App erzeugt die PDF und schickt sie mit; berechtigt ist, wer das
// Protokoll sehen darf und Geschäftsführung, Bauleitung oder Polier ist.
//
//   supabase functions deploy protokoll-versand
//   Secrets: RESEND_API_KEY, ERINNERUNG_ABSENDER (wie fristen-erinnerung)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const ABSENDER = Deno.env.get("ERINNERUNG_ABSENDER") ?? "";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ fehler: "Method not allowed" }, 405);
  if (!RESEND_API_KEY || !ABSENDER) return json({ fehler: "E-Mail-Versand ist nicht eingerichtet (RESEND_API_KEY, ERINNERUNG_ABSENDER)." }, 500);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const nutzer = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u } = await nutzer.auth.getUser(token);
  if (!u?.user) return json({ fehler: "Nicht angemeldet" }, 401);

  let body: { besprechung_id?: number; pdf?: string; dateiname?: string };
  try { body = await req.json(); } catch { return json({ fehler: "Ungültige Anfrage" }, 400); }
  if (!body.besprechung_id || !body.pdf) return json({ fehler: "Protokoll oder PDF fehlt" }, 400);
  if (body.pdf.length > 14_000_000) return json({ fehler: "Die PDF ist zu groß für den Versand." }, 413);

  // Mit den Rechten der Person lesen: was sie nicht sehen darf, kann sie nicht versenden
  const { data: b } = await nutzer.from("besprechungen").select("id, projekt_id, firma_id, nummer, titel, datum, teilnehmer, status").eq("id", body.besprechung_id).maybeSingle();
  if (!b) return json({ fehler: "Protokoll nicht gefunden" }, 404);
  if (b.status !== "abgeschlossen") return json({ fehler: "Nur abgeschlossene Protokolle lassen sich versenden." }, 400);
  const { data: p } = await nutzer.from("profile").select("rolle, zusatzrolle, vorname, nachname").eq("id", u.user.id).maybeSingle();
  const rolle = p?.rolle === "administrator" ? p?.zusatzrolle : p?.rolle;
  if (!["geschaeftsfuehrer", "bauleiter", "polier"].includes(rolle)) return json({ fehler: "Protokolle versenden Geschäftsführung, Bauleitung und Polier." }, 403);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const [{ data: projekt }, { data: firma }] = await Promise.all([
    admin.from("projekte").select("name").eq("id", b.projekt_id).maybeSingle(),
    admin.from("firmen").select("name").eq("id", b.firma_id).maybeSingle(),
  ]);
  const an = [...new Set((b.teilnehmer || []).map((t: { email?: string }) => String(t.email || "").trim()).filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].slice(0, 40);
  if (!an.length) return json({ fehler: "Bei keinem Teilnehmer ist eine E-Mail-Adresse eingetragen." }, 400);

  const absenderName = [p?.vorname, p?.nachname].filter(Boolean).join(" ");
  const datum = new Date(`${b.datum}T12:00:00Z`).toLocaleDateString("de-DE");
  const dateiname = String(body.dateiname || `Protokoll ${b.nummer}.pdf`).replace(/[^\wäöüÄÖÜß .,()-]/g, "-").slice(0, 120);
  let gesendet = 0;
  const fehler: string[] = [];
  for (const email of an) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: ABSENDER, to: [email], ...(u.user.email && !/\.polaris\.local$/i.test(u.user.email) ? { reply_to: u.user.email } : {}),
        subject: `${b.titel} Nr. ${b.nummer} vom ${datum}: ${projekt?.name || ""}`,
        html: `<p>Guten Tag,</p><p>anbei das Protokoll der ${esc(b.titel)} Nr. ${esc(b.nummer)} vom ${esc(datum)} zur Baustelle ${esc(projekt?.name || "")}.</p><p>Viele Grüße<br/>${esc(absenderName)}<br/>${esc(firma?.name || "")}</p>`,
        attachments: [{ filename: dateiname.endsWith(".pdf") ? dateiname : `${dateiname}.pdf`, content: body.pdf }],
      }),
    });
    if (r.ok) gesendet++; else fehler.push(`${email}: ${r.status}`);
  }
  if (gesendet) await admin.from("besprechungen").update({ versendet_am: new Date().toISOString() }).eq("id", b.id);
  return json({ ok: gesendet > 0, gesendet, fehler }, gesendet ? 200 : 502);
});
