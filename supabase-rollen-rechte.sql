-- Polaris – Rechte je Rolle (Abstimmung Dezember 2026)
-- Wiederholbar ausführbar.
--  · Neue Baustellen legen nur Administrator und Geschäftsführer an
--    (bisher: Administrator, Polier, Vorarbeiter – der Geschäftsführer fehlte).
--  · Bauleiter dürfen Angebote anlegen und ändern (Kalkulation) und Baustellen
--    abschließen (Abschluss setzt projekte.archiviert).
--  · Bautagebuch (tagesberichte): lesen, schreiben und löschen nur Administrator,
--    Geschäftsführer, Bauleiter und Polier. Vorarbeiter und Facharbeiter sehen es
--    nicht mehr (bisher durfte jedes Firmenmitglied über berichte_tenant alles).

-- ─── Baustellen anlegen ──────────────────────────────────────────────
drop policy if exists projekte_insert on public.projekte;
create policy projekte_insert on public.projekte
  for insert with check (
    firma_id = eigene_firma_id()
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer']::user_rolle[])
  );

-- ─── Baustellen ändern und abschließen: zusätzlich Bauleiter ───────────
drop policy if exists projekte_update on public.projekte;
create policy projekte_update on public.projekte
  for update using (
    firma_id = eigene_firma_id()
    and eigene_rolle() = any (array['administrator','polier','vorarbeiter','geschaeftsfuehrer','bauleiter']::user_rolle[])
  );

-- ─── Angebote: Bauleiter wie Geschäftsführer anlegen und ändern ───────
drop policy if exists angebote_schreiben on public.angebote;
create policy angebote_schreiben on public.angebote
  for insert with check (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter']::user_rolle[])
  );

drop policy if exists angebote_aendern on public.angebote;
create policy angebote_aendern on public.angebote
  for update using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter']::user_rolle[])
    and coalesce(gesperrt, false) = false
  );

-- ─── Bautagebuch ─────────────────────────────────────────────────────
drop policy if exists berichte_tenant on public.tagesberichte;

drop policy if exists tagesberichte_lesen on public.tagesberichte;
create policy tagesberichte_lesen on public.tagesberichte
  for select using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

drop policy if exists tagesberichte_schreiben on public.tagesberichte;
create policy tagesberichte_schreiben on public.tagesberichte
  for insert with check (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

drop policy if exists tagesberichte_aendern on public.tagesberichte;
create policy tagesberichte_aendern on public.tagesberichte
  for update using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );
drop policy if exists tagesberichte_loeschen on public.tagesberichte;
create policy tagesberichte_loeschen on public.tagesberichte
  for delete using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and eigene_rolle() = any (array['administrator','geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

notify pgrst, 'reload schema';
