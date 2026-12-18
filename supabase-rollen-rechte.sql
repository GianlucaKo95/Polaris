-- Polaris – Rechte je Rolle und Rangfolge (Abstimmung Dezember 2026)
-- Wiederholbar ausführbar. Ersetzt die frühere Fassung dieser Datei.
--
-- 1. Doppelrolle: Ein Administrator macht Verwaltung (Nutzer, Unternehmen,
--    Parameter, Abo). Auf der Baustelle arbeitet er nur mit einer Zusatzrolle
--    (profile.zusatzrolle: Geschäftsführer, Bauleiter oder Polier). Alle
--    bestehenden Verwaltungsregeln bleiben unverändert, sie prüfen weiter
--    eigene_rolle() = 'administrator'.
-- 2. Rangfolge „oben sticht unten“ für Bautagebuch, Angebote und Nachträge
--    sowie Kalkulationen: Geschäftsführer 4, Bauleiter 3, Polier 2,
--    Vorarbeiter 1, Facharbeiter 0. Einen Eintrag ändern oder löschen darf,
--    wer mindestens so hoch steht wie der, der ihn angelegt hat.
-- 3. Baustellen anlegen nur der Geschäftsführer, Baustellen ändern und
--    abschließen zusätzlich der Bauleiter.
-- 4. Bautagebuch nur für Geschäftsführer, Bauleiter und Polier.
-- 5. Bestehende Administratoren bekommen die Zusatzrolle Geschäftsführer,
--    damit sie nichts verlieren. Wer das nicht braucht: in der
--    Nutzerverwaltung die Zusatzrolle entfernen.

-- ─── 1. Zusatzrolle ───────────────────────────────────────────────────
alter table public.profile add column if not exists zusatzrolle user_rolle;
alter table public.profile drop constraint if exists profile_zusatzrolle_check;
alter table public.profile add constraint profile_zusatzrolle_check check (
  zusatzrolle is null
  or (rolle = 'administrator' and zusatzrolle in ('geschaeftsfuehrer','bauleiter','polier'))
);

-- Rolle auf der Baustelle: die eigene Rolle, beim Administrator die Zusatzrolle.
create or replace function public.baustellen_rolle()
returns user_rolle language sql stable security definer set search_path = public, pg_temp as $$
  select case when rolle = 'administrator' then zusatzrolle else rolle end
  from profile where id = auth.uid();
$$;

create or replace function public.rang(r user_rolle)
returns int language sql immutable as $$
  select case r::text
    when 'geschaeftsfuehrer' then 4 when 'bauleiter' then 3 when 'polier' then 2
    when 'vorarbeiter' then 1 when 'facharbeiter' then 0 else null end;
$$;

create or replace function public.eigener_rang()
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select rang(baustellen_rolle());
$$;

-- Darf ich einen Eintrag ändern, den jemand mit diesem Rang angelegt hat?
create or replace function public.rang_reicht(p_erstellt_rang int)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(eigener_rang() >= coalesce(p_erstellt_rang, 0), false);
$$;

-- Rolle, Firma und Zusatzrolle ändert nur ein Administrator
create or replace function public.profile_verhindere_privilegien_eskalation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ist_admin boolean;
begin
  if new.ist_supervisor is distinct from old.ist_supervisor then
    raise exception 'ist_supervisor kann nicht über die Anwendung geändert werden.';
  end if;

  -- Ohne angemeldeten Nutzer (SQL-Editor, Serverfunktionen) gilt die Prüfung nicht.
  if auth.uid() is not null and (new.rolle is distinct from old.rolle or new.firma_id is distinct from old.firma_id
     or new.zusatzrolle is distinct from old.zusatzrolle) then
    select (rolle = 'administrator') into v_ist_admin from profile where id = auth.uid();
    if not coalesce(v_ist_admin, false) then
      raise exception 'Nur Administratoren dürfen Rolle, Zusatzrolle oder Firma ändern';
    end if;
  end if;
  return new;
end;
$$;

