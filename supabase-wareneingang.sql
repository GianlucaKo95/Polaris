-- ═══ Wareneingang auf der Baustelle (2.31) ═══════════════════════════════════
-- Polier, Vorarbeiter und Bauleitung bestätigen Lieferungen zu den Bestellungen
-- der Kalkulation, die mit ihrer Baustelle verknüpft ist: Mengen, Lieferschein-
-- Nummer, Foto. Sie sehen dabei keine Preise und brauchen kein Kalkulationsrecht.
-- Fotos im Bucket „kalk-belege“ unter wareneingang/<firma>/<bestellung>/<datei>.
-- Setzt supabase-bestellungen.sql voraus. Mehrfach ausführbar.

create or replace function wareneingang_offen(p_baustelle bigint)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare v_firma int := eigene_firma_id(); v jsonb;
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  if eigene_rolle()::text not in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter') then raise exception 'Keine Berechtigung'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'nummer', b.nummer, 'titel', b.titel, 'lieferant', b.lieferant->>'name', 'liefertermin', b.liefertermin,
      'lieferadresse', b.lieferadresse, 'bemerkung', b.bemerkung,
      'positionen', (select coalesce(jsonb_agg(jsonb_build_object('key', p->>'key', 'artikelnummer', p->>'artikelnummer', 'text', p->>'text',
                       'menge', p->'menge', 'einheit', p->>'einheit')), '[]'::jsonb) from jsonb_array_elements(b.positionen) p),
      'lieferungen', (select coalesce(jsonb_agg(jsonb_build_object('id', l->>'id', 'datum', l->>'datum', 'lieferschein', l->>'lieferschein', 'mengen', l->'mengen',
                       'erfasst_name', l->>'erfasst_name', 'quelle', l->>'quelle')), '[]'::jsonb) from jsonb_array_elements(b.lieferungen) l))
      order by b.liefertermin nulls last, b.nummer), '[]'::jsonb)
    into v
    from kalk_bestellungen b join kalk_projekte k on k.id = b.kalk_projekt_id join projekte pr on pr.id = k.projekt_id
   where k.projekt_id = p_baustelle and k.firma_id = v_firma and pr.firma_id = v_firma and b.firma_id = v_firma
     and b.bestellt_am is not null and not b.storniert;
  return v;
end $$;

create or replace function wareneingang_melden(p_baustelle bigint, p_bestellung uuid, p_lieferung jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_firma int := eigene_firma_id(); v_rolle text; v_name text; b kalk_bestellungen; k text; n numeric; m jsonb := '{}'::jsonb;
  l jsonb; d date; pfad text := nullif(p_lieferung->>'datei_pfad', '');
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  select rolle::text, trim(coalesce(vorname,'') || ' ' || coalesce(nachname,'')) into v_rolle, v_name from profile where id = auth.uid();
  if v_rolle not in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter') then raise exception 'Keine Berechtigung zum Melden'; end if;
  select b2.* into b from kalk_bestellungen b2 join kalk_projekte kp on kp.id = b2.kalk_projekt_id join projekte pr on pr.id = kp.projekt_id
   where b2.id = p_bestellung and kp.projekt_id = p_baustelle and kp.firma_id = v_firma and pr.firma_id = v_firma and b2.firma_id = v_firma
   for update of b2;
  if b.id is null then raise exception 'Die Bestellung gehört nicht zu dieser Baustelle'; end if;
  if b.bestellt_am is null or b.storniert then raise exception 'Die Bestellung ist nicht offen'; end if;
  if p_lieferung is null or jsonb_typeof(p_lieferung->'mengen') <> 'object' then raise exception 'Lieferung ungültig'; end if;
  for k in select jsonb_object_keys(p_lieferung->'mengen') loop
    if not exists (select 1 from jsonb_array_elements(b.positionen) p where p->>'key' = k) then raise exception 'Unbekannte Position'; end if;
    if jsonb_typeof(p_lieferung->'mengen'->k) <> 'number' then raise exception 'Menge ungültig'; end if;
    n := (p_lieferung->'mengen'->>k)::numeric;
    if n < 0 or n > 100000 then raise exception 'Menge ungültig'; end if;
    if n > 0 then m := m || jsonb_build_object(k, round(n, 3)); end if;
  end loop;
  if m = '{}'::jsonb then raise exception 'Bitte mindestens eine gelieferte Menge angeben'; end if;
  if pfad is not null and pfad not like 'wareneingang/' || v_firma || '/' || p_bestellung || '/%' then raise exception 'Ungültiger Dateipfad'; end if;
  begin d := (p_lieferung->>'datum')::date; exception when others then d := current_date; end;
  if d is null or d > current_date then d := current_date; end if;
  l := jsonb_build_object('id', gen_random_uuid(), 'datum', d, 'lieferschein', left(btrim(coalesce(p_lieferung->>'lieferschein', '')), 60), 'mengen', m,
    'notiz', left(coalesce(p_lieferung->>'notiz', ''), 1000), 'datei_pfad', pfad, 'datei_name', left(coalesce(p_lieferung->>'datei_name', ''), 120),
    'erfasst_name', coalesce(v_name, ''), 'erfasst_von', auth.uid(), 'quelle', 'baustelle');
  update kalk_bestellungen set lieferungen = lieferungen || jsonb_build_array(l) where id = b.id;
  return l;
end $$;

revoke all on function wareneingang_offen(bigint), wareneingang_melden(bigint, uuid, jsonb) from public;
grant execute on function wareneingang_offen(bigint), wareneingang_melden(bigint, uuid, jsonb) to authenticated;

-- Fotos vom Wareneingang: hochladen dürfen Baustellenrollen der Firma zu einer Bestellung der Firma
create or replace function wareneingang_pfad_ok(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare teile text[] := string_to_array(p_name, '/'); best uuid;
begin
  if array_length(teile, 1) < 4 or teile[1] <> 'wareneingang' or teile[2] <> eigene_firma_id()::text then return false; end if;
  if eigene_rolle()::text not in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter') then return false; end if;
  begin best := teile[3]::uuid; exception when others then return false; end;
  return exists (select 1 from kalk_bestellungen where id = best and firma_id = eigene_firma_id());
end $$;
grant execute on function wareneingang_pfad_ok(text) to authenticated;

drop policy if exists wareneingang_hochladen on storage.objects;
create policy wareneingang_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'kalk-belege' and wareneingang_pfad_ok(name));
-- Lesen: Baustellenrollen wie oben, das Büro über sein Recht an der Bestellung
drop policy if exists wareneingang_lesen on storage.objects;
create policy wareneingang_lesen on storage.objects for select to authenticated
  using (bucket_id = 'kalk-belege' and split_part(name, '/', 1) = 'wareneingang' and split_part(name, '/', 2) = eigene_firma_id()::text
         and (wareneingang_pfad_ok(name) or exists (select 1 from kalk_bestellungen b where b.id::text = split_part(name, '/', 3) and kalk_projekt_recht(b.kalk_projekt_id) >= 1)));

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
