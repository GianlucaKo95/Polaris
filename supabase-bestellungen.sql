-- ═══ Bestellung bis Rechnungsprüfung (2.30) ═════════════════════════════════
-- Bestellungen je Kalkulationsprojekt mit Lieferungen (Lieferscheine) und
-- geprüften Lieferantenrechnungen. Freigegebene Rechnungen bleiben unverändert
-- (Prüfnachweis) und gehen als Eingangsrechnung in die Finanzen.
-- Belege (Lieferschein-Fotos, Rechnungen) im privaten Bucket „kalk-belege“
-- unter <firma>/<projekt>/<bestellung>/<datei>. Setzt supabase-kalkulation-v2.sql
-- voraus. Mehrfach ausführbar.

create table if not exists kalk_bestellungen (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  vergabe_id       uuid references kalk_vergaben(id) on delete set null,
  nummer           int,
  titel            text not null default '',
  lieferant        jsonb not null default '{}'::jsonb,
  bestellt_am      date,
  liefertermin     date,
  lieferadresse    text default '',
  bemerkung        text default '',
  nachlass         numeric(6,3) not null default 0,
  skonto           numeric(6,3) not null default 0,
  storniert        boolean not null default false,
  positionen       jsonb not null default '[]'::jsonb,
  lieferungen      jsonb not null default '[]'::jsonb,
  rechnungen       jsonb not null default '[]'::jsonb,
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (kalk_projekt_id, nummer)
);
create index if not exists kalk_bestellungen_projekt on kalk_bestellungen(kalk_projekt_id);

drop trigger if exists kalk_bestellungen_protokoll on kalk_bestellungen;
create trigger kalk_bestellungen_protokoll after insert or update or delete on kalk_bestellungen
  for each row execute function kalk_protokollieren();
drop trigger if exists kalk_bestellungen_updated on kalk_bestellungen;
create trigger kalk_bestellungen_updated before update on kalk_bestellungen
  for each row execute function update_updated_at();

-- Vergabe gehört zum Projekt; freigegebene Rechnungen und Lieferungen einer
-- abgerechneten Bestellung bleiben, wie sie sind; bestellt wird nur einmal
create or replace function kalk_bestellung_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
declare alt_frei jsonb;
begin
  if new.vergabe_id is not null and not exists (select 1 from kalk_vergaben where id = new.vergabe_id and kalk_projekt_id = new.kalk_projekt_id) then
    raise exception 'Die Vergabe gehört nicht zu diesem Projekt';
  end if;
  if jsonb_typeof(new.positionen) <> 'array' or jsonb_typeof(new.lieferungen) <> 'array' or jsonb_typeof(new.rechnungen) <> 'array' then
    raise exception 'Bestellung ungültig';
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(r), '[]'::jsonb) into alt_frei from jsonb_array_elements(old.rechnungen) r where r->>'status' = 'freigegeben';
    if not (new.rechnungen @> alt_frei) then
      raise exception 'Freigegebene Rechnungen lassen sich nicht mehr ändern';
    end if;
    if old.bestellt_am is not null and (new.positionen is distinct from old.positionen) and jsonb_array_length(old.rechnungen) > 0 then
      raise exception 'Nach der ersten Rechnung lassen sich die Bestellpositionen nicht mehr ändern; bitte eine Nachbestellung anlegen';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists kalk_bestellungen_pruefen on kalk_bestellungen;
create trigger kalk_bestellungen_pruefen before insert or update on kalk_bestellungen
  for each row execute function kalk_bestellung_pruefen();

-- Löschen nur, solange nichts bestellt ist
create or replace function kalk_bestellung_loeschen_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.bestellt_am is not null then raise exception 'Eine verschickte Bestellung bleibt für den Nachweis erhalten; bitte stornieren'; end if;
  return old;
end $$;
drop trigger if exists kalk_bestellungen_loeschen on kalk_bestellungen;
create trigger kalk_bestellungen_loeschen before delete on kalk_bestellungen
  for each row execute function kalk_bestellung_loeschen_pruefen();

alter table kalk_bestellungen enable row level security;
drop policy if exists kalk_bestellungen_lesen on kalk_bestellungen;
create policy kalk_bestellungen_lesen on kalk_bestellungen for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);
drop policy if exists kalk_bestellungen_schreiben on kalk_bestellungen;
create policy kalk_bestellungen_schreiben on kalk_bestellungen for all
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);
grant select, insert, update, delete on kalk_bestellungen to authenticated;

-- ── Belege ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('kalk-belege', 'kalk-belege', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- Recht am Projekt aus dem Pfad <firma>/<projekt>/… (auch in supabase-plaene.sql)
create or replace function kalk_planpfad_recht(p_name text)
returns int language plpgsql stable security definer set search_path = public as $$
declare teile text[] := string_to_array(p_name, '/'); projekt uuid;
begin
  if array_length(teile, 1) < 4 or teile[1] <> eigene_firma_id()::text then return 0; end if;
  begin projekt := teile[2]::uuid; exception when others then return 0; end;
  return kalk_projekt_recht(projekt);
end $$;
grant execute on function kalk_planpfad_recht(text) to authenticated;

drop policy if exists kalk_belege_lesen on storage.objects;
create policy kalk_belege_lesen on storage.objects for select to authenticated
  using (bucket_id = 'kalk-belege' and kalk_planpfad_recht(name) >= 1);
drop policy if exists kalk_belege_hochladen on storage.objects;
create policy kalk_belege_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'kalk-belege' and kalk_planpfad_recht(name) >= 2);

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
