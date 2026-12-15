-- ═══ Planmanagement (2.28) ═══════════════════════════════════════════════════
-- Planliste mit Index und Revision, Freigabe, Verteilung an Nachunternehmer
-- mit Empfangsnachweis. Dateien im privaten Storage-Bucket „kalk-plaene“
-- unter <firma>/<projekt>/<plan>/<stand>-<datei>. Empfänger ohne Konto öffnen
-- einen Link (?plaene=<token>) und bestätigen dort den Empfang.
-- Setzt supabase-kalkulation-v2.sql voraus. Mehrfach ausführbar.

create table if not exists kalk_plaene (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  nummer           text not null,
  titel            text not null default '',
  art              text not null default 'sonstiges',
  geschoss         text default '',
  massstab         text default '',
  verfasser        text default '',
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (kalk_projekt_id, nummer)
);

create table if not exists kalk_planstaende (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  plan_id          uuid not null references kalk_plaene(id) on delete cascade,
  plan_index       text not null default '',
  datum            date default current_date,
  aenderung        text default '',
  status           text not null default 'vorabzug' check (status in ('vorabzug','freigegeben','ueberholt')),
  datei_pfad       text,
  datei_name       text default '',
  datei_groesse    bigint,
  datei_typ        text default '',
  freigegeben_am   timestamptz,
  freigegeben_von  uuid,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (plan_id, plan_index)
);
create index if not exists kalk_planstaende_projekt on kalk_planstaende(kalk_projekt_id);

create table if not exists kalk_planversand (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  empfaenger       jsonb not null default '{}'::jsonb,     -- { name, email, firma, gewerk, vergabe_id }
  staende          uuid[] not null default '{}',
  links            jsonb not null default '{}'::jsonb,     -- Stand-ID → befristeter Download-Link
  token            text not null unique check (length(token) >= 32),
  nachricht        text default '',
  gueltig_bis      timestamptz,
  versendet_am     timestamptz not null default now(),
  versendet_von    uuid default auth.uid(),
  geoeffnet_am     timestamptz,
  bestaetigt_am    timestamptz,
  bestaetigt_name  text,
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_planversand_projekt on kalk_planversand(kalk_projekt_id);

-- Protokoll und updated_at wie bei den übrigen Kalkulationstabellen
do $$ declare t text; begin
  foreach t in array array['kalk_plaene','kalk_planstaende','kalk_planversand'] loop
    execute format('drop trigger if exists %I on %I', t || '_protokoll', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function kalk_protokollieren()', t || '_protokoll', t);
    execute format('drop trigger if exists %I on %I', t || '_updated', t);
    execute format('create trigger %I before update on %I for each row execute function update_updated_at()', t || '_updated', t);
  end loop;
end $$;

-- Stand gehört zum Projekt seines Plans; Freigabe mit Zeit und Person
create or replace function kalk_planstand_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from kalk_plaene where id = new.plan_id and kalk_projekt_id = new.kalk_projekt_id and firma_id = new.firma_id) then
    raise exception 'Der Plan gehört nicht zu diesem Projekt';
  end if;
  if new.datei_pfad is not null and split_part(new.datei_pfad, '/', 1) <> new.firma_id::text then
    raise exception 'Ungültiger Dateipfad';
  end if;
  if new.status = 'freigegeben' and (tg_op = 'INSERT' or old.status is distinct from 'freigegeben') then
    new.freigegeben_am := coalesce(new.freigegeben_am, now());
    new.freigegeben_von := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists kalk_planstaende_pruefen on kalk_planstaende;
create trigger kalk_planstaende_pruefen before insert or update on kalk_planstaende
  for each row execute function kalk_planstand_pruefen();

-- Versand nur mit Ständen dieses Projekts; Empfangsdaten setzt nur das Portal
create or replace function kalk_planversand_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from unnest(new.staende) s where not exists
             (select 1 from kalk_planstaende p where p.id = s and p.kalk_projekt_id = new.kalk_projekt_id)) then
    raise exception 'Ein Planstand gehört nicht zu diesem Projekt';
  end if;
  if current_setting('kalk.planportal', true) is distinct from 'an' then
    if tg_op = 'INSERT' then
      new.geoeffnet_am := null; new.bestaetigt_am := null; new.bestaetigt_name := null;
    else
      new.geoeffnet_am := old.geoeffnet_am; new.bestaetigt_am := old.bestaetigt_am; new.bestaetigt_name := old.bestaetigt_name;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists kalk_planversand_pruefen on kalk_planversand;
create trigger kalk_planversand_pruefen before insert or update on kalk_planversand
  for each row execute function kalk_planversand_pruefen();

