-- Polaris – Rechte je Rolle (Abstimmung Dezember 2026)
-- Wiederholbar ausführbar.
--  · Neue Baustellen legen nur Administrator und Geschäftsführer an
--    (bisher: Administrator, Polier, Vorarbeiter – der Geschäftsführer fehlte).
--  · Bauleiter dürfen Angebote anlegen und ändern (Kalkulation) und Baustellen
--    abschließen (Abschluss setzt projekte.archiviert).
--  · Bautagebuch: Bauleiter können bereits schreiben (Regel berichte_tenant).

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

notify pgrst, 'reload schema';
