-- Bedenkenanmeldung (§ 4 Abs. 3 VOB/B) und Behinderungsanzeige (§ 6 Abs. 1 VOB/B)
-- von der Baustelle aus (2.58).
--
-- Der Schriftverkehr (kalk_schriftverkehr) gehört zur Kalkulation; schreiben
-- darf dort nur, wer Kalkulationsrecht 2 hat. Der Polier bemerkt Bedenken und
-- Behinderungen aber zuerst. Diese Funktion legt deshalb für jeden mit Zugriff
-- auf die Baustelle einen ENTWURF im Schriftverkehr des zugehörigen
-- Kalkulationsprojekts an. Versendet wird er im Büro (Kalkulation →
-- Schriftverkehr), dort laufen auch Frist und Nachhalten.
--
-- Setzt supabase-schriftverkehr.sql voraus. Mehrfach ausführbar.

create or replace function baustelle_schreiben_melden(p_baustelle bigint, p_art text, p_felder jsonb, p_betreff text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_firma int := eigene_firma_id();
  v_kp uuid;
  v_name text;
  v_id uuid;
  v_felder jsonb;
begin
  if p_art not in ('bedenken', 'behinderung') then
    raise exception 'Unbekannte Art des Schreibens';
  end if;
  if v_firma is null or not exists (select 1 from projekte where id = p_baustelle and firma_id = v_firma) then
    raise exception 'Baustelle nicht gefunden';
  end if;
  if not hat_projekt_zugriff(p_baustelle::int) then
    raise exception 'Keine Berechtigung für diese Baustelle';
  end if;
  if p_felder is null or jsonb_typeof(p_felder) <> 'object' then
    raise exception 'Bitte die Felder ausfüllen';
  end if;
  -- Ohne den Kern des Schreibens kein Entwurf
  if p_art = 'bedenken' and coalesce(trim(p_felder->>'bedenken'), '') = '' then
    raise exception 'Bitte beschreiben, welche Bedenken du hast';
  end if;
  if p_art = 'behinderung' and coalesce(trim(p_felder->>'ursache'), '') = '' then
    raise exception 'Bitte die Ursache der Behinderung angeben';
  end if;

  select kp.id into v_kp from kalk_projekte kp
   where kp.firma_id = v_firma and kp.projekt_id = p_baustelle and kp.status <> 'archiviert'
   order by kp.created_at desc limit 1;
  if v_kp is null then
    raise exception 'Für diese Baustelle gibt es noch kein Kalkulationsprojekt';
  end if;

  select trim(coalesce(vorname, '') || ' ' || coalesce(nachname, '')) into v_name from profile where id = auth.uid();
  -- Nur bekannte Felder übernehmen, Länge begrenzen
  select coalesce(jsonb_object_agg(k, left(v, 4000)), '{}'::jsonb) into v_felder
    from jsonb_each_text(p_felder) as e(k, v)
   where k in ('leistung', 'bedenken', 'folgen', 'vorschlag', 'ursache', 'seit', 'auswirkung', 'dauer', 'massnahmen');

  insert into kalk_schriftverkehr (firma_id, kalk_projekt_id, richtung, art, status, betreff, felder, notiz)
  values (v_firma, v_kp, 'aus', p_art, 'entwurf', left(coalesce(nullif(trim(p_betreff), ''),
            case p_art when 'bedenken' then 'Bedenkenanmeldung' else 'Behinderungsanzeige' end), 200),
          v_felder, 'Von der Baustelle gemeldet' || case when coalesce(v_name, '') <> '' then ' durch ' || v_name else '' end || ', ' || to_char(now() at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'))
  returning id into v_id;
  return v_id;
end $$;

revoke all on function baustelle_schreiben_melden(bigint, text, jsonb, text) from public;
grant execute on function baustelle_schreiben_melden(bigint, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