-- Zusatzrolle nur beim Administrator; wer eine Firma registriert, ist
-- Administrator und Geschäftsführer zugleich.
create or replace function public.profile_zusatzrolle_pflegen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rolle <> 'administrator' then
    new.zusatzrolle := null;
  elsif tg_op = 'INSERT' and new.zusatzrolle is null
     and not exists (select 1 from profile where firma_id = new.firma_id and id <> new.id) then
    new.zusatzrolle := 'geschaeftsfuehrer';
  end if;
  return new;
end;
$$;
drop trigger if exists profile_erster_admin_ist_gf on public.profile;
drop function if exists public.profile_erster_admin_ist_gf();
drop trigger if exists profile_zusatzrolle_pflegen on public.profile;
create trigger profile_zusatzrolle_pflegen before insert or update of rolle, zusatzrolle on public.profile
  for each row execute function public.profile_zusatzrolle_pflegen();

update public.profile set zusatzrolle = 'geschaeftsfuehrer'
  where rolle = 'administrator' and zusatzrolle is null;

-- ─── 2. Ersteller-Rang festhalten ─────────────────────────────────────
alter table public.tagesberichte add column if not exists erstellt_rang int;
alter table public.angebote      add column if not exists erstellt_rang int;
alter table public.kalk_projekte add column if not exists erstellt_rang int;
alter table public.kalk_projekte add column if not exists erstellt_von uuid;

-- Beim Anlegen setzt die Datenbank Ersteller und Rang selbst; ändern lässt
-- sich beides danach nicht mehr.
create or replace function public.ersteller_rang_setzen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.erstellt_von  := coalesce(auth.uid(), new.erstellt_von);
    new.erstellt_rang := coalesce(eigener_rang(), new.erstellt_rang);
  else
    new.erstellt_von  := old.erstellt_von;
    new.erstellt_rang := old.erstellt_rang;
  end if;
  return new;
end;
$$;
drop trigger if exists ersteller_rang on public.tagesberichte;
create trigger ersteller_rang before insert or update on public.tagesberichte
  for each row execute function public.ersteller_rang_setzen();
drop trigger if exists ersteller_rang on public.angebote;
create trigger ersteller_rang before insert or update on public.angebote
  for each row execute function public.ersteller_rang_setzen();
drop trigger if exists ersteller_rang on public.kalk_projekte;
create trigger ersteller_rang before insert or update on public.kalk_projekte
  for each row execute function public.ersteller_rang_setzen();

-- Bestehende Einträge: Rang aus der heutigen Rolle des Erstellers
update public.tagesberichte t set erstellt_rang =
  rang(case when p.rolle = 'administrator' then p.zusatzrolle else p.rolle end)
  from public.profile p where p.id = t.erstellt_von and t.erstellt_rang is null;
update public.angebote a set erstellt_rang =
  rang(case when p.rolle = 'administrator' then p.zusatzrolle else p.rolle end)
  from public.profile p where p.id = a.erstellt_von and a.erstellt_rang is null;

-- ─── 3. Baustellen ────────────────────────────────────────────────────
drop policy if exists projekte_insert on public.projekte;
create policy projekte_insert on public.projekte
  for insert with check (
    firma_id = eigene_firma_id() and baustellen_rolle() = 'geschaeftsfuehrer'
  );

drop policy if exists projekte_update on public.projekte;
create policy projekte_update on public.projekte
  for update using (
    firma_id = eigene_firma_id()
    and (eigene_rolle() = any (array['polier','vorarbeiter']::user_rolle[])
         or baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter']::user_rolle[]))
  );

-- ─── 4. Bautagebuch ───────────────────────────────────────────────────
drop policy if exists berichte_tenant on public.tagesberichte;

drop policy if exists tagesberichte_lesen on public.tagesberichte;
create policy tagesberichte_lesen on public.tagesberichte
  for select using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

drop policy if exists tagesberichte_schreiben on public.tagesberichte;
create policy tagesberichte_schreiben on public.tagesberichte
  for insert with check (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

drop policy if exists tagesberichte_aendern on public.tagesberichte;
create policy tagesberichte_aendern on public.tagesberichte
  for update using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
    and rang_reicht(erstellt_rang)
  );

drop policy if exists tagesberichte_loeschen on public.tagesberichte;
create policy tagesberichte_loeschen on public.tagesberichte
  for delete using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
    and rang_reicht(erstellt_rang)
  );

