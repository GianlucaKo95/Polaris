// Freigaben für Bauleitung und Geschäftsführung, über alle Baustellen:
// Urlaubsanträge, von der Kolonne fertig gemeldete Aufgaben und
// Abschnitt-Meldungen, die das Büro noch übernehmen muss.
// Was die Rolle nicht sehen darf, filtert die Datenbank (RLS).
import { sbClientMitToken } from "./supabase.js";

export const FREIGABE_ROLLEN = ["bauleiter", "geschaeftsfuehrer"];

const name = p => [p?.vorname, p?.nachname].filter(Boolean).join(" ") || "Unbekannt";

export async function freigabenLaden(session) {
  const db = sbClientMitToken(session);
  const [urlaub, aufgaben, abschnitte] = await Promise.all([
    db.from("abwesenheiten").select("id, von_datum, bis_datum, notiz, mitarbeiter:profile!abwesenheiten_profile_id_fkey(vorname, nachname)")
      .eq("typ", "urlaub").eq("status", "beantragt").order("von_datum", { ascending: true }),
    // Mit Nachunternehmer (supabase-nachunternehmer.sql); ohne die Tabelle wie bisher
    db.from("aufgaben").select("id, titel, projekt_id, vorschlag_am, ist_mangel, nu:nu_zugaenge(name)")
      .eq("status", "zur_pruefung").order("vorschlag_am", { ascending: true })
      .then(r => (r.error ? db.from("aufgaben").select("id, titel, projekt_id, vorschlag_am, ist_mangel")
        .eq("status", "zur_pruefung").order("vorschlag_am", { ascending: true }) : r)),
    db.from("kalk_abschnittsmeldungen").select("id, satz, gemeldet_name, gemeldet_am, kalk_projekt_id, kalk_projekte(projekt_id, name)")
      .eq("status", "offen").order("gemeldet_am", { ascending: true }),
  ]);
  // Ein Teil darf fehlen (z. B. ohne Kalkulationszugriff); dann bleibt er leer
  const fehler = [urlaub, aufgaben, abschnitte].every(r => r.error);
  if (fehler) throw new Error("Freigaben konnten nicht geladen werden.");
  return {
    urlaub: (urlaub.data || []).map(a => ({ ...a, name: name(a.mitarbeiter) })),
    aufgaben: aufgaben.data || [],
    abschnitte: (abschnitte.data || []).map(m => ({ ...m, projekt_id: m.kalk_projekte?.projekt_id, projekt_name: m.kalk_projekte?.name })),
  };
}

export const freigabenAnzahl = f => f ? f.urlaub.length + f.aufgaben.length + f.abschnitte.length : 0;
