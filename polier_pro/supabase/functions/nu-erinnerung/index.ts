// Polaris – nu-erinnerung
//
// Werktäglicher Lauf (pg_cron, siehe supabase-nachunternehmer.sql):
//   • Nachunternehmer mit E-Mail bekommen eine Mail mit ihrem Link, wenn
//     Einträge morgen fällig oder überfällig sind.
//   • Ab 3 Tagen Verzug bekommt die Bauleitung der Firma eine Mail
//     (Eskalation), höchstens einmal am Tag je Nachunternehmer.
// nu_erinnerung_log verhindert doppelte Mails am selben Tag.
//
//   supabase functions deploy nu-erinnerung
//   Secrets wie fristen-erinnerung: RESEND_API_KEY, ERINNERUNG_ABSENDER, APP_URL

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const ABSENDER = Deno.env.get("ERINNERUNG_ABSENDER") || "";
const APP_URL = (Deno.env.get("APP_URL") || "").replace(/\/+$/, "");
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tagBerlin = (d = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);
const plusTage = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const datumDe = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("de-DE", { day: "numeric", month: "long" });

async function mail(an: string, betreff: string, html: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ABSENDER, to: [an], subject: betreff, html }),
  });
  if (!r.ok) throw new Error(`Versand an ${an}: ${r.status}`);
}

async function einmalHeute(zugangId: string, tag: string, art: string) {
  const { error } = await db.from("nu_erinnerung_log").insert({ zugang_id: zugangId, tag, art });
  return !error;   // Konflikt = heute schon gesendet
}

// Nur der Cron mit dem Service-Key darf auslösen. Die Signatur prüft Supabase
// vorab (verify_jwt an); hier zählt die Rolle im Token. Der reine Textvergleich
// mit SUPABASE_SERVICE_ROLE_KEY schlug fehl, weil die Funktion den Schlüssel
// in einem anderen Format bekommt als der im Vault.
function istServiceRolle(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (token && token === SERVICE_ROLE_KEY) return true;
  try {
    const teil = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(teil + "=".repeat((4 - teil.length % 4) % 4))).role === "service_role";
  } catch { return false; }
}

Deno.serve(async (req: Request) => {
  if (!istServiceRolle(req)) return new Response("Nicht erlaubt", { status: 401 });
  if (!RESEND_API_KEY || !ABSENDER) return new Response(JSON.stringify({ fehler: "RESEND_API_KEY oder ERINNERUNG_ABSENDER fehlt" }), { status: 500 });

  const heute = tagBerlin();
  const morgen = plusTage(heute, 1);
  const eskalation = plusTage(heute, -3);
  const { data: offen } = await db.from("aufgaben")
    .select("id, titel, faellig_am, nu_zugang_id, projekt_id, nu:nu_zugaenge!inner(id, name, kontakt, email, token, aktiv, firma_id)")
    .not("nu_zugang_id", "is", null).in("status", ["offen", "in_arbeit", "blockiert"])
    .not("faellig_am", "is", null).lte("faellig_am", morgen);

  const jeZugang = new Map<string, any[]>();
  for (const a of offen || []) if (a.nu?.aktiv) jeZugang.set(a.nu.id, [...(jeZugang.get(a.nu.id) || []), a]);

  let nu = 0, bl = 0;
  const fehler: string[] = [];
  for (const [zid, liste] of jeZugang) {
    const z = liste[0].nu;
    const { data: projekt } = await db.from("projekte").select("name").eq("id", liste[0].projekt_id).maybeSingle();
    const link = `${APP_URL}/?nu=${z.token}`;
    const zeilen = liste.map(a => `<li>${esc(a.titel)} – ${a.faellig_am < heute ? `<b>überfällig seit ${datumDe(a.faellig_am)}</b>` : `fällig ${datumDe(a.faellig_am)}`}</li>`).join("");

    if (z.email && await einmalHeute(zid, heute, "nu")) {
      try {
        await mail(z.email, `Baustelle ${projekt?.name || ""}: ${liste.length} ${liste.length === 1 ? "Punkt" : "Punkte"} fällig`,
          `<p>Hallo ${esc(z.kontakt || z.name)},</p><p>auf der Baustelle ${esc(projekt?.name || "")} sind folgende Punkte fällig:</p><ul>${zeilen}</ul>
           <p><a href="${esc(link)}">Punkte ansehen und erledigt melden</a></p><p>Bitte melden Sie erledigte Punkte mit einem Foto der Behebung.</p>`);
        nu++;
      } catch (e) { fehler.push(String(e)); }
    }

    const verzug = liste.filter(a => a.faellig_am <= eskalation);
    if (verzug.length && await einmalHeute(zid, heute, "bauleitung")) {
      // E-Mail aus dem Konto; Benutzernamen-Konten (…polaris.local) haben kein Postfach
      const { data: leitung } = await db.from("profile").select("id, vorname, aktiv").eq("firma_id", z.firma_id).eq("rolle", "bauleiter");
      for (const p of leitung || []) {
        if (p.aktiv === false) continue;
        const { data: u } = await db.auth.admin.getUserById(p.id);
        const email = u?.user?.email;
        if (!email || /\.polaris\.local$/i.test(email)) continue;
        try {
          await mail(email, `${z.name} ist im Verzug: ${projekt?.name || ""}`,
            `<p>Hallo ${esc(p.vorname || "")},</p><p>${esc(z.name)} hat auf der Baustelle ${esc(projekt?.name || "")} ${verzug.length} ${verzug.length === 1 ? "Punkt" : "Punkte"} seit mindestens 3 Tagen überfällig:</p>
             <ul>${verzug.map(a => `<li>${esc(a.titel)} – fällig ${datumDe(a.faellig_am)}</li>`).join("")}</ul>`);
          bl++;
        } catch (e) { fehler.push(String(e)); }
      }
    }
  }
  return new Response(JSON.stringify({ ok: true, nachunternehmer: nu, bauleitung: bl, fehler }), { headers: { "Content-Type": "application/json" } });
});
