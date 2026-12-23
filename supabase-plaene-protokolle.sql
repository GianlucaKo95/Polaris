-- Polaris 2.50: Planstände auf der Baustelle, Mängel am Planregister,
-- Besprechungsprotokolle
--
-- Setzt supabase-plaene.sql, supabase-baustelle-plaene.sql und
-- supabase-rollen-rechte.sql voraus. Mehrfach ausführbar.

-- ── Frühere Stände eines Plans auf der Baustelle (für den Vergleich) ───────
create or replace function baustelle_plan_staende(p_baustelle bigint, p_plan uuid)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare v_firma int := eigene_firma_id();
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  if not exists (select 1 from projekte where id = p_baustelle and firma_id = v_firma) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('stand_id', s.id, 'plan_id', s.plan_id, 'index', s.plan_index, 'datum', s.datum,
        'status', s.status, 'aenderung', s.aenderung, 'datei_pfad', s.datei_pfad, 'datei_name', s.datei_name, 'datei_typ', s.datei_typ)
      order by s.freigegeben_am nulls first, s.datum, s.created_at)
    from kalk_planstaende s join kalk_projekte k on k.id = s.kalk_projekt_id
    where s.plan_id = p_plan and k.projekt_id = p_baustelle and k.firma_id = v_firma
      and s.status in ('freigegeben', 'ueberholt') and s.datei_pfad is not null), '[]'::jsonb);
end $$;
revoke all on function baustelle_plan_staende(bigint, uuid) from public;
grant execute on function baustelle_plan_staende(bigint, uuid) to authenticated;

-- Dateien überholter Stände dürfen auf der Baustelle zum Vergleich gelesen werden
create or replace function baustelle_planpfad_lesbar(p_name text)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from kalk_planstaende s
    join kalk_projekte k on k.id = s.kalk_projekt_id
    join projekte p on p.id = k.projekt_id
    where s.datei_pfad = p_name and s.status in ('freigegeben', 'ueberholt')
      and s.firma_id = eigene_firma_id() and p.firma_id = eigene_firma_id());
$$;

-- ── Mängel auf einem Plan aus dem Planregister ─────────────────────────────
-- plan_bild_url bleibt das Bild, auf dem markiert wird; plan_id und
-- plan_stand_id merken, aus welchem Stand es stammt, damit die Markierung
-- auf einen neuen Stand übertragen werden kann.
alter table aufgaben add column if not exists plan_id uuid references kalk_plaene(id) on delete set null;
alter table aufgaben add column if not exists plan_stand_id uuid references kalk_planstaende(id) on delete set null;
alter table aufgaben add column if not exists plan_index text;

-- ── Besprechungsprotokolle ────────────────────────────────────────────────
-- teilnehmer: [{ name, firma, email, anwesend }]
-- punkte: [{ id, art: info|aufgabe|entscheidung, text, verantwortlich,
--            nu_zugang_id, frist, aufgabe_id, aus_nummer }]
create table if not exists besprechungen (
  id            bigint generated always as identity primary key,
  firma_id      int not null references firmen(id) on delete cascade default eigene_firma_id(),
  projekt_id    bigint not null references projekte(id) on delete cascade,
  nummer        int not null default 1,
  titel         text not null default 'Baubesprechung',
  datum         date not null default current_date,
  ort           text not null default '',
  teilnehmer    jsonb not null default '[]'::jsonb,
  punkte        jsonb not null default '[]'::jsonb,
  status        text not null default 'entwurf' check (status in ('entwurf', 'abgeschlossen')),
  versendet_am  timestamptz,
  erstellt_von  uuid default auth.uid(),
  client_id     uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists besprechungen_client_id_key on besprechungen (client_id);
create index if not exists besprechungen_projekt on besprechungen (projekt_id, nummer desc);

alter table besprechungen enable row level security;
drop policy if exists besprechungen_lesen on besprechungen;
create policy besprechungen_lesen on besprechungen for select to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id));
drop policy if exists besprechungen_schreiben on besprechungen;
create policy besprechungen_schreiben on besprechungen for all to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id)
    and baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter', 'polier'))
  with check (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id)
    and baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter', 'polier'));

-- Abgeschlossen bleibt abgeschlossen (nur Versandzeitpunkt und verknüpfte
-- Aufgaben-IDs dürfen noch gesetzt werden); Löschen nur als Entwurf
create or replace function besprechungen_schuetzen()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'abgeschlossen' then raise exception 'Abgeschlossene Protokolle lassen sich nicht löschen'; end if;
    return old;
  end if;
  new.updated_at := now();
  if old.status = 'abgeschlossen' and (new.teilnehmer is distinct from old.teilnehmer or new.datum is distinct from old.datum
     or new.titel is distinct from old.titel or new.status is distinct from old.status
     or (select jsonb_agg(p - 'aufgabe_id') from jsonb_array_elements(new.punkte) p)
        is distinct from (select jsonb_agg(p - 'aufgabe_id') from jsonb_array_elements(old.punkte) p)) then
    raise exception 'Abgeschlossene Protokolle lassen sich nicht mehr ändern';
  end if;
  return new;
end $$;
drop trigger if exists besprechungen_schuetzen on besprechungen;
create trigger besprechungen_schuetzen before update or delete on besprechungen
  for each row execute function besprechungen_schuetzen();

grant select, insert, update, delete on besprechungen to authenticated;

notify pgrst, 'reload schema';
