-- ═══ Schriftverkehr nach VOB (2.33) ═════════════════════════════════════════
-- Ein- und Ausgangsbuch je Kalkulationsprojekt: Bedenken, Behinderung,
-- Mehrkosten, Abnahmeverlangen, Nachfristen, Vorbehalt und eingehende
-- Schreiben des Auftraggebers mit ihren Fristen.
-- Versendete Schreiben bleiben unverändert (Nachweis), nichts außer Entwürfen
-- wird gelöscht, Nummern laufen je Projekt durch. Anlagen (Scans der
-- Eingänge, Rückscheine) liegen im Bucket „kalk-belege“ unter
-- <firma>/<projekt>/<schreiben>/<datei>; die Regeln dafür stehen in
-- supabase-bestellungen.sql. Setzt supabase-kalkulation-v2.sql voraus.
-- Mehrfach ausführbar.

create table if not exists kalk_schriftverkehr (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  nummer           int,
  richtung         text not null check (richtung in ('aus', 'ein')),
  art              text not null,
  status           text not null default 'entwurf' check (status in ('entwurf', 'versendet', 'eingegangen', 'erledigt', 'storniert')),
  datum            date not null default current_date,
  betreff          text not null default '',
  partner          jsonb not null default '{}'::jsonb,
  felder           jsonb not null default '{}'::jsonb,
  text             text not null default '',
  versand          jsonb not null default '{}'::jsonb,
  frist            date,
  frist_manuell    boolean not null default false,
  frist_wer        text check (frist_wer is null or frist_wer in ('wir', 'ag')),
  bezug_id         uuid references kalk_schriftverkehr(id) on delete set null,
  nachtrag_id      uuid references kalk_nachtraege(id) on delete set null,
  anlagen          jsonb not null default '[]'::jsonb,
  erledigung       text default '',
  erledigt_am      date,
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (kalk_projekt_id, nummer)
);
create index if not exists kalk_schriftverkehr_projekt on kalk_schriftverkehr(kalk_projekt_id);
create index if not exists kalk_schriftverkehr_offen on kalk_schriftverkehr(firma_id) where status not in ('erledigt', 'storniert');

drop trigger if exists kalk_schriftverkehr_protokoll on kalk_schriftverkehr;
create trigger kalk_schriftverkehr_protokoll after insert or update or delete on kalk_schriftverkehr
  for each row execute function kalk_protokollieren();
drop trigger if exists kalk_schriftverkehr_updated on kalk_schriftverkehr;
create trigger kalk_schriftverkehr_updated before update on kalk_schriftverkehr
  for each row execute function update_updated_at();

create or replace function kalk_schreiben_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.richtung = 'ein' and new.status = 'entwurf' then raise exception 'Schreiben ungültig'; end if;
  if jsonb_typeof(new.anlagen) <> 'array' or jsonb_typeof(new.felder) <> 'object' or jsonb_typeof(new.versand) <> 'object' then
    raise exception 'Schreiben ungültig';
  end if;
  if new.bezug_id is not null and not exists (select 1 from kalk_schriftverkehr where id = new.bezug_id and kalk_projekt_id = new.kalk_projekt_id) then
    raise exception 'Das Bezugsschreiben gehört nicht zu diesem Projekt';
  end if;
  if new.nachtrag_id is not null and not exists (select 1 from kalk_nachtraege where id = new.nachtrag_id and kalk_projekt_id = new.kalk_projekt_id) then
    raise exception 'Der Nachtrag gehört nicht zu diesem Projekt';
  end if;
  if new.richtung = 'aus' and new.status not in ('entwurf', 'storniert') then
    if coalesce(new.versand->>'am', '') = '' or coalesce(new.versand->>'art', '') = '' then
      raise exception 'Bitte Versandart und Versanddatum angeben';
    end if;
    if btrim(new.text) = '' then raise exception 'Das Schreiben hat keinen Text'; end if;
  end if;

  if tg_op = 'INSERT' then
    if new.nummer is null then
      perform pg_advisory_xact_lock(hashtext('kalk_schriftverkehr:' || new.kalk_projekt_id::text));
      select coalesce(max(nummer), 0) + 1 into new.nummer from kalk_schriftverkehr where kalk_projekt_id = new.kalk_projekt_id;
    end if;
    return new;
  end if;

  if new.kalk_projekt_id <> old.kalk_projekt_id or new.firma_id <> old.firma_id or new.nummer is distinct from old.nummer then
    raise exception 'Schreiben lassen sich nicht umnummerieren oder verschieben';
  end if;
  if old.status = 'storniert' and (
       (to_jsonb(new) - array['notiz', 'updated_at']) is distinct from (to_jsonb(old) - array['notiz', 'updated_at'])) then
    raise exception 'Ein storniertes Schreiben lässt sich nicht mehr ändern';
  end if;
  if old.richtung = 'aus' and old.status <> 'entwurf' then
    if new.status = 'entwurf' then raise exception 'Ein versendetes Schreiben lässt sich nicht zurück in den Entwurf holen'; end if;
    if new.art is distinct from old.art or new.richtung is distinct from old.richtung or new.betreff is distinct from old.betreff
       or new.text is distinct from old.text or new.felder is distinct from old.felder or new.partner is distinct from old.partner
       or new.datum is distinct from old.datum or new.bezug_id is distinct from old.bezug_id
       or (new.versand->>'am') is distinct from (old.versand->>'am') or (new.versand->>'art') is distinct from (old.versand->>'art') then
      raise exception 'Versendete Schreiben bleiben unverändert; für Ergänzungen ein neues Schreiben anlegen';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists kalk_schriftverkehr_pruefen on kalk_schriftverkehr;
create trigger kalk_schriftverkehr_pruefen before insert or update on kalk_schriftverkehr
  for each row execute function kalk_schreiben_pruefen();

create or replace function kalk_schreiben_loeschen_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'entwurf' then
    raise exception 'Versendete und eingegangene Schreiben bleiben im Schriftverkehr; bitte stornieren';
  end if;
  return old;
end $$;
drop trigger if exists kalk_schriftverkehr_loeschen on kalk_schriftverkehr;
create trigger kalk_schriftverkehr_loeschen before delete on kalk_schriftverkehr
  for each row execute function kalk_schreiben_loeschen_pruefen();

alter table kalk_schriftverkehr enable row level security;
drop policy if exists kalk_schriftverkehr_lesen on kalk_schriftverkehr;
create policy kalk_schriftverkehr_lesen on kalk_schriftverkehr for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);
drop policy if exists kalk_schriftverkehr_schreiben on kalk_schriftverkehr;
create policy kalk_schriftverkehr_schreiben on kalk_schriftverkehr for all
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);
grant select, insert, update, delete on kalk_schriftverkehr to authenticated;

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
