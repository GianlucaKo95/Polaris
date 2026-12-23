-- Polaris 2.47: Pläne auf der Baustelle
--
-- Polier, Vorarbeiter und Kolonne sehen in der App die freigegebenen Pläne
-- ihrer Baustelle, jeweils den neuesten freigegebenen Stand. Vorabzüge und
-- überholte Stände bleiben im Büro. Die App hält die Dateien auf dem Handy
-- vor, damit sie auch ohne Netz da sind.
--
-- Setzt supabase-plaene.sql voraus. Mehrfach ausführbar.

create or replace function baustelle_plaene(p_baustelle bigint)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare v_firma int := eigene_firma_id();
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  if not exists (select 1 from projekte where id = p_baustelle and firma_id = v_firma) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'stand_id', s.id, 'plan_id', pl.id, 'nummer', pl.nummer, 'titel', pl.titel, 'art', pl.art,
        'geschoss', pl.geschoss, 'massstab', pl.massstab, 'index', s.plan_index, 'datum', s.datum,
        'aenderung', s.aenderung, 'datei_pfad', s.datei_pfad, 'datei_name', s.datei_name,
        'datei_typ', s.datei_typ, 'datei_groesse', s.datei_groesse)
      order by pl.nummer)
    from kalk_projekte k
    join kalk_plaene pl on pl.kalk_projekt_id = k.id
    join lateral (
      select * from kalk_planstaende s
      where s.plan_id = pl.id and s.status = 'freigegeben' and s.datei_pfad is not null
      order by s.freigegeben_am desc nulls last, s.datum desc nulls last, s.created_at desc
      limit 1) s on true
    where k.projekt_id = p_baustelle and k.firma_id = v_firma), '[]'::jsonb);
end $$;
revoke all on function baustelle_plaene(bigint) from public;
grant execute on function baustelle_plaene(bigint) to authenticated;

-- Datei eines freigegebenen Stands lesen dürfen alle der Firma, deren
-- Baustelle mit der Kalkulation verknüpft ist
create or replace function baustelle_planpfad_lesbar(p_name text)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from kalk_planstaende s
    join kalk_projekte k on k.id = s.kalk_projekt_id
    join projekte p on p.id = k.projekt_id
    where s.datei_pfad = p_name and s.status = 'freigegeben'
      and s.firma_id = eigene_firma_id() and p.firma_id = eigene_firma_id());
$$;
grant execute on function baustelle_planpfad_lesbar(text) to authenticated;

drop policy if exists kalk_plaene_dateien_baustelle on storage.objects;
create policy kalk_plaene_dateien_baustelle on storage.objects for select to authenticated
  using (bucket_id = 'kalk-plaene' and baustelle_planpfad_lesbar(name));

notify pgrst, 'reload schema';
