-- Polaris 2.49: Eigene Checklisten und Formulare
--
-- Vorlagen baut das Büro (Geschäftsführung, Bauleitung, Admin), ausgefüllt
-- wird am Handy, auch ohne Netz. Eine ausgefüllte Checkliste speichert eine
-- Kopie der Felder, damit spätere Änderungen an der Vorlage sie nicht
-- verändern. Nach dem Abschließen sind die Antworten gesperrt.
--
-- Felder (jsonb-Array), je Feld: { id, typ, label, pflicht, optionen[], einheit,
-- hinweis, mangel_bei_nein }. Typen: ueberschrift, janein, auswahl, zahl,
-- text, foto, unterschrift, datum.
--
-- Mehrfach ausführbar.

create table if not exists checklisten_vorlagen (
  id           bigint generated always as identity primary key,
  firma_id     int not null references firmen(id) on delete cascade default eigene_firma_id(),
  name         text not null,
  beschreibung text not null default '',
  gewerk       text not null default '',
  felder       jsonb not null default '[]'::jsonb,
  rollen       text[] not null default array['geschaeftsfuehrer','bauleiter','polier','vorarbeiter','facharbeiter'],
  quelle       text not null default 'eigen',      -- eigen | polaris | ki
  aktiv        boolean not null default true,
  erstellt_von uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists checklisten (
  id                bigint generated always as identity primary key,
  firma_id          int not null references firmen(id) on delete cascade default eigene_firma_id(),
  projekt_id        bigint not null references projekte(id) on delete cascade,
  vorlage_id        bigint references checklisten_vorlagen(id) on delete set null,
  vorlage_name      text not null default '',
  felder            jsonb not null default '[]'::jsonb,
  antworten         jsonb not null default '{}'::jsonb,
  abschnitt         text not null default '',
  status            text not null default 'entwurf' check (status in ('entwurf', 'abgeschlossen')),
  ausgefuellt_von   uuid default auth.uid(),
  ausgefuellt_name  text not null default '',
  abgeschlossen_am  timestamptz,
  maengel           jsonb not null default '[]'::jsonb,   -- IDs der daraus angelegten Mängel
  client_id         uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists checklisten_client_id_key on checklisten (client_id);
create index if not exists checklisten_projekt on checklisten (projekt_id, created_at desc);

alter table checklisten_vorlagen enable row level security;
alter table checklisten enable row level security;

-- Vorlagen: lesen alle der Firma, pflegen Geschäftsführung, Bauleitung, Admin
drop policy if exists checklisten_vorlagen_lesen on checklisten_vorlagen;
create policy checklisten_vorlagen_lesen on checklisten_vorlagen for select to authenticated
  using (firma_id = eigene_firma_id());
drop policy if exists checklisten_vorlagen_pflegen on checklisten_vorlagen;
create policy checklisten_vorlagen_pflegen on checklisten_vorlagen for all to authenticated
  using (firma_id = eigene_firma_id() and (baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter') or eigene_rolle() = 'administrator'))
  with check (firma_id = eigene_firma_id() and (baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter') or eigene_rolle() = 'administrator'));

-- Ausgefüllte Checklisten: sichtbar und anlegbar für alle, die die Baustelle
-- sehen; ändern darf die ausfüllende Person sowie Geschäftsführung,
-- Bauleitung und Polier; löschen nur Entwürfe
drop policy if exists checklisten_lesen on checklisten;
create policy checklisten_lesen on checklisten for select to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id));
drop policy if exists checklisten_anlegen on checklisten;
create policy checklisten_anlegen on checklisten for insert to authenticated
  with check (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id));
drop policy if exists checklisten_aendern on checklisten;
create policy checklisten_aendern on checklisten for update to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id)
    and (ausgefuellt_von = auth.uid() or baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter', 'polier')))
  with check (firma_id = eigene_firma_id());
drop policy if exists checklisten_loeschen on checklisten;
create policy checklisten_loeschen on checklisten for delete to authenticated
  using (firma_id = eigene_firma_id() and status = 'entwurf'
    and (ausgefuellt_von = auth.uid() or baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter', 'polier')));

-- Abgeschlossen ist abgeschlossen: Antworten, Felder und Abschnitt bleiben
-- (nur die Liste der daraus angelegten Mängel darf noch nachgetragen werden)
create or replace function checklisten_schuetzen()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if old.status = 'abgeschlossen' and (new.antworten is distinct from old.antworten or new.felder is distinct from old.felder
     or new.abschnitt is distinct from old.abschnitt or new.status is distinct from old.status
     or new.projekt_id is distinct from old.projekt_id) then
    raise exception 'Abgeschlossene Checklisten lassen sich nicht mehr ändern';
  end if;
  if new.status = 'abgeschlossen' and old.status = 'entwurf' and new.abgeschlossen_am is null then
    new.abgeschlossen_am := now();
  end if;
  return new;
end $$;
drop trigger if exists checklisten_schuetzen on checklisten;
create trigger checklisten_schuetzen before update on checklisten
  for each row execute function checklisten_schuetzen();

create or replace function checklisten_vorlagen_stempel()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists checklisten_vorlagen_stempel on checklisten_vorlagen;
create trigger checklisten_vorlagen_stempel before update on checklisten_vorlagen
  for each row execute function checklisten_vorlagen_stempel();

grant select, insert, update, delete on checklisten_vorlagen, checklisten to authenticated;

notify pgrst, 'reload schema';