-- ─── 5. Angebote und Nachträge ────────────────────────────────────────
-- Lesen bleibt wie bisher (angebote_lesen). Schreiben ersetzt die bisherigen
-- Regeln für Polier, Geschäftsführer und Administrator.
drop policy if exists angebote_polier_lesen  on public.angebote;
drop policy if exists angebote_polier_anlegen on public.angebote;
drop policy if exists angebote_polier_aendern on public.angebote;

drop policy if exists angebote_schreiben on public.angebote;
create policy angebote_schreiben on public.angebote
  for insert with check (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
  );

drop policy if exists angebote_aendern on public.angebote;
create policy angebote_aendern on public.angebote
  for update using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
    and rang_reicht(erstellt_rang)
    and coalesce(gesperrt, false) = false
  );

drop policy if exists angebote_loeschen on public.angebote;
create policy angebote_loeschen on public.angebote
  for delete using (
    projekt_id in (select id from public.projekte where firma_id = eigene_firma_id())
    and baustellen_rolle() = any (array['geschaeftsfuehrer','bauleiter','polier']::user_rolle[])
    and rang_reicht(erstellt_rang)
    and coalesce(gesperrt, false) = false
  );

-- ─── 6. Kalkulation ───────────────────────────────────────────────────
-- Grundrecht je Rolle aus der Baustellen-Rolle; ein reiner Administrator
-- kalkuliert nicht. Ausdrückliche Einträge in kalk_rechte gelten weiter.
create or replace function public.kalk_recht(p_gesellschaft uuid)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  explizit int; hat_eintrag boolean; eltern uuid;
begin
  select parent_id into eltern from gesellschaften where id = p_gesellschaft;
  -- Teameinträge einzelner Projekte schalten die Rolle nicht ab
  select exists (select 1 from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id is null) into hat_eintrag;
  if hat_eintrag then
    select max(stufe) into explizit from kalk_rechte
    where profil_id = auth.uid() and firma_id = eigene_firma_id() and kalk_projekt_id is null
      and (gesellschaft_id is null or gesellschaft_id = p_gesellschaft or gesellschaft_id = eltern);
    return coalesce(explizit, 0);
  end if;
  return case baustellen_rolle()::text
    when 'geschaeftsfuehrer' then 4 when 'bauleiter' then 3 when 'polier' then 1 else 0 end;
end $$;

-- Recht auf ein Projekt; liegt der Ersteller höher, bleibt nur Lesen (Stufe 1).
-- Stände, Knoten und Ansätze folgen diesem Recht über kalk_stand_recht.
create or replace function public.kalk_projekt_recht(p_projekt uuid)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  p kalk_projekte; ges int; team int; recht int;
begin
  select * into p from kalk_projekte where id = p_projekt and firma_id = eigene_firma_id();
  if p.id is null then return 0; end if;
  ges := kalk_recht(p.gesellschaft_id);
  select max(stufe) into team from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id = p_projekt;
  if p.vertraulich and ges < 4 then recht := coalesce(team, 0);
  else recht := greatest(ges, coalesce(team, 0)); end if;
  if not rang_reicht(p.erstellt_rang) then recht := least(recht, 1); end if;
  return recht;
end $$;

drop policy if exists kalk_projekte_aendern on public.kalk_projekte;
create policy kalk_projekte_aendern on public.kalk_projekte for update
  using (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2 and rang_reicht(erstellt_rang))
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_loeschen on public.kalk_projekte;
create policy kalk_projekte_loeschen on public.kalk_projekte for delete
  using (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 4 and rang_reicht(erstellt_rang));

notify pgrst, 'reload schema';