alter table kalk_plaene enable row level security;
alter table kalk_planstaende enable row level security;
alter table kalk_planversand enable row level security;
do $$ declare t text; begin
  foreach t in array array['kalk_plaene','kalk_planstaende','kalk_planversand'] loop
    execute format('drop policy if exists %I on %I', t || '_lesen', t);
    execute format('create policy %I on %I for select using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1)', t || '_lesen', t);
    execute format('drop policy if exists %I on %I', t || '_schreiben', t);
    execute format('create policy %I on %I for all using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2) with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)', t || '_schreiben', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;

-- ── Dateien ────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('kalk-plaene', 'kalk-plaene', false, 209715200)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- Recht am Projekt aus dem Pfad <firma>/<projekt>/…; ungültiger Pfad → 0
create or replace function kalk_planpfad_recht(p_name text)
returns int language plpgsql stable security definer set search_path = public as $$
declare teile text[] := string_to_array(p_name, '/'); projekt uuid;
begin
  if array_length(teile, 1) < 4 or teile[1] <> eigene_firma_id()::text then return 0; end if;
  begin projekt := teile[2]::uuid; exception when others then return 0; end;
  return kalk_projekt_recht(projekt);
end $$;
grant execute on function kalk_planpfad_recht(text) to authenticated;

drop policy if exists kalk_plaene_dateien_lesen on storage.objects;
create policy kalk_plaene_dateien_lesen on storage.objects for select to authenticated
  using (bucket_id = 'kalk-plaene' and kalk_planpfad_recht(name) >= 1);
drop policy if exists kalk_plaene_dateien_hochladen on storage.objects;
create policy kalk_plaene_dateien_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'kalk-plaene' and kalk_planpfad_recht(name) >= 2);
drop policy if exists kalk_plaene_dateien_loeschen on storage.objects;
create policy kalk_plaene_dateien_loeschen on storage.objects for delete to authenticated
  using (bucket_id = 'kalk-plaene' and kalk_planpfad_recht(name) >= 2);

-- ── Portal für Empfänger ohne Konto ────────────────────────────────────────
-- Liefert Firma, Projekt und die geschickten Pläne mit Download-Link; der
-- erste Aufruf setzt „geöffnet“. Überholte Stände sind gekennzeichnet.
create or replace function public.kalk_planportal_daten(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v kalk_planversand; p kalk_projekte; fi firmen;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into v from kalk_planversand where token = p_token;
  if v.id is null then return null; end if;
  if v.geoeffnet_am is null then
    perform set_config('kalk.planportal', 'an', true);
    update kalk_planversand set geoeffnet_am = now() where id = v.id returning * into v;
    perform set_config('kalk.planportal', 'aus', true);
  end if;
  select * into p from kalk_projekte where id = v.kalk_projekt_id;
  select * into fi from firmen where id = v.firma_id;
  return jsonb_build_object(
    'firma', jsonb_build_object('name', fi.name, 'email', fi.email, 'telefon', fi.telefon),
    'projekt', jsonb_build_object('name', p.name, 'ort', p.ort, 'nummer', p.nummer),
    'empfaenger', jsonb_build_object('name', v.empfaenger->>'name', 'firma', v.empfaenger->>'firma'),
    'nachricht', v.nachricht, 'versendet_am', v.versendet_am, 'gueltig_bis', v.gueltig_bis,
    'abgelaufen', v.gueltig_bis is not null and v.gueltig_bis < now(),
    'bestaetigt_am', v.bestaetigt_am, 'bestaetigt_name', v.bestaetigt_name,
    'plaene', coalesce((select jsonb_agg(jsonb_build_object(
        'stand_id', s.id, 'nummer', pl.nummer, 'titel', pl.titel, 'art', pl.art, 'geschoss', pl.geschoss, 'massstab', pl.massstab,
        'index', s.plan_index, 'datum', s.datum, 'aenderung', s.aenderung, 'status', s.status,
        'datei_name', s.datei_name, 'datei_groesse', s.datei_groesse,
        'url', case when v.gueltig_bis is null or v.gueltig_bis >= now() then v.links->>(s.id::text) end)
        order by pl.nummer)
      from kalk_planstaende s join kalk_plaene pl on pl.id = s.plan_id
      where s.id = any(v.staende)), '[]'::jsonb));
end $$;

create or replace function public.kalk_planportal_bestaetigen(p_token text, p_name text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v kalk_planversand; n text := left(btrim(coalesce(p_name, '')), 120);
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Link nicht gültig'; end if;
  if length(n) < 2 then raise exception 'Bitte Ihren Namen angeben'; end if;
  select * into v from kalk_planversand where token = p_token;
  if v.id is null then raise exception 'Link nicht gültig'; end if;
  if v.bestaetigt_am is not null then return v.bestaetigt_am; end if;
  perform set_config('kalk.planportal', 'an', true);
  update kalk_planversand set bestaetigt_am = now(), bestaetigt_name = n, geoeffnet_am = coalesce(geoeffnet_am, now())
   where id = v.id returning * into v;
  perform set_config('kalk.planportal', 'aus', true);
  return v.bestaetigt_am;
end $$;

revoke all on function public.kalk_planportal_daten(text) from public;
revoke all on function public.kalk_planportal_bestaetigen(text, text) from public;
grant execute on function public.kalk_planportal_daten(text) to anon, authenticated;
grant execute on function public.kalk_planportal_bestaetigen(text, text) to anon, authenticated;

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
