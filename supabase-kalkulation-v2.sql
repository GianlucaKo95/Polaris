-- ═══════════════════════════════════════════════════════════════════════════
-- Polaris Kalkulation · Phase 1 · Datenmodell
-- ═══════════════════════════════════════════════════════════════════════════
-- Eigener Bereich für Kalkulation, AVA, Abrechnung und Controlling. Läuft
-- neben der bisherigen Angebotserstellung (Tabelle angebote bleibt unberührt
-- und lesbar). Mehrfach ausführbar.
--
-- Voraussetzungen: supabase-saas.sql (firmen, eigene_firma_id) und
-- supabase-auth-rollen.sql (profile, eigene_rolle) sind eingespielt.
--
-- Tabellen
--   gesellschaften   Gesellschaften und Niederlassungen einer Firma
--   kalk_rechte      Rechte je Nutzer und Gesellschaft (optional)
--   kalk_projekte    ein Kalkulationsprojekt je Bauvorhaben
--   kalk_staende     Versionen: Angebot, Verhandlung, Auftrag, Arbeitskalk., Nachtrag
--   lv_knoten        LV-Baum: Titel, Positionen, Hinweise
--   kalk_ansaetze    Ansatzzeilen je Position (wird ab Phase 2 genutzt)
--   kalk_protokoll   jede Änderung mit Nutzer und Zeit, nur lesbar
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ─── Gesellschaften ────────────────────────────────────────────────────────
create table if not exists gesellschaften (
  id          uuid primary key default gen_random_uuid(),
  firma_id    int not null references firmen(id) on delete cascade,
  parent_id   uuid references gesellschaften(id) on delete cascade,  -- gesetzt = Niederlassung
  name        text not null,
  kuerzel     text default '',
  aktiv       boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists gesellschaften_firma on gesellschaften(firma_id);
-- KI-Funktionen je Gesellschaft abschaltbar (Phase 3)
alter table gesellschaften add column if not exists ki_aktiv boolean not null default true;

-- Jede Firma bekommt eine Hauptgesellschaft; kleine Firmen merken davon nichts.
insert into gesellschaften (firma_id, name)
select f.id, coalesce(nullif(f.name, ''), 'Hauptgesellschaft') from firmen f
where not exists (select 1 from gesellschaften g where g.firma_id = f.id);

-- ─── Rechte ────────────────────────────────────────────────────────────────
-- Stufen: 1 lesen · 2 kalkulieren · 3 freigeben · 4 verwalten.
-- Hat ein Nutzer keinen Eintrag, gilt seine Polaris-Rolle (kalk_recht unten).
create table if not exists kalk_rechte (
  id              uuid primary key default gen_random_uuid(),
  firma_id        int not null references firmen(id) on delete cascade,
  profil_id       uuid not null references profile(id) on delete cascade,
  gesellschaft_id uuid references gesellschaften(id) on delete cascade,  -- null = alle Gesellschaften
  stufe           int not null check (stufe between 1 and 4),
  unique (profil_id, gesellschaft_id)
);

create or replace function kalk_recht(p_gesellschaft uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  explizit int;
  hat_eintrag boolean;
  eltern uuid;
begin
  select parent_id into eltern from gesellschaften where id = p_gesellschaft;
  select exists (select 1 from kalk_rechte where profil_id = auth.uid()) into hat_eintrag;
  if hat_eintrag then
    select max(stufe) into explizit from kalk_rechte
    where profil_id = auth.uid() and firma_id = eigene_firma_id()
      and (gesellschaft_id is null or gesellschaft_id = p_gesellschaft or gesellschaft_id = eltern);
    return coalesce(explizit, 0);
  end if;
  return case eigene_rolle()::text
    when 'administrator' then 4
    when 'geschaeftsfuehrer' then 4
    when 'bauleiter' then 3
    when 'polier' then 1
    else 0 end;
end $$;

-- ─── Kalkulationsprojekte ──────────────────────────────────────────────────
create table if not exists kalk_projekte (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  gesellschaft_id  uuid not null references gesellschaften(id),
  projekt_id       bigint references projekte(id) on delete set null,   -- Baustelle in Polaris, sobald es eine gibt
  nummer           text default '',
  name             text not null,
  auftraggeber     text default '',
  ort              text default '',
  status           text not null default 'anfrage'
                   check (status in ('anfrage','in_bearbeitung','abgegeben','auftrag','verloren','abgerechnet','archiviert')),
  abgabe_am        date,
  verantwortlich   uuid references profile(id) on delete set null,
  notiz            text default '',
  aktueller_stand  uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid()
);
create index if not exists kalk_projekte_firma on kalk_projekte(firma_id, status);
create unique index if not exists kalk_projekte_projekt on kalk_projekte(firma_id, projekt_id) where projekt_id is not null;

-- ─── Stände ────────────────────────────────────────────────────────────────
create table if not exists kalk_staende (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  art              text not null default 'angebot'
                   check (art in ('angebot','verhandlung','auftrag','arbeitskalkulation','nachtrag')),
  nummer           int not null default 1,
  bezeichnung      text default '',
  basis_id         uuid references kalk_staende(id) on delete set null,  -- aus welchem Stand kopiert
  gesperrt         boolean not null default false,
  gesperrt_am      timestamptz,
  gesperrt_von     uuid,
  freigabe_status  text not null default 'offen' check (freigabe_status in ('offen','angefragt','freigegeben','abgelehnt')),
  freigabe_von     uuid,
  freigabe_am      timestamptz,
  nachlass         numeric(6,3) not null default 0,   -- Nachlass auf die Netto-Summe in %
  mwst             numeric(5,2) not null default 19,
  zuschlaege       jsonb not null default '{}'::jsonb, -- Zuschlagsmodell, Mittellohn (siehe lib/kalk/rechenkern.js)
  altes_angebot_id text,                  -- Herkunft bei Migration aus angebote (id als Text: bigint oder uuid)
  summe_netto      numeric(16,2),         -- beim Sperren eingefroren (vor Nachlass)
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid()
);
create index if not exists kalk_staende_projekt on kalk_staende(kalk_projekt_id);
alter table kalk_staende add column if not exists zuschlaege jsonb not null default '{}'::jsonb;
create unique index if not exists kalk_staende_altes_angebot on kalk_staende(firma_id, altes_angebot_id) where altes_angebot_id is not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kalk_projekte_aktueller_stand_fk') then
    alter table kalk_projekte add constraint kalk_projekte_aktueller_stand_fk
      foreign key (aktueller_stand) references kalk_staende(id) on delete set null;
  end if;
end $$;

-- ─── LV-Knoten ─────────────────────────────────────────────────────────────
create table if not exists lv_knoten (
  id          uuid primary key default gen_random_uuid(),
  firma_id    int not null references firmen(id) on delete cascade,
  stand_id    uuid not null references kalk_staende(id) on delete cascade,
  parent_id   uuid references lv_knoten(id) on delete cascade,
  sort        double precision not null default 0,
  typ         text not null check (typ in ('titel','position','hinweis')),
  oz          text default '',
  art         text not null default 'normal' check (art in ('normal','zulage','bedarf_mit','bedarf','alternativ','pauschal')),
  kurztext    text default '',
  langtext    text default '',
  menge       numeric(16,3) not null default 0,
  einheit     text default '',
  ep          numeric(15,3) not null default 0,
  rabatt      numeric(6,3) not null default 0,
  stlk        text,
  extra       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
create index if not exists lv_knoten_stand on lv_knoten(stand_id, parent_id, sort);

-- ─── Ansätze (Phase 2) ─────────────────────────────────────────────────────
create table if not exists kalk_ansaetze (
  id           uuid primary key default gen_random_uuid(),
  firma_id     int not null references firmen(id) on delete cascade,
  stand_id     uuid not null references kalk_staende(id) on delete cascade,
  knoten_id    uuid not null references lv_knoten(id) on delete cascade,
  sort         double precision not null default 0,
  kostenart    text not null check (kostenart in ('lohn','material','geraet','fremd','sonstiges')),
  ressource_id text,                       -- Kalkulationspreis aus den Stammdaten ("ml" = Mittellohn des Stands)
  bezeichnung  text default '',
  einheit      text default '',
  menge_je_me  numeric(16,6) not null default 0,
  faktor       numeric(12,6) not null default 1,
  preis        numeric(14,4) not null default 0,
  formel       text,
  kommentar    text default '',
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid()
);
create index if not exists kalk_ansaetze_knoten on kalk_ansaetze(knoten_id, sort);
create index if not exists kalk_ansaetze_stand on kalk_ansaetze(stand_id);

-- ─── Summen je Stand ───────────────────────────────────────────────────────
-- Dieselbe Regel wie lib/kalk/lvBaum.js und GAEB: UP = EP × (1 − Rabatt) auf Cent,
-- GP = Menge × UP auf Cent,
-- Bedarf ohne GB und Alternativen nicht in der Summe.
create or replace view kalk_stand_summen with (security_invoker = true) as
select stand_id,
       count(*) filter (where typ = 'position')                                 as positionen,
       coalesce(sum(round(menge * case when rabatt = 0 then ep else round(ep * (1 - rabatt / 100), 2) end, 2))
         filter (where typ = 'position' and art not in ('bedarf','alternativ')), 0) as netto
from lv_knoten group by stand_id;

-- ─── Gesperrte Stände sind unveränderlich ──────────────────────────────────
create or replace function kalk_stand_offen_pruefen()
returns trigger language plpgsql as $$
declare sid uuid; zu boolean;
begin
  sid := coalesce(new.stand_id, old.stand_id);
  if tg_op = 'UPDATE' and old.stand_id <> new.stand_id then
    raise exception 'Knoten kann nicht in einen anderen Stand verschoben werden';
  end if;
  select gesperrt into zu from kalk_staende where id = sid;
  if zu then raise exception 'Der Stand ist gesperrt. Für Änderungen einen neuen Stand anlegen.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists lv_knoten_offen on lv_knoten;
create trigger lv_knoten_offen before insert or update or delete on lv_knoten
  for each row execute function kalk_stand_offen_pruefen();
drop trigger if exists kalk_ansaetze_offen on kalk_ansaetze;
create trigger kalk_ansaetze_offen before insert or update or delete on kalk_ansaetze
  for each row execute function kalk_stand_offen_pruefen();

create or replace function kalk_stand_sperre_pruefen()
returns trigger language plpgsql as $$
begin
  if old.gesperrt and not new.gesperrt then
    raise exception 'Ein gesperrter Stand bleibt gesperrt';
  end if;
  if old.gesperrt and (new.kalk_projekt_id <> old.kalk_projekt_id or new.art <> old.art or new.nummer <> old.nummer
                       or new.summe_netto is distinct from old.summe_netto
                       or new.nachlass <> old.nachlass or new.mwst <> old.mwst
                       or new.zuschlaege is distinct from old.zuschlaege) then
    raise exception 'Ein gesperrter Stand bleibt unverändert';
  end if;
  if new.gesperrt and not old.gesperrt then
    new.gesperrt_am := now();
    new.gesperrt_von := auth.uid();
    select netto into new.summe_netto from kalk_stand_summen where stand_id = new.id;
    new.summe_netto := coalesce(new.summe_netto, 0);
  end if;
  return new;
end $$;
drop trigger if exists kalk_staende_sperre on kalk_staende;
create trigger kalk_staende_sperre before update on kalk_staende
  for each row execute function kalk_stand_sperre_pruefen();

-- Gesperrte Stände lassen sich nicht löschen (Urkalkulation bleibt beweisbar)
create or replace function kalk_stand_loeschen_pruefen()
returns trigger language plpgsql as $$
begin
  if old.gesperrt and pg_trigger_depth() = 1 then
    raise exception 'Ein gesperrter Stand kann nicht gelöscht werden';
  end if;
  return old;
end $$;
drop trigger if exists kalk_staende_loeschen on kalk_staende;
create trigger kalk_staende_loeschen before delete on kalk_staende
  for each row execute function kalk_stand_loeschen_pruefen();

-- ─── Protokoll ─────────────────────────────────────────────────────────────
create table if not exists kalk_protokoll (
  id            bigserial primary key,
  firma_id      int not null,
  tabelle       text not null,
  datensatz_id  uuid not null,
  kalk_projekt_id uuid,
  stand_id      uuid,
  aktion        text not null check (aktion in ('anlegen','aendern','loeschen')),
  aenderung     jsonb not null default '{}'::jsonb,   -- { feld: [alt, neu] }
  user_id       uuid,
  zeit          timestamptz not null default now()
);
create index if not exists kalk_protokoll_projekt on kalk_protokoll(kalk_projekt_id, zeit desc);
create index if not exists kalk_protokoll_datensatz on kalk_protokoll(datensatz_id, zeit desc);

create or replace function kalk_protokollieren()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  alt jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  neu jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  diff jsonb := '{}'::jsonb;
  k text;
  zeile jsonb := case when tg_op = 'DELETE' then alt else neu end;
  projekt uuid;
  stand uuid;
begin
  -- Massenkopie eines Stands: ein Eintrag für den Stand statt 20.000 für die Knoten
  if tg_table_name in ('lv_knoten','kalk_ansaetze') and current_setting('kalk.massenkopie', true) = 'an' then
    return null;
  end if;
  for k in select jsonb_object_keys(alt || neu) loop
    if k in ('updated_at','updated_by','created_at','created_by') then continue; end if;
    if (alt -> k) is distinct from (neu -> k) then
      diff := diff || jsonb_build_object(k, jsonb_build_array(alt -> k, neu -> k));
    end if;
  end loop;
  if tg_op = 'UPDATE' and diff = '{}'::jsonb then return null; end if;

  if tg_table_name = 'kalk_projekte' then
    projekt := (zeile ->> 'id')::uuid;
  elsif tg_table_name = 'kalk_staende' then
    projekt := (zeile ->> 'kalk_projekt_id')::uuid; stand := (zeile ->> 'id')::uuid;
  elsif zeile ? 'kalk_projekt_id' then
    projekt := (zeile ->> 'kalk_projekt_id')::uuid; stand := (zeile ->> 'stand_id')::uuid;
  else
    stand := (zeile ->> 'stand_id')::uuid;
    select kalk_projekt_id into projekt from kalk_staende where id = stand;
  end if;

  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values ((zeile ->> 'firma_id')::int, tg_table_name, (zeile ->> 'id')::uuid, projekt, stand,
          case tg_op when 'INSERT' then 'anlegen' when 'UPDATE' then 'aendern' else 'loeschen' end,
          case when tg_op = 'UPDATE' then diff else jsonb_build_object('kurz', coalesce(zeile ->> 'kurztext', zeile ->> 'name', zeile ->> 'bezeichnung', zeile ->> 'titel', '')) end,
          auth.uid());
  return null;
end $$;

drop trigger if exists kalk_projekte_protokoll on kalk_projekte;
create trigger kalk_projekte_protokoll after insert or update or delete on kalk_projekte
  for each row execute function kalk_protokollieren();
drop trigger if exists kalk_staende_protokoll on kalk_staende;
create trigger kalk_staende_protokoll after insert or update or delete on kalk_staende
  for each row execute function kalk_protokollieren();
drop trigger if exists lv_knoten_protokoll on lv_knoten;
create trigger lv_knoten_protokoll after insert or update or delete on lv_knoten
  for each row execute function kalk_protokollieren();
drop trigger if exists kalk_ansaetze_protokoll on kalk_ansaetze;
create trigger kalk_ansaetze_protokoll after insert or update or delete on kalk_ansaetze
  for each row execute function kalk_protokollieren();

-- updated_at an Projekten
drop trigger if exists kalk_projekte_updated on kalk_projekte;
create trigger kalk_projekte_updated before update on kalk_projekte
  for each row execute function update_updated_at();

-- ─── Row Level Security ────────────────────────────────────────────────────
alter table gesellschaften enable row level security;
alter table kalk_rechte    enable row level security;
alter table kalk_projekte  enable row level security;
alter table kalk_staende   enable row level security;
alter table lv_knoten      enable row level security;
alter table kalk_ansaetze  enable row level security;
alter table kalk_protokoll enable row level security;

drop policy if exists gesellschaften_lesen on gesellschaften;
create policy gesellschaften_lesen on gesellschaften for select using (firma_id = eigene_firma_id());
drop policy if exists gesellschaften_verwalten on gesellschaften;
create policy gesellschaften_verwalten on gesellschaften for all
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));

drop policy if exists kalk_rechte_lesen on kalk_rechte;
create policy kalk_rechte_lesen on kalk_rechte for select using (firma_id = eigene_firma_id());
drop policy if exists kalk_rechte_verwalten on kalk_rechte;
create policy kalk_rechte_verwalten on kalk_rechte for all
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));

drop policy if exists kalk_projekte_lesen on kalk_projekte;
create policy kalk_projekte_lesen on kalk_projekte for select
  using (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 1);
drop policy if exists kalk_projekte_schreiben on kalk_projekte;
create policy kalk_projekte_schreiben on kalk_projekte for insert
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_aendern on kalk_projekte;
create policy kalk_projekte_aendern on kalk_projekte for update
  using (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_loeschen on kalk_projekte;
create policy kalk_projekte_loeschen on kalk_projekte for delete
  using (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 4);

-- Stände, Knoten und Ansätze folgen den Rechten ihres Projekts
create or replace function kalk_projekt_recht(p_projekt uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select kalk_recht(gesellschaft_id) from kalk_projekte
                   where id = p_projekt and firma_id = eigene_firma_id()), 0);
$$;
create or replace function kalk_stand_recht(p_stand uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select kalk_projekt_recht(kalk_projekt_id) from kalk_staende where id = p_stand), 0);
$$;

drop policy if exists kalk_staende_lesen on kalk_staende;
create policy kalk_staende_lesen on kalk_staende for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);
drop policy if exists kalk_staende_schreiben on kalk_staende;
create policy kalk_staende_schreiben on kalk_staende for all
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);

-- Bei großen LVs wird die Rechteprüfung je Stand einmal ausgewertet (Unterabfrage)
drop policy if exists lv_knoten_lesen on lv_knoten;
create policy lv_knoten_lesen on lv_knoten for select
  using (firma_id = eigene_firma_id() and stand_id in (select id from kalk_staende));
drop policy if exists lv_knoten_schreiben on lv_knoten;
create policy lv_knoten_schreiben on lv_knoten for all
  using (firma_id = eigene_firma_id() and stand_id in (select s.id from kalk_staende s where kalk_projekt_recht(s.kalk_projekt_id) >= 2))
  with check (firma_id = eigene_firma_id() and stand_id in (select s.id from kalk_staende s where kalk_projekt_recht(s.kalk_projekt_id) >= 2));

drop policy if exists kalk_ansaetze_lesen on kalk_ansaetze;
create policy kalk_ansaetze_lesen on kalk_ansaetze for select
  using (firma_id = eigene_firma_id() and stand_id in (select id from kalk_staende));
drop policy if exists kalk_ansaetze_schreiben on kalk_ansaetze;
create policy kalk_ansaetze_schreiben on kalk_ansaetze for all
  using (firma_id = eigene_firma_id() and stand_id in (select s.id from kalk_staende s where kalk_projekt_recht(s.kalk_projekt_id) >= 2))
  with check (firma_id = eigene_firma_id() and stand_id in (select s.id from kalk_staende s where kalk_projekt_recht(s.kalk_projekt_id) >= 2));

-- Protokoll: nur lesen; geschrieben wird ausschließlich über den Trigger
drop policy if exists kalk_protokoll_lesen on kalk_protokoll;
create policy kalk_protokoll_lesen on kalk_protokoll for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);

grant select, insert, update, delete on gesellschaften, kalk_rechte, kalk_projekte, kalk_staende, lv_knoten, kalk_ansaetze to authenticated;
grant select on kalk_protokoll, kalk_stand_summen to authenticated;

-- ─── Neuer Stand als Kopie (eine Transaktion, auch bei 20.000 Positionen) ──
create or replace function kalk_stand_kopieren(p_basis uuid, p_art text, p_bezeichnung text default '')
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  b kalk_staende;
  v_neu uuid := gen_random_uuid();
  nr int;
begin
  select * into b from kalk_staende where id = p_basis;
  if not found then raise exception 'Stand nicht gefunden'; end if;
  perform set_config('kalk.massenkopie', 'an', true);
  select coalesce(max(nummer), 0) + 1 into nr from kalk_staende where kalk_projekt_id = b.kalk_projekt_id;
  insert into kalk_staende (id, firma_id, kalk_projekt_id, art, nummer, bezeichnung, basis_id, nachlass, mwst, zuschlaege)
  values (v_neu, b.firma_id, b.kalk_projekt_id, p_art, nr, coalesce(p_bezeichnung, ''), b.id, b.nachlass, b.mwst, b.zuschlaege);

  create temp table if not exists _kk_map (alt uuid primary key, neu uuid) on commit drop;
  delete from _kk_map;
  insert into _kk_map select id, gen_random_uuid() from lv_knoten where stand_id = b.id;
  insert into lv_knoten (id, firma_id, stand_id, parent_id, sort, typ, oz, art, kurztext, langtext, menge, einheit, ep, rabatt, stlk, extra)
  select m.neu, k.firma_id, v_neu, mp.neu, k.sort, k.typ, k.oz, k.art, k.kurztext, k.langtext, k.menge, k.einheit, k.ep, k.rabatt, k.stlk, k.extra
  from lv_knoten k join _kk_map m on m.alt = k.id left join _kk_map mp on mp.alt = k.parent_id
  where k.stand_id = b.id
  order by (k.parent_id is not null), k.sort;
  insert into kalk_ansaetze (firma_id, stand_id, knoten_id, sort, kostenart, ressource_id, bezeichnung, einheit, menge_je_me, faktor, preis, formel, kommentar)
  select a.firma_id, v_neu, m.neu, a.sort, a.kostenart, a.ressource_id, a.bezeichnung, a.einheit, a.menge_je_me, a.faktor, a.preis, a.formel, a.kommentar
  from kalk_ansaetze a join _kk_map m on m.alt = a.knoten_id where a.stand_id = b.id;

  perform set_config('kalk.massenkopie', 'aus', true);
  update kalk_projekte set aktueller_stand = v_neu where id = b.kalk_projekt_id;
  return v_neu;
end $$;
grant execute on function kalk_stand_kopieren(uuid, text, text) to authenticated;
grant execute on function kalk_recht(uuid), kalk_projekt_recht(uuid), kalk_stand_recht(uuid) to authenticated;

-- ─── Viele Knoten auf einmal (GAEB-Import, Migration) ───────────────────────
-- Ein Aufruf statt tausender Einzel-Inserts; ein Protokolleintrag für den Import.
-- p_knoten: [{ id, parent_id, sort, typ, oz, art, kurztext, langtext, menge, einheit, ep, rabatt, stlk, extra }]
create or replace function kalk_knoten_einfuegen(p_stand uuid, p_knoten jsonb, p_anlass text default 'import')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int;
  n int;
  projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  perform set_config('kalk.massenkopie', 'an', true);
  insert into lv_knoten (id, firma_id, stand_id, parent_id, sort, typ, oz, art, kurztext, langtext, menge, einheit, ep, rabatt, stlk, extra)
  select coalesce(r.id, gen_random_uuid()), f, p_stand, r.parent_id, coalesce(r.sort, 0), r.typ, coalesce(r.oz, ''), coalesce(r.art, 'normal'),
         coalesce(r.kurztext, ''), coalesce(r.langtext, ''), coalesce(r.menge, 0), coalesce(r.einheit, ''), coalesce(r.ep, 0),
         coalesce(r.rabatt, 0), r.stlk, coalesce(r.extra, '{}'::jsonb)
  from jsonb_to_recordset(p_knoten) as r(id uuid, parent_id uuid, sort double precision, typ text, oz text, art text, kurztext text,
       langtext text, menge numeric, einheit text, ep numeric, rabatt numeric, stlk text, extra jsonb);
  get diagnostics n = row_count;
  if exists (select 1 from lv_knoten k join lv_knoten p on p.id = k.parent_id
             where k.stand_id = p_stand and p.stand_id <> p_stand) then
    raise exception 'Ein Knoten verweist auf einen Titel außerhalb dieses Stands';
  end if;
  perform set_config('kalk.massenkopie', 'aus', true);
  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values (f, 'lv_knoten', p_stand, projekt, p_stand, 'anlegen', jsonb_build_object('kurz', p_anlass || ': ' || n || ' Zeilen'), auth.uid());
  return n;
end $$;
grant execute on function kalk_knoten_einfuegen(uuid, jsonb, text) to authenticated;

-- ─── Viele Ansätze auf einmal (Bausteine, Migration) ───────────────────────
-- p_ansaetze: [{ id, knoten_id, sort, kostenart, ressource_id, bezeichnung, einheit, menge_je_me, faktor, preis, formel, kommentar }]
create or replace function kalk_ansaetze_einfuegen(p_stand uuid, p_ansaetze jsonb, p_anlass text default 'import')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int;
  n int;
  projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  if exists (select 1 from jsonb_to_recordset(p_ansaetze) as r(knoten_id uuid)
             where not exists (select 1 from lv_knoten k where k.id = r.knoten_id and k.stand_id = p_stand)) then
    raise exception 'Ein Ansatz verweist auf eine Position außerhalb dieses Stands';
  end if;
  perform set_config('kalk.massenkopie', 'an', true);
  insert into kalk_ansaetze (id, firma_id, stand_id, knoten_id, sort, kostenart, ressource_id, bezeichnung, einheit, menge_je_me, faktor, preis, formel, kommentar)
  select coalesce(r.id, gen_random_uuid()), f, p_stand, r.knoten_id, coalesce(r.sort, 0), r.kostenart, r.ressource_id, coalesce(r.bezeichnung, ''),
         coalesce(r.einheit, ''), coalesce(r.menge_je_me, 0), coalesce(r.faktor, 1), coalesce(r.preis, 0), r.formel, coalesce(r.kommentar, '')
  from jsonb_to_recordset(p_ansaetze) as r(id uuid, knoten_id uuid, sort double precision, kostenart text, ressource_id text, bezeichnung text,
       einheit text, menge_je_me numeric, faktor numeric, preis numeric, formel text, kommentar text);
  get diagnostics n = row_count;
  perform set_config('kalk.massenkopie', 'aus', true);
  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values (f, 'kalk_ansaetze', p_stand, projekt, p_stand, 'anlegen', jsonb_build_object('kurz', p_anlass || ': ' || n || ' Ansätze'), auth.uid());
  return n;
end $$;
grant execute on function kalk_ansaetze_einfuegen(uuid, jsonb, text) to authenticated;

-- ─── Live-Zusammenarbeit ───────────────────────────────────────────────────
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table lv_knoten; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table kalk_staende; exception when duplicate_object then null; end;
  end if;
end $$;


-- ═══ Phase 4: AVA und Vergabe ══════════════════════════════════════════════
-- Ein Vergabepaket bündelt Positionen (NU) oder Ressourcen (Lieferant) eines Stands,
-- sammelt Bieterpreise, bildet den Preisspiegel und hält die Vergabe fest.
-- Zeilen und Bieter liegen als jsonb vor (Struktur: lib/kalk/vergabe.js).
-- Vergaben sind nicht an die Standsperre gebunden: vergeben wird nach dem Auftrag.
create table if not exists kalk_vergaben (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  stand_id         uuid references kalk_staende(id) on delete set null,
  nummer           int not null default 1,
  titel            text not null default '',
  art              text not null default 'nu' check (art in ('nu','lieferant')),
  status           text not null default 'entwurf' check (status in ('entwurf','angefragt','ausgewertet','vergeben','aufgehoben')),
  frist            date,
  zeilen           jsonb not null default '[]'::jsonb,
  bieter           jsonb not null default '[]'::jsonb,
  vergeben_an      text,                   -- Bieter-ID aus bieter
  vergeben_am      timestamptz,
  vergabe_summe    numeric(16,2),          -- Netto nach Nachlass, beim Vergeben eingefroren
  budget_summe     numeric(16,2),
  auftrag          jsonb not null default '{}'::jsonb,
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_vergaben_projekt on kalk_vergaben(kalk_projekt_id);

drop trigger if exists kalk_vergaben_protokoll on kalk_vergaben;
create trigger kalk_vergaben_protokoll after insert or update or delete on kalk_vergaben
  for each row execute function kalk_protokollieren();
drop trigger if exists kalk_vergaben_updated on kalk_vergaben;
create trigger kalk_vergaben_updated before update on kalk_vergaben
  for each row execute function update_updated_at();

-- Stand muss zum Projekt gehören
create or replace function kalk_vergabe_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stand_id is not null and not exists
     (select 1 from kalk_staende where id = new.stand_id and kalk_projekt_id = new.kalk_projekt_id) then
    raise exception 'Der Stand gehört nicht zu diesem Projekt';
  end if;
  if new.status = 'vergeben' and new.vergeben_an is null then
    raise exception 'Vergabe ohne Bieter';
  end if;
  return new;
end $$;
drop trigger if exists kalk_vergaben_pruefen on kalk_vergaben;
create trigger kalk_vergaben_pruefen before insert or update on kalk_vergaben
  for each row execute function kalk_vergabe_pruefen();

alter table kalk_vergaben enable row level security;
drop policy if exists kalk_vergaben_lesen on kalk_vergaben;
create policy kalk_vergaben_lesen on kalk_vergaben for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);
drop policy if exists kalk_vergaben_schreiben on kalk_vergaben;
create policy kalk_vergaben_schreiben on kalk_vergaben for all
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);
grant select, insert, update, delete on kalk_vergaben to authenticated;

-- ═══ Phase 5: Abrechnung ═══════════════════════════════════════════════════
-- Aufmaß je Position (REB-Rechenansätze), Nachträge als eigene Stände,
-- Abschlags- und Schlussrechnungen als eingefrorene Momentaufnahme,
-- Prüfung der NU-Rechnungen. Logik: lib/kalk/abrechnung.js.

-- Aufmaßzeilen: gehören zu einer Position eines Stands (Auftrag oder Nachtrag).
-- Unabhängig von der Standsperre: aufgemessen wird nach dem Auftrag.
create table if not exists kalk_aufmass (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  stand_id         uuid not null references kalk_staende(id) on delete cascade,
  knoten_id        uuid not null references lv_knoten(id) on delete cascade,
  blatt            text default '',           -- Aufmaßblatt
  ort              text default '',           -- Achse, Raum, Bauteil
  bezeichnung      text default '',
  formel           text default '',           -- Rechenansatz, z. B. 12,40*2,75
  menge            numeric(16,3) not null default 0,
  abzug            boolean not null default false,
  quelle           text not null default 'hand' check (quelle in ('hand','messung','plantext','foto','ki','import')),
  toleranz         numeric(5,3),
  datum            date not null default current_date,
  sort             double precision not null default 0,
  extra            jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_aufmass_stand on kalk_aufmass(stand_id, knoten_id);
create index if not exists kalk_aufmass_projekt on kalk_aufmass(kalk_projekt_id);

create table if not exists kalk_nachtraege (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  stand_id         uuid references kalk_staende(id) on delete set null,  -- LV des Nachtrags (Stand der Art nachtrag)
  nummer           int not null default 1,
  titel            text not null default '',
  grund            text not null default 'geaendert' check (grund in ('geaendert','zusaetzlich','menge','behinderung','stundenlohn','sonstig')),
  status           text not null default 'entwurf' check (status in ('entwurf','angemeldet','angeboten','beauftragt','teilweise','abgelehnt','zurueckgezogen')),
  begruendung      text default '',
  angemeldet_am    date,
  angeboten_am     date,
  beauftragt_am    date,
  betrag_angeboten numeric(16,2),
  betrag_beauftragt numeric(16,2),
  extra            jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_nachtraege_projekt on kalk_nachtraege(kalk_projekt_id);

create table if not exists kalk_rechnungen (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  nummer           text not null default '',
  art              text not null default 'abschlag' check (art in ('abschlag','teilschluss','schluss')),
  lfd_nr           int not null default 1,
  datum            date not null default current_date,
  leistung_von     date,
  leistung_bis     date,
  status           text not null default 'entwurf' check (status in ('entwurf','gestellt','bezahlt','storniert')),
  positionen       jsonb not null default '[]'::jsonb,  -- Momentaufnahme, siehe abrechnung.js
  summen           jsonb not null default '{}'::jsonb,  -- kumuliert, Nachlass, Einbehalt, bisher, netto, MwSt, brutto
  netto            numeric(16,2),            -- Betrag dieser Rechnung netto
  brutto           numeric(16,2),
  einbehalt_prozent numeric(5,2) not null default 0,
  mwst             numeric(5,2) not null default 19,
  steuerschuld_umkehr boolean not null default false,  -- § 13b UStG
  bezahlt_am       date,
  bezahlt_betrag   numeric(16,2),
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_rechnungen_projekt on kalk_rechnungen(kalk_projekt_id);
create unique index if not exists kalk_rechnungen_nummer on kalk_rechnungen(firma_id, nummer) where nummer <> '' and status <> 'storniert';

create table if not exists kalk_nu_rechnungen (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  vergabe_id       uuid references kalk_vergaben(id) on delete set null,
  nummer           text not null default '',  -- Rechnungsnummer des NU
  art              text not null default 'abschlag' check (art in ('abschlag','teilschluss','schluss')),
  datum            date,
  eingang          date not null default current_date,
  status           text not null default 'eingegangen' check (status in ('eingegangen','geprueft','freigegeben','bezahlt','zurueckgewiesen')),
  positionen       jsonb not null default '[]'::jsonb,  -- [{ key, menge, ep }] wie gefordert
  gefordert        numeric(16,2),            -- Betrag laut NU netto (diese Rechnung)
  geprueft         numeric(16,2),            -- nach Prüfung netto (diese Rechnung)
  pruefung         jsonb not null default '{}'::jsonb,  -- Befunde, Summen
  notiz            text default '',
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_nu_rechnungen_projekt on kalk_nu_rechnungen(kalk_projekt_id);

-- Prüfungen
create or replace function kalk_abrechnung_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'kalk_aufmass' then
    if not exists (select 1 from lv_knoten k join kalk_staende s on s.id = k.stand_id
                   where k.id = new.knoten_id and k.stand_id = new.stand_id and s.kalk_projekt_id = new.kalk_projekt_id) then
      raise exception 'Die Position gehört nicht zu diesem Stand oder Projekt';
    end if;
  elsif tg_table_name = 'kalk_nachtraege' then
    if new.stand_id is not null and not exists (select 1 from kalk_staende where id = new.stand_id and kalk_projekt_id = new.kalk_projekt_id) then
      raise exception 'Der Stand gehört nicht zu diesem Projekt';
    end if;
  elsif tg_table_name = 'kalk_rechnungen' then
    -- Gestellte Rechnungen sind unveränderlich; nur Zahlung, Status und Notiz dürfen sich ändern
    if tg_op = 'UPDATE' and old.status <> 'entwurf' then
      if (new.positionen, new.summen, new.netto, new.brutto, new.nummer, new.art, new.datum, new.einbehalt_prozent, new.mwst, new.steuerschuld_umkehr, new.leistung_bis)
         is distinct from (old.positionen, old.summen, old.netto, old.brutto, old.nummer, old.art, old.datum, old.einbehalt_prozent, old.mwst, old.steuerschuld_umkehr, old.leistung_bis) then
        raise exception 'Die Rechnung ist gestellt und kann nicht mehr geändert werden. Bei Fehlern stornieren und neu stellen.';
      end if;
      if new.status = 'entwurf' then raise exception 'Eine gestellte Rechnung kann nicht zurück in den Entwurf'; end if;
    end if;
  elsif tg_table_name = 'kalk_nu_rechnungen' then
    if new.vergabe_id is not null and not exists (select 1 from kalk_vergaben where id = new.vergabe_id and kalk_projekt_id = new.kalk_projekt_id) then
      raise exception 'Die Vergabe gehört nicht zu diesem Projekt';
    end if;
  end if;
  return new;
end $$;

create or replace function kalk_rechnung_loeschen_pruefen()
returns trigger language plpgsql as $$
begin
  if old.status <> 'entwurf' then raise exception 'Gestellte Rechnungen werden storniert, nicht gelöscht'; end if;
  return old;
end $$;

do $$
declare t text;
begin
  foreach t in array array['kalk_aufmass','kalk_nachtraege','kalk_rechnungen','kalk_nu_rechnungen'] loop
    execute format('drop trigger if exists %1$s_pruefen on %1$s', t);
    execute format('create trigger %1$s_pruefen before insert or update on %1$s for each row execute function kalk_abrechnung_pruefen()', t);
    execute format('drop trigger if exists %1$s_updated on %1$s', t);
    execute format('create trigger %1$s_updated before update on %1$s for each row execute function update_updated_at()', t);
    execute format('alter table %1$s enable row level security', t);
    execute format('drop policy if exists %1$s_lesen on %1$s', t);
    execute format('create policy %1$s_lesen on %1$s for select using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1)', t);
    execute format('drop policy if exists %1$s_schreiben on %1$s', t);
    execute format('create policy %1$s_schreiben on %1$s for all using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2) with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)', t);
    execute format('grant select, insert, update, delete on %1$s to authenticated', t);
  end loop;
  -- Protokoll: Nachträge, Rechnungen und NU-Rechnungen einzeln; Aufmaßzeilen sind zu viele
  foreach t in array array['kalk_nachtraege','kalk_rechnungen','kalk_nu_rechnungen'] loop
    execute format('drop trigger if exists %1$s_protokoll on %1$s', t);
    execute format('create trigger %1$s_protokoll after insert or update or delete on %1$s for each row execute function kalk_protokollieren()', t);
  end loop;
end $$;
drop trigger if exists kalk_rechnungen_loeschen on kalk_rechnungen;
create trigger kalk_rechnungen_loeschen before delete on kalk_rechnungen for each row execute function kalk_rechnung_loeschen_pruefen();

-- ═══ Phase 6: Controlling ══════════════════════════════════════════════════
-- Nachkalkulation als eigene Standart (Ist-Aufwandswerte für künftige Angebote),
-- Einstellungen der Prognose am Projekt, monatliche Leistungsmeldungen.
-- Logik: lib/kalk/controlling.js.
do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'kalk_staende'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%arbeitskalkulation%';
  if c is not null then execute format('alter table kalk_staende drop constraint %I', c); end if;
  alter table kalk_staende add constraint kalk_staende_art_check
    check (art in ('angebot','verhandlung','auftrag','arbeitskalkulation','nachtrag','nachkalkulation'));
end $$;

alter table kalk_projekte add column if not exists controlling jsonb not null default '{}'::jsonb;

create table if not exists kalk_leistungsmeldungen (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  monat            date not null,                  -- erster Tag des Monats
  status           text not null default 'entwurf' check (status in ('entwurf','gemeldet')),
  ist              jsonb not null default '{}'::jsonb,   -- Eingaben: Ist-Kosten je Kostenart, Stunden, Restkosten-Korrekturen
  werte            jsonb not null default '{}'::jsonb,   -- beim Melden eingefrorene Auswertung
  bemerkung        text default '',
  gemeldet_am      timestamptz,
  gemeldet_von     uuid,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (kalk_projekt_id, monat)
);

create or replace function kalk_meldung_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if extract(day from new.monat) <> 1 then raise exception 'Monat muss der Erste des Monats sein'; end if;
  if tg_op = 'UPDATE' and old.status = 'gemeldet' then
    if (new.ist, new.werte, new.monat, new.status) is distinct from (old.ist, old.werte, old.monat, old.status) then
      raise exception 'Die Leistungsmeldung ist gemeldet und unveränderlich';
    end if;
  end if;
  if new.status = 'gemeldet' and (tg_op = 'INSERT' or old.status <> 'gemeldet') then
    new.gemeldet_am := now(); new.gemeldet_von := auth.uid();
  end if;
  return new;
end $$;

create or replace function kalk_meldung_loeschen_pruefen()
returns trigger language plpgsql as $$
begin
  if old.status = 'gemeldet' then raise exception 'Gemeldete Leistungsmeldungen bleiben erhalten'; end if;
  return old;
end $$;

drop trigger if exists kalk_leistungsmeldungen_pruefen on kalk_leistungsmeldungen;
create trigger kalk_leistungsmeldungen_pruefen before insert or update on kalk_leistungsmeldungen for each row execute function kalk_meldung_pruefen();
drop trigger if exists kalk_leistungsmeldungen_loeschen on kalk_leistungsmeldungen;
create trigger kalk_leistungsmeldungen_loeschen before delete on kalk_leistungsmeldungen for each row execute function kalk_meldung_loeschen_pruefen();
drop trigger if exists kalk_leistungsmeldungen_updated on kalk_leistungsmeldungen;
create trigger kalk_leistungsmeldungen_updated before update on kalk_leistungsmeldungen for each row execute function update_updated_at();
drop trigger if exists kalk_leistungsmeldungen_protokoll on kalk_leistungsmeldungen;
create trigger kalk_leistungsmeldungen_protokoll after insert or update or delete on kalk_leistungsmeldungen for each row execute function kalk_protokollieren();
alter table kalk_leistungsmeldungen enable row level security;
drop policy if exists kalk_leistungsmeldungen_lesen on kalk_leistungsmeldungen;
create policy kalk_leistungsmeldungen_lesen on kalk_leistungsmeldungen for select using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 1);
drop policy if exists kalk_leistungsmeldungen_schreiben on kalk_leistungsmeldungen;
create policy kalk_leistungsmeldungen_schreiben on kalk_leistungsmeldungen for all
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);
grant select, insert, update, delete on kalk_leistungsmeldungen to authenticated;

-- ═══ Phase 7: Enterprise ═══════════════════════════════════════════════════
-- ARGE-Partner und Quoten am Projekt (lib/kalk/arge.js)
alter table kalk_projekte add column if not exists arge jsonb not null default '{}'::jsonb;

-- Lesesichten für ERP-Anbindungen (SAP, Microsoft Dynamics …). Sie laufen mit
-- den Rechten des Abfragenden (security_invoker), RLS gilt also weiter: Eine
-- Schnittstelle bekommt einen eigenen Benutzer mit Leserecht auf die
-- Gesellschaften, deren Daten sie holen darf.
create or replace view kalk_export_controlling with (security_invoker = true) as
select p.firma_id, p.id as projekt_id, p.nummer as projektnummer, p.name as projekt, p.gesellschaft_id,
       to_char(m.monat, 'YYYY-MM') as periode, k ->> 'kostenart' as kostenart,
       (k ->> 'sollKum')::numeric as soll_kumuliert, (k ->> 'istKum')::numeric as ist_kumuliert, (k ->> 'prognose')::numeric as prognose,
       m.gemeldet_am
from kalk_leistungsmeldungen m
join kalk_projekte p on p.id = m.kalk_projekt_id
cross join lateral jsonb_array_elements(coalesce(m.werte -> 'kostenarten', '[]'::jsonb)) k
where m.status = 'gemeldet';

create or replace view kalk_export_ergebnis with (security_invoker = true) as
select p.firma_id, p.id as projekt_id, p.nummer as projektnummer, p.name as projekt, p.gesellschaft_id, to_char(m.monat, 'YYYY-MM') as periode,
       (m.werte #>> '{erloes,kum}')::numeric as leistung_kumuliert, (m.werte #>> '{erloes,prognose}')::numeric as auftrag_prognose,
       (m.werte #>> '{kosten,istKum}')::numeric as ist_kosten, (m.werte #>> '{kosten,prognose}')::numeric as kosten_prognose,
       (m.werte #>> '{ergebnis,kalkuliert}')::numeric as ergebnis_kalkuliert, (m.werte #>> '{ergebnis,prognose}')::numeric as ergebnis_prognose,
       coalesce(((p.arge -> 'partner') -> 0) is not null and (p.arge ->> 'aktiv')::boolean, false) as arge,
       m.gemeldet_am
from kalk_leistungsmeldungen m join kalk_projekte p on p.id = m.kalk_projekt_id
where m.status = 'gemeldet';

create or replace view kalk_export_rechnungen with (security_invoker = true) as
select r.firma_id, p.id as projekt_id, p.nummer as projektnummer, p.name as projekt, r.nummer, r.art, r.datum, r.leistung_von, r.leistung_bis,
       r.status, r.netto, r.brutto, r.steuerschuld_umkehr, r.bezahlt_am, r.bezahlt_betrag
from kalk_rechnungen r join kalk_projekte p on p.id = r.kalk_projekt_id
where r.status <> 'entwurf';

grant select on kalk_export_controlling, kalk_export_ergebnis, kalk_export_rechnungen to authenticated;

-- Abschlag nach Planabschnitten (lib/kalk/planAbschnitt.js): Achsraster aus
-- dem PDF-Plan und Geometrie je LV-Position in Metern. Der Plan selbst wird
-- nicht gespeichert. Gebuchte Felder stehen in kalk_aufmass.extra.abschnitt.
alter table kalk_projekte add column if not exists planraster jsonb not null default '{}'::jsonb;

-- ═══ Abschnittsmeldungen von der Baustelle (lib/kalk/abschnittsmeldung.js) ═══
-- Polier/Vorarbeiter melden in der App „S–T / 13–15 Abdichtung fertig“. Das
-- Büro (Kalkulationsrecht ≥ 2) prüft und übernimmt ins Aufmaß oder lehnt ab.
-- Die Baustelle hat kein Kalkulationsrecht: gemeldet wird nur über die
-- Funktion abschnitt_melden, gelesen nur die eigenen Meldungen.
create table if not exists kalk_abschnittsmeldungen (
  id               uuid primary key default gen_random_uuid(),
  firma_id         int not null references firmen(id) on delete cascade,
  kalk_projekt_id  uuid not null references kalk_projekte(id) on delete cascade,
  satz             text not null check (length(satz) between 3 and 500),
  notiz            text not null default '' check (length(notiz) <= 2000),
  status           text not null default 'offen' check (status in ('offen','uebernommen','abgelehnt')),
  gemeldet_von     uuid default auth.uid(),
  gemeldet_name    text not null default '',
  gemeldet_am      timestamptz not null default now(),
  bearbeitet_von   uuid,
  bearbeitet_am    timestamptz,
  antwort          text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists kalk_abschnittsmeldungen_projekt on kalk_abschnittsmeldungen(kalk_projekt_id, status);
drop trigger if exists kalk_abschnittsmeldungen_updated on kalk_abschnittsmeldungen;
create trigger kalk_abschnittsmeldungen_updated before update on kalk_abschnittsmeldungen for each row execute function update_updated_at();

alter table kalk_abschnittsmeldungen enable row level security;
drop policy if exists kalk_abschnittsmeldungen_lesen on kalk_abschnittsmeldungen;
create policy kalk_abschnittsmeldungen_lesen on kalk_abschnittsmeldungen for select
  using (firma_id = eigene_firma_id() and (gemeldet_von = auth.uid() or kalk_projekt_recht(kalk_projekt_id) >= 1));
drop policy if exists kalk_abschnittsmeldungen_bearbeiten on kalk_abschnittsmeldungen;
create policy kalk_abschnittsmeldungen_bearbeiten on kalk_abschnittsmeldungen for update
  using (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht(kalk_projekt_id) >= 2);
grant select, update on kalk_abschnittsmeldungen to authenticated;

-- Achsen der Baustelle für die App (nur Achsen, keine Mengen oder Preise)
create or replace function abschnitt_achsen(p_baustelle bigint)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare v_firma int := eigene_firma_id(); v jsonb;
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  select jsonb_build_object('kalk_projekt_id', k.id, 'achsen', coalesce(k.planraster->'achsen', '[]'::jsonb))
    into v from kalk_projekte k join projekte p on p.id = k.projekt_id
    where k.projekt_id = p_baustelle and k.firma_id = v_firma and p.firma_id = v_firma;
  return v;   -- null: keine Kalkulation mit dieser Baustelle verknüpft
end $$;

create or replace function abschnitt_melden(p_baustelle bigint, p_satz text, p_notiz text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_firma int := eigene_firma_id(); v_kp uuid; v_name text; v_rolle text; v_id uuid;
begin
  if v_firma is null then raise exception 'Nicht angemeldet'; end if;
  select rolle, trim(coalesce(vorname,'') || ' ' || coalesce(nachname,'')) into v_rolle, v_name from profile where id = auth.uid();
  if v_rolle not in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter') then raise exception 'Keine Berechtigung zum Melden'; end if;
  select k.id into v_kp from kalk_projekte k join projekte p on p.id = k.projekt_id
    where k.projekt_id = p_baustelle and k.firma_id = v_firma and p.firma_id = v_firma;
  if v_kp is null then raise exception 'Für diese Baustelle gibt es noch keine Kalkulation mit Planachsen'; end if;
  insert into kalk_abschnittsmeldungen (firma_id, kalk_projekt_id, satz, notiz, gemeldet_name)
    values (v_firma, v_kp, left(trim(p_satz), 500), left(coalesce(p_notiz, ''), 2000), coalesce(v_name, ''))
    returning id into v_id;
  return v_id;
end $$;
revoke all on function abschnitt_achsen(bigint), abschnitt_melden(bigint, text, text) from public;
grant execute on function abschnitt_achsen(bigint), abschnitt_melden(bigint, text, text) to authenticated;

-- ═══ E-Rechnung (XRechnung) ═══════════════════════════════════════════════
-- Eigene Rechnungsdaten der Firma: { ust_id, iban, bic, kontoinhaber, ansprechpartner, email }
alter table firmen add column if not exists rechnung_stammdaten jsonb;
-- Rechnungsempfänger je Projekt: { name, strasse, plz, ort, email, ust_id, leitweg_id, bestellnummer, vertragsnummer }
alter table kalk_projekte add column if not exists rechnungsempfaenger jsonb;

-- ═══ Bieterportal (2.18) ═════════════════════════════════════════════════════
-- Nachunternehmer und Lieferanten geben ihr Angebot ohne Konto über einen Link
-- ab (?bieter=<token>). Der Token steht im Bieter-Objekt der Vergabe
-- (bieter[].portal.token, lib/kalk/bieterportal.js). Abgaben landen in einer
-- eigenen Tabelle; ins Vergabepaket übernimmt sie das Büro (kein Schreibrecht
-- für anon auf kalk_vergaben). Budgetpreise verlassen die Datenbank nie.
create table if not exists kalk_bieter_abgaben (
  id            uuid primary key default gen_random_uuid(),
  firma_id      int not null references firmen(id) on delete cascade,
  vergabe_id    uuid not null references kalk_vergaben(id) on delete cascade,
  bieter_id     text not null,
  abgabe        jsonb not null,
  abgegeben_am  timestamptz not null default now(),
  anzahl        int not null default 1,
  unique (vergabe_id, bieter_id)
);
create index if not exists kalk_vergaben_portal on kalk_vergaben using gin (bieter jsonb_path_ops);

alter table kalk_bieter_abgaben enable row level security;
drop policy if exists kalk_bieter_abgaben_lesen on kalk_bieter_abgaben;
create policy kalk_bieter_abgaben_lesen on kalk_bieter_abgaben for select
  using (firma_id = eigene_firma_id() and exists (select 1 from kalk_vergaben v where v.id = vergabe_id and kalk_projekt_recht(v.kalk_projekt_id) >= 1));
grant select on kalk_bieter_abgaben to authenticated;

-- Vergabe und Bieter zum Token
create or replace function kalk_bieterportal_finden(p_token text, out v kalk_vergaben, out b jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 32 then return; end if;
  select * into v from kalk_vergaben where bieter @> jsonb_build_array(jsonb_build_object('portal', jsonb_build_object('token', p_token))) limit 1;
  if v.id is null then return; end if;
  select x into b from jsonb_array_elements(v.bieter) x where x->'portal'->>'token' = p_token limit 1;
end $$;
revoke all on function kalk_bieterportal_finden(text) from public, anon, authenticated;  -- liefert die ganze Vergabe samt Budget: nur intern

-- Was der Bieter sieht: Zeilen ohne Budget, Projekt, Firma, Frist, seine letzte Abgabe
create or replace function public.kalk_bieterportal_daten(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f record; p kalk_projekte; fi firmen; a kalk_bieter_abgaben;
begin
  select * into f from kalk_bieterportal_finden(p_token);
  if f.v is null or f.b is null then return null; end if;
  select * into p from kalk_projekte where id = (f.v).kalk_projekt_id;
  select * into fi from firmen where id = (f.v).firma_id;
  select * into a from kalk_bieter_abgaben where vergabe_id = (f.v).id and bieter_id = f.b->>'id';
  return jsonb_build_object(
    'firma', jsonb_build_object('name', fi.name, 'email', fi.email, 'telefon', fi.telefon),
    'projekt', jsonb_build_object('name', p.name, 'ort', p.ort, 'nummer', p.nummer),
    'vergabe', jsonb_build_object('titel', (f.v).titel, 'nummer', (f.v).nummer, 'art', (f.v).art, 'frist', (f.v).frist, 'status', (f.v).status),
    'bieter', jsonb_build_object('name', f.b->>'name', 'status', f.b->>'status'),
    'zeilen', coalesce((select jsonb_agg(jsonb_build_object('key', z->>'key', 'oz', z->>'oz', 'kurztext', z->>'kurztext', 'langtext', z->>'langtext',
                 'menge', z->'menge', 'einheit', z->>'einheit', 'inSumme', coalesce(z->'inSumme', 'true'::jsonb))) from jsonb_array_elements((f.v).zeilen) z), '[]'::jsonb),
    'abgabe', case when a.id is null then null else a.abgabe end,
    'abgegeben_am', a.abgegeben_am,
    'offen', (f.v).status in ('entwurf','angefragt','ausgewertet') and coalesce(f.b->>'status', '') <> 'abgesagt'
             and ((f.v).frist is null or (f.v).frist >= current_date));
end $$;

-- Angebot abgeben oder absagen; bis zur Frist beliebig oft änderbar
create or replace function public.kalk_bieterportal_abgeben(p_token text, p_abgabe jsonb)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  f record; a kalk_bieter_abgaben; k text; schluessel text[];
begin
  select * into f from kalk_bieterportal_finden(p_token);
  if f.v is null or f.b is null then raise exception 'Link nicht gültig'; end if;
  if (f.v).status not in ('entwurf','angefragt','ausgewertet') then raise exception 'Die Anfrage ist abgeschlossen'; end if;
  if (f.v).frist is not null and (f.v).frist < current_date then raise exception 'Die Angebotsfrist ist abgelaufen'; end if;
  if coalesce(f.b->>'status', '') = 'abgesagt' then raise exception 'Sie haben für diese Anfrage abgesagt'; end if;
  if p_abgabe is null or jsonb_typeof(p_abgabe) <> 'object' or length(p_abgabe::text) > 400000 then raise exception 'Angebot ungültig'; end if;
  if jsonb_typeof(coalesce(p_abgabe->'preise', '{}'::jsonb)) <> 'object' then raise exception 'Preise ungültig'; end if;
  select array_agg(z->>'key') into schluessel from jsonb_array_elements((f.v).zeilen) z;
  for k in select jsonb_object_keys(coalesce(p_abgabe->'preise', '{}'::jsonb)) loop
    if not (k = any(schluessel)) then raise exception 'Unbekannte Position im Angebot'; end if;
    if jsonb_typeof(p_abgabe->'preise'->k) <> 'number' or (p_abgabe->'preise'->>k)::numeric < 0 then raise exception 'Preis ungültig'; end if;
  end loop;
  select * into a from kalk_bieter_abgaben where vergabe_id = (f.v).id and bieter_id = f.b->>'id' for update;
  if a.id is not null and a.anzahl >= 50 then raise exception 'Zu viele Änderungen, bitte beim Auftraggeber melden'; end if;
  insert into kalk_bieter_abgaben (firma_id, vergabe_id, bieter_id, abgabe)
    values ((f.v).firma_id, (f.v).id, f.b->>'id', p_abgabe)
  on conflict (vergabe_id, bieter_id) do update set abgabe = excluded.abgabe, abgegeben_am = now(), anzahl = kalk_bieter_abgaben.anzahl + 1;
  return now();
end $$;

revoke all on function public.kalk_bieterportal_daten(text) from public;
revoke all on function public.kalk_bieterportal_abgeben(text, jsonb) from public;
grant execute on function public.kalk_bieterportal_daten(text) to anon, authenticated;
grant execute on function public.kalk_bieterportal_abgeben(text, jsonb) to anon, authenticated;

-- ═══ Große LVs (2.19) ════════════════════════════════════════════════════════
-- GU-LVs mit 10.000+ Positionen: Seiten nach id laden (Index), viele Änderungen
-- auf einmal speichern (EP neu nach Zuschlägen, OZ neu, Preisübernahme) mit einem
-- Protokolleintrag statt tausender.
create index if not exists lv_knoten_stand_id on lv_knoten(stand_id, id);
create index if not exists kalk_ansaetze_stand_id on kalk_ansaetze(stand_id, id);
create index if not exists kalk_aufmass_projekt_id on kalk_aufmass(kalk_projekt_id, id);

-- p_knoten: vollständige Zeilen bestehender Knoten dieses Stands (Felder wie kalk_knoten_einfuegen)
create or replace function kalk_knoten_aendern(p_stand uuid, p_knoten jsonb, p_anlass text default 'Massenänderung')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int; n int; projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  if exists (select 1 from jsonb_to_recordset(p_knoten) as r(id uuid, parent_id uuid)
             where not exists (select 1 from lv_knoten k where k.id = r.id and k.stand_id = p_stand)
                or (r.parent_id is not null and not exists (select 1 from lv_knoten p where p.id = r.parent_id and p.stand_id = p_stand))) then
    raise exception 'Ein Knoten gehört nicht zu diesem Stand';
  end if;
  perform set_config('kalk.massenkopie', 'an', true);
  update lv_knoten k set parent_id = r.parent_id, sort = coalesce(r.sort, 0), typ = r.typ, oz = coalesce(r.oz, ''), art = coalesce(r.art, 'normal'),
         kurztext = coalesce(r.kurztext, ''), langtext = coalesce(r.langtext, ''), menge = coalesce(r.menge, 0), einheit = coalesce(r.einheit, ''),
         ep = coalesce(r.ep, 0), rabatt = coalesce(r.rabatt, 0), stlk = r.stlk, extra = coalesce(r.extra, '{}'::jsonb)
  from jsonb_to_recordset(p_knoten) as r(id uuid, parent_id uuid, sort double precision, typ text, oz text, art text, kurztext text,
       langtext text, menge numeric, einheit text, ep numeric, rabatt numeric, stlk text, extra jsonb)
  where k.id = r.id and k.stand_id = p_stand;
  get diagnostics n = row_count;
  perform set_config('kalk.massenkopie', 'aus', true);
  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values (f, 'lv_knoten', p_stand, projekt, p_stand, 'aendern', jsonb_build_object('kurz', p_anlass || ': ' || n || ' Zeilen'), auth.uid());
  return n;
end $$;
grant execute on function kalk_knoten_aendern(uuid, jsonb, text) to authenticated;

create or replace function kalk_ansaetze_aendern(p_stand uuid, p_ansaetze jsonb, p_anlass text default 'Massenänderung')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int; n int; projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  if exists (select 1 from jsonb_to_recordset(p_ansaetze) as r(id uuid, knoten_id uuid)
             where not exists (select 1 from kalk_ansaetze a where a.id = r.id and a.stand_id = p_stand)
                or not exists (select 1 from lv_knoten k where k.id = r.knoten_id and k.stand_id = p_stand)) then
    raise exception 'Ein Ansatz gehört nicht zu diesem Stand';
  end if;
  perform set_config('kalk.massenkopie', 'an', true);
  update kalk_ansaetze a set knoten_id = r.knoten_id, sort = coalesce(r.sort, 0), kostenart = r.kostenart, ressource_id = r.ressource_id,
         bezeichnung = coalesce(r.bezeichnung, ''), einheit = coalesce(r.einheit, ''), menge_je_me = coalesce(r.menge_je_me, 0),
         faktor = coalesce(r.faktor, 1), preis = coalesce(r.preis, 0), formel = r.formel, kommentar = coalesce(r.kommentar, '')
  from jsonb_to_recordset(p_ansaetze) as r(id uuid, knoten_id uuid, sort double precision, kostenart text, ressource_id text, bezeichnung text,
       einheit text, menge_je_me numeric, faktor numeric, preis numeric, formel text, kommentar text)
  where a.id = r.id and a.stand_id = p_stand;
  get diagnostics n = row_count;
  perform set_config('kalk.massenkopie', 'aus', true);
  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values (f, 'kalk_ansaetze', p_stand, projekt, p_stand, 'aendern', jsonb_build_object('kurz', p_anlass || ': ' || n || ' Ansätze'), auth.uid());
  return n;
end $$;
grant execute on function kalk_ansaetze_aendern(uuid, jsonb, text) to authenticated;

-- ═══ Konzern: SSO-Beitritt, Projektrechte, Freigabegrenzen, Protokoll (2.20) ══
-- 1. Neue Mitarbeiter melden sich per Single Sign-On (SAML, z. B. Entra ID) an
--    und landen ohne Einladung in ihrer Firma, wenn die Domain hinterlegt ist.
-- 2. Rechte zusätzlich je Projekt (Projektteam), vertrauliche Projekte nur fürs Team.
-- 3. Freigabegrenzen je Nutzer: Angebot freigeben, NU vergeben, NU-Rechnung freigeben.
-- 4. Protokoll lückenlos: Rechte, Gesellschaften, Aufmaß, Massenänderungen je Zeile,
--    Einträge als Kette mit SHA-256 verknüpft, Prüffunktion.

-- ─── 1. SSO-Domains ──────────────────────────────────────────────────────────
create table if not exists firmen_sso (
  id             uuid primary key default gen_random_uuid(),
  firma_id       int not null references firmen(id) on delete cascade,
  domain         text not null unique check (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  standard_rolle user_rolle not null default 'facharbeiter' check (standard_rolle not in ('administrator','geschaeftsfuehrer')),
  aktiv          boolean not null default true,
  created_at     timestamptz not null default now()
);
alter table firmen_sso enable row level security;
drop policy if exists firmen_sso_verwalten on firmen_sso;
create policy firmen_sso_verwalten on firmen_sso for all
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));
grant select, insert, update, delete on firmen_sso to authenticated;

-- Beitritt nur für Konten, die über einen SAML-Anbieter von Supabase angemeldet
-- sind (provider "sso:…"); Passwort- oder OAuth-Konten mit gleicher Domain nicht.
create or replace function polaris_sso_beitreten()
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  u auth.users; s firmen_sso; d text;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Nicht angemeldet'; end if;
  if exists (select 1 from profile where id = u.id) then return jsonb_build_object('status', 'vorhanden'); end if;
  if coalesce(u.raw_app_meta_data->>'provider', '') not like 'sso:%'
     and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider like 'sso:%') then
    raise exception 'Kein Single-Sign-On-Konto';
  end if;
  d := lower(split_part(u.email, '@', 2));
  select * into s from firmen_sso where domain = d and aktiv;
  if s.id is null then raise exception 'Für % ist keine Firma hinterlegt', d; end if;
  insert into profile (id, vorname, nachname, rolle, firma_id, aktiv)
  values (u.id, coalesce(u.raw_user_meta_data->>'given_name', u.raw_user_meta_data->>'first_name', ''),
          coalesce(u.raw_user_meta_data->>'family_name', u.raw_user_meta_data->>'last_name', split_part(u.email, '@', 1)),
          s.standard_rolle, s.firma_id, true);
  return jsonb_build_object('status', 'angelegt', 'rolle', s.standard_rolle);
end $$;
revoke all on function polaris_sso_beitreten() from public, anon;
grant execute on function polaris_sso_beitreten() to authenticated;

-- ─── 2. Projektrechte und vertrauliche Projekte ─────────────────────────────
alter table kalk_rechte add column if not exists kalk_projekt_id uuid references kalk_projekte(id) on delete cascade;
alter table kalk_rechte drop constraint if exists kalk_rechte_profil_id_gesellschaft_id_key;
create unique index if not exists kalk_rechte_eindeutig on kalk_rechte (profil_id, coalesce(gesellschaft_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(kalk_projekt_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table kalk_projekte add column if not exists vertraulich boolean not null default false;

-- Recht auf eine Gesellschaft: wie bisher, Projekteinträge zählen hier nicht
create or replace function kalk_recht(p_gesellschaft uuid)
returns int language plpgsql stable security definer set search_path = public as $$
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
  return case eigene_rolle()::text
    when 'administrator' then 4 when 'geschaeftsfuehrer' then 4 when 'bauleiter' then 3 when 'polier' then 1 else 0 end;
end $$;

-- Recht auf ein Projekt: Gesellschaftsrecht oder Teameintrag, das höhere zählt.
-- Vertrauliche Projekte: nur Team und wer die Gesellschaft verwaltet (Stufe 4).
create or replace function kalk_projekt_recht(p_projekt uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  p kalk_projekte; ges int; team int;
begin
  select * into p from kalk_projekte where id = p_projekt and firma_id = eigene_firma_id();
  if p.id is null then return 0; end if;
  ges := kalk_recht(p.gesellschaft_id);
  select max(stufe) into team from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id = p_projekt;
  if p.vertraulich and ges < 4 then return coalesce(team, 0); end if;
  return greatest(ges, coalesce(team, 0));
end $$;

-- Projekt-Policies rechnen mit den Werten der Zeile (beim Anlegen sieht eine neue
-- Abfrage die Zeile noch nicht; siehe Fix 2.25.1)
create or replace function kalk_projekt_recht_zeile(p_projekt uuid, p_gesellschaft uuid, p_vertraulich boolean)
returns int language plpgsql stable security definer set search_path = public as $$
declare ges int; team int;
begin
  ges := kalk_recht(p_gesellschaft);
  select max(stufe) into team from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id = p_projekt;
  if coalesce(p_vertraulich, false) and ges < 4 then return coalesce(team, 0); end if;
  return greatest(ges, coalesce(team, 0));
end $$;
revoke all on function kalk_projekt_recht_zeile(uuid, uuid, boolean) from public, anon;
grant execute on function kalk_projekt_recht_zeile(uuid, uuid, boolean) to authenticated;

drop policy if exists kalk_projekte_lesen on kalk_projekte;
create policy kalk_projekte_lesen on kalk_projekte for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 1);
drop policy if exists kalk_projekte_schreiben on kalk_projekte;
create policy kalk_projekte_schreiben on kalk_projekte for insert
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_aendern on kalk_projekte;
create policy kalk_projekte_aendern on kalk_projekte for update
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2);
-- Teameinträge vergibt auch, wer das Projekt verwaltet (Stufe 4 am Projekt)
drop policy if exists kalk_rechte_projekt on kalk_rechte;
create policy kalk_rechte_projekt on kalk_rechte for all
  using (firma_id = eigene_firma_id() and kalk_projekt_id is not null and kalk_projekt_recht(kalk_projekt_id) >= 4)
  with check (firma_id = eigene_firma_id() and kalk_projekt_id is not null and gesellschaft_id is null and kalk_projekt_recht(kalk_projekt_id) >= 4);

-- ─── 3. Freigabegrenzen ─────────────────────────────────────────────────────
create table if not exists kalk_freigabegrenzen (
  profil_id  uuid primary key references profile(id) on delete cascade,
  firma_id   int not null references firmen(id) on delete cascade,
  bis        numeric(16,2) not null check (bis >= 0)   -- netto; kein Eintrag = ohne Grenze
);
alter table kalk_freigabegrenzen enable row level security;
drop policy if exists kalk_freigabegrenzen_lesen on kalk_freigabegrenzen;
create policy kalk_freigabegrenzen_lesen on kalk_freigabegrenzen for select using (firma_id = eigene_firma_id());
drop policy if exists kalk_freigabegrenzen_verwalten on kalk_freigabegrenzen;
create policy kalk_freigabegrenzen_verwalten on kalk_freigabegrenzen for all
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));
grant select, insert, update, delete on kalk_freigabegrenzen to authenticated;

create or replace function kalk_freigabe_pruefen(p_betrag numeric, p_was text)
returns void language plpgsql stable security definer set search_path = public as $$
declare g numeric;
begin
  if auth.uid() is null then return; end if;  -- Wartung im SQL-Editor
  select bis into g from kalk_freigabegrenzen where profil_id = auth.uid();
  if g is not null and coalesce(p_betrag, 0) > g then
    raise exception 'Freigabegrenze überschritten: % über % € netto. Bitte von jemandem mit höherer Grenze freigeben lassen.', p_was, translate(to_char(g, 'FM999,999,999,990.00'), ',.', '.,');
  end if;
end $$;

create or replace function kalk_freigabe_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Je Tabelle getrennt: plpgsql prüft Felder, die es in der anderen Tabelle nicht gibt
  if tg_table_name = 'kalk_staende' then
    if new.freigabe_status = 'freigegeben' and old.freigabe_status is distinct from 'freigegeben' then
      perform kalk_freigabe_pruefen((select netto from kalk_stand_summen where stand_id = new.id), 'Angebot');
    end if;
  elsif tg_table_name = 'kalk_vergaben' then
    if new.status = 'vergeben' and old.status is distinct from 'vergeben' then
      perform kalk_freigabe_pruefen(new.vergabe_summe, 'Vergabe');
    end if;
  elsif tg_table_name = 'kalk_nu_rechnungen' then
    if new.status = 'freigegeben' and old.status is distinct from 'freigegeben' then
      perform kalk_freigabe_pruefen(coalesce(new.geprueft, new.gefordert), 'NU-Rechnung');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists kalk_staende_freigabe on kalk_staende;
create trigger kalk_staende_freigabe before update on kalk_staende for each row execute function kalk_freigabe_trigger();
drop trigger if exists kalk_vergaben_freigabe on kalk_vergaben;
create trigger kalk_vergaben_freigabe before update on kalk_vergaben for each row execute function kalk_freigabe_trigger();
drop trigger if exists kalk_nu_rechnungen_freigabe on kalk_nu_rechnungen;
create trigger kalk_nu_rechnungen_freigabe before update on kalk_nu_rechnungen for each row execute function kalk_freigabe_trigger();

-- ─── 4. Protokoll lückenlos und verkettet ───────────────────────────────────
alter table kalk_protokoll add column if not exists folge bigint;
alter table kalk_protokoll add column if not exists vorher text;
alter table kalk_protokoll add column if not exists hash text;
create index if not exists kalk_protokoll_kette on kalk_protokoll(firma_id, folge desc);
create index if not exists kalk_protokoll_firma_zeit on kalk_protokoll(firma_id, zeit desc);

create or replace function kalk_protokoll_hash(r kalk_protokoll)
returns text language sql immutable set search_path = public, extensions as $$
  select encode(digest(concat_ws('|', r.vorher, r.folge, r.firma_id, r.tabelle, r.datensatz_id, r.kalk_projekt_id, r.stand_id, r.aktion, r.aenderung::text, r.user_id,
                to_char(r.zeit at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'sha256'), 'hex');
$$;

create or replace function kalk_protokoll_verketten()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare letzt kalk_protokoll;
begin
  perform pg_advisory_xact_lock(hashtext('kalk_protokoll'), new.firma_id);
  select * into letzt from kalk_protokoll where firma_id = new.firma_id and folge is not null order by folge desc limit 1;
  new.folge := coalesce(letzt.folge, 0) + 1;
  new.vorher := coalesce(letzt.hash, '');
  new.hash := kalk_protokoll_hash(new);
  return new;
end $$;
drop trigger if exists kalk_protokoll_kette on kalk_protokoll;
create trigger kalk_protokoll_kette before insert on kalk_protokoll for each row execute function kalk_protokoll_verketten();

-- Protokoll ist unveränderlich, auch für Funktionen ohne Absicht
create or replace function kalk_protokoll_sperren() returns trigger language plpgsql as $$
begin raise exception 'Das Protokoll kann nicht geändert oder gelöscht werden'; end $$;
drop trigger if exists kalk_protokoll_unveraenderlich on kalk_protokoll;
create trigger kalk_protokoll_unveraenderlich before update or delete on kalk_protokoll for each row
  when (current_setting('kalk.protokoll_wartung', true) is distinct from 'an') execute function kalk_protokoll_sperren();

-- Bestehende Einträge einmalig in die Kette nehmen (in Reihenfolge der id)
do $$
declare f int; r kalk_protokoll; vorher text; n bigint;
begin
  perform set_config('kalk.protokoll_wartung', 'an', true);
  for f in select distinct firma_id from kalk_protokoll where folge is null loop
    select hash, folge into vorher, n from kalk_protokoll where firma_id = f and folge is not null order by folge desc limit 1;
    vorher := coalesce(vorher, ''); n := coalesce(n, 0);
    for r in select * from kalk_protokoll where firma_id = f and folge is null order by id loop
      n := n + 1; r.folge := n; r.vorher := vorher; r.hash := kalk_protokoll_hash(r);
      update kalk_protokoll set folge = r.folge, vorher = r.vorher, hash = r.hash where id = r.id;
      vorher := r.hash;
    end loop;
  end loop;
  perform set_config('kalk.protokoll_wartung', 'aus', true);
end $$;

-- Prüfen: Kette vollständig und unverändert? Liefert den ersten Bruch oder null
create or replace function kalk_protokoll_pruefen()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare r kalk_protokoll; vorher text := ''; n bigint := 0;
begin
  if eigene_rolle()::text not in ('administrator','geschaeftsfuehrer') then raise exception 'Nur für Administration und Geschäftsführung'; end if;
  for r in select * from kalk_protokoll where firma_id = eigene_firma_id() order by folge loop
    n := n + 1;
    if r.folge <> n then return jsonb_build_object('ok', false, 'folge', n, 'grund', 'Eintrag fehlt'); end if;
    if r.vorher <> vorher then return jsonb_build_object('ok', false, 'folge', r.folge, 'grund', 'Kette unterbrochen'); end if;
    if r.hash <> kalk_protokoll_hash(r) then return jsonb_build_object('ok', false, 'folge', r.folge, 'grund', 'Eintrag verändert'); end if;
    vorher := r.hash;
  end loop;
  return jsonb_build_object('ok', true, 'eintraege', n, 'letzter_hash', vorher);
end $$;
grant execute on function kalk_protokoll_pruefen() to authenticated;

-- Firmenweite Einträge (Rechte, Gesellschaften, SSO) sieht die Geschäftsführung
drop policy if exists kalk_protokoll_lesen on kalk_protokoll;
create policy kalk_protokoll_lesen on kalk_protokoll for select
  using (firma_id = eigene_firma_id() and (kalk_projekt_recht(kalk_projekt_id) >= 1 or eigene_rolle()::text in ('administrator','geschaeftsfuehrer')));
revoke insert, update, delete on kalk_protokoll from authenticated, anon;

-- kalk_protokollieren: Tabellen ohne uuid-id (Freigabegrenzen) über profil_id
create or replace function kalk_protokollieren()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  alt jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  neu jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  diff jsonb := '{}'::jsonb;
  k text;
  zeile jsonb := case when tg_op = 'DELETE' then alt else neu end;
  projekt uuid;
  stand uuid;
begin
  if tg_table_name in ('lv_knoten','kalk_ansaetze') and current_setting('kalk.massenkopie', true) = 'an' then
    return null;
  end if;
  for k in select jsonb_object_keys(alt || neu) loop
    if k in ('updated_at','updated_by','created_at','created_by','letzte_nutzung','hash','geheimnis') then continue; end if;
    if (alt -> k) is distinct from (neu -> k) then
      diff := diff || jsonb_build_object(k, jsonb_build_array(alt -> k, neu -> k));
    end if;
  end loop;
  if tg_op = 'UPDATE' and diff = '{}'::jsonb then return null; end if;

  if tg_table_name = 'kalk_projekte' then
    projekt := (zeile ->> 'id')::uuid;
  elsif tg_table_name = 'kalk_staende' then
    projekt := (zeile ->> 'kalk_projekt_id')::uuid; stand := (zeile ->> 'id')::uuid;
  elsif zeile ? 'kalk_projekt_id' then
    projekt := (zeile ->> 'kalk_projekt_id')::uuid; stand := (zeile ->> 'stand_id')::uuid;
  elsif zeile ? 'stand_id' then
    stand := (zeile ->> 'stand_id')::uuid;
    select kalk_projekt_id into projekt from kalk_staende where id = stand;
  end if;

  insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
  values ((zeile ->> 'firma_id')::int, tg_table_name, coalesce(zeile ->> 'id', zeile ->> 'profil_id')::uuid, projekt, stand,
          case tg_op when 'INSERT' then 'anlegen' when 'UPDATE' then 'aendern' else 'loeschen' end,
          case when tg_op = 'UPDATE' then diff
               when tg_table_name in ('kalk_rechte','kalk_freigabegrenzen','firmen_sso') then zeile - 'firma_id'
               else jsonb_build_object('kurz', coalesce(zeile ->> 'kurztext', zeile ->> 'name', zeile ->> 'bezeichnung', zeile ->> 'titel', '')) end,
          auth.uid());
  return null;
end $$;

-- Weitere Tabellen ins Protokoll
do $$
declare t text;
begin
  foreach t in array array['kalk_rechte','gesellschaften','firmen_sso','kalk_freigabegrenzen','kalk_aufmass'] loop
    execute format('drop trigger if exists %1$s_protokoll on %1$s', t);
    execute format('create trigger %1$s_protokoll after insert or update or delete on %1$s for each row execute function kalk_protokollieren()', t);
  end loop;
end $$;


-- Massenänderungen (2.19) jetzt mit einem Protokolleintrag je geänderter Zeile
create or replace function kalk_diff(alt jsonb, neu jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_array(alt -> k, neu -> k)), '{}'::jsonb)
  from jsonb_object_keys(alt || neu) k
  where k not in ('updated_at','updated_by','created_at','created_by') and (alt -> k) is distinct from (neu -> k);
$$;

create or replace function kalk_knoten_aendern(p_stand uuid, p_knoten jsonb, p_anlass text default 'Massenänderung')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int; n int; projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  if exists (select 1 from jsonb_to_recordset(p_knoten) as r(id uuid, parent_id uuid)
             where not exists (select 1 from lv_knoten k where k.id = r.id and k.stand_id = p_stand)
                or (r.parent_id is not null and not exists (select 1 from lv_knoten p where p.id = r.parent_id and p.stand_id = p_stand))) then
    raise exception 'Ein Knoten gehört nicht zu diesem Stand';
  end if;
  perform set_config('kalk.massenkopie', 'an', true);
  with r as (
    select * from jsonb_to_recordset(p_knoten) as r(id uuid, parent_id uuid, sort double precision, typ text, oz text, art text, kurztext text,
           langtext text, menge numeric, einheit text, ep numeric, rabatt numeric, stlk text, extra jsonb)
  ), alt as (
    select k.* from lv_knoten k join r on r.id = k.id where k.stand_id = p_stand
  ), neu as (
    update lv_knoten k set parent_id = r.parent_id, sort = coalesce(r.sort, 0), typ = r.typ, oz = coalesce(r.oz, ''), art = coalesce(r.art, 'normal'),
           kurztext = coalesce(r.kurztext, ''), langtext = coalesce(r.langtext, ''), menge = coalesce(r.menge, 0), einheit = coalesce(r.einheit, ''),
           ep = coalesce(r.ep, 0), rabatt = coalesce(r.rabatt, 0), stlk = r.stlk, extra = coalesce(r.extra, '{}'::jsonb)
    from r where k.id = r.id and k.stand_id = p_stand
    returning k.*
  ), d as (
    select neu.id, kalk_diff(to_jsonb(alt), to_jsonb(neu)) diff from neu join alt using (id)
  ), prot as (
    insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
    select f, 'lv_knoten', d.id, projekt, p_stand, 'aendern', d.diff || jsonb_build_object('anlass', p_anlass), auth.uid() from d where d.diff <> '{}'::jsonb
    returning 1
  )
  select count(*) into n from neu;
  perform set_config('kalk.massenkopie', 'aus', true);
  return n;
end $$;

create or replace function kalk_ansaetze_aendern(p_stand uuid, p_ansaetze jsonb, p_anlass text default 'Massenänderung')
returns int language plpgsql security definer set search_path = public as $$
declare
  f int; n int; projekt uuid;
begin
  if kalk_stand_recht(p_stand) < 2 then raise exception 'Keine Berechtigung für diesen Stand'; end if;
  select firma_id, kalk_projekt_id into f, projekt from kalk_staende where id = p_stand;
  if exists (select 1 from jsonb_to_recordset(p_ansaetze) as r(id uuid, knoten_id uuid)
             where not exists (select 1 from kalk_ansaetze a where a.id = r.id and a.stand_id = p_stand)
                or not exists (select 1 from lv_knoten k where k.id = r.knoten_id and k.stand_id = p_stand)) then
    raise exception 'Ein Ansatz gehört nicht zu diesem Stand';
  end if;
  perform set_config('kalk.massenkopie', 'an', true);
  with r as (
    select * from jsonb_to_recordset(p_ansaetze) as r(id uuid, knoten_id uuid, sort double precision, kostenart text, ressource_id text, bezeichnung text,
           einheit text, menge_je_me numeric, faktor numeric, preis numeric, formel text, kommentar text)
  ), alt as (
    select a.* from kalk_ansaetze a join r on r.id = a.id where a.stand_id = p_stand
  ), neu as (
    update kalk_ansaetze a set knoten_id = r.knoten_id, sort = coalesce(r.sort, 0), kostenart = r.kostenart, ressource_id = r.ressource_id,
           bezeichnung = coalesce(r.bezeichnung, ''), einheit = coalesce(r.einheit, ''), menge_je_me = coalesce(r.menge_je_me, 0),
           faktor = coalesce(r.faktor, 1), preis = coalesce(r.preis, 0), formel = r.formel, kommentar = coalesce(r.kommentar, '')
    from r where a.id = r.id and a.stand_id = p_stand
    returning a.*
  ), d as (
    select neu.id, kalk_diff(to_jsonb(alt), to_jsonb(neu)) diff from neu join alt using (id)
  ), prot as (
    insert into kalk_protokoll (firma_id, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id)
    select f, 'kalk_ansaetze', d.id, projekt, p_stand, 'aendern', d.diff || jsonb_build_object('anlass', p_anlass), auth.uid() from d where d.diff <> '{}'::jsonb
    returning 1
  )
  select count(*) into n from neu;
  perform set_config('kalk.massenkopie', 'aus', true);
  return n;
end $$;

-- ═══ Schnittstellen: API-Schlüssel, REST-API, Webhooks (2.21) ═════════════════
-- Fremdsysteme (ERP, BI, Dokumentenablage) lesen über /api/v1 (Polaris-Dienst
-- im Container, ruft kalk_api) mit einem API-Schlüssel der Firma. Webhooks
-- melden Ereignisse per HTTPS-POST, signiert mit HMAC-SHA256. Zustellung über
-- pg_net (Dashboard → Database → Extensions: pg_net, für Wiederholungen pg_cron).

-- ─── API-Schlüssel ───────────────────────────────────────────────────────────
create table if not exists kalk_api_schluessel (
  id              uuid primary key default gen_random_uuid(),
  firma_id        int not null references firmen(id) on delete cascade,
  name            text not null,
  praefix         text not null,                 -- erste Zeichen zur Wiedererkennung
  hash            text not null unique,          -- SHA-256 des Schlüssels, der Schlüssel selbst wird nie gespeichert
  gesellschaft_id uuid references gesellschaften(id) on delete cascade,  -- null = alle Gesellschaften
  erstellt_von    uuid default auth.uid(),
  erstellt_am     timestamptz not null default now(),
  letzte_nutzung  timestamptz,
  widerrufen_am   timestamptz
);
alter table kalk_api_schluessel enable row level security;
drop policy if exists kalk_api_schluessel_lesen on kalk_api_schluessel;
create policy kalk_api_schluessel_lesen on kalk_api_schluessel for select
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));
grant select on kalk_api_schluessel to authenticated;

create or replace function kalk_api_schluessel_anlegen(p_name text, p_gesellschaft uuid default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare s text;
begin
  if eigene_rolle()::text not in ('administrator','geschaeftsfuehrer') then raise exception 'Nur für Administration und Geschäftsführung'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Bitte einen Namen angeben'; end if;
  if p_gesellschaft is not null and not exists (select 1 from gesellschaften where id = p_gesellschaft and firma_id = eigene_firma_id()) then raise exception 'Gesellschaft nicht gefunden'; end if;
  s := 'plk_' || translate(encode(gen_random_bytes(30), 'base64'), '+/=', '-_');
  insert into kalk_api_schluessel (firma_id, name, praefix, hash, gesellschaft_id)
  values (eigene_firma_id(), trim(p_name), left(s, 12), encode(digest(s, 'sha256'), 'hex'), p_gesellschaft);
  return s;
end $$;

create or replace function kalk_api_schluessel_widerrufen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if eigene_rolle()::text not in ('administrator','geschaeftsfuehrer') then raise exception 'Nur für Administration und Geschäftsführung'; end if;
  update kalk_api_schluessel set widerrufen_am = now() where id = p_id and firma_id = eigene_firma_id() and widerrufen_am is null;
end $$;
revoke all on function kalk_api_schluessel_anlegen(text, uuid), kalk_api_schluessel_widerrufen(uuid) from public, anon;
grant execute on function kalk_api_schluessel_anlegen(text, uuid), kalk_api_schluessel_widerrufen(uuid) to authenticated;

-- ─── Lesezugriff: eine Funktion für alle Pfade ──────────────────────────────
-- p_pfad: projekte | projekt | lv | vergaben | rechnungen | nu-rechnungen | controlling
-- p_parameter: { id, stand, projekt, von, bis, limit (≤ 5000), offset }
-- Vertrauliche Projekte bleiben außen vor.
create or replace function kalk_api(p_schluessel text, p_pfad text, p_parameter jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k kalk_api_schluessel;
  lim int := least(greatest(coalesce((p_parameter->>'limit')::int, 500), 1), 5000);
  ofs int := greatest(coalesce((p_parameter->>'offset')::int, 0), 0);
  von date := nullif(p_parameter->>'von', '')::date;
  bis date := nullif(p_parameter->>'bis', '')::date;
  daten jsonb;
  ids uuid[];
begin
  select * into k from kalk_api_schluessel where hash = encode(digest(coalesce(p_schluessel, ''), 'sha256'), 'hex') and widerrufen_am is null;
  if k.id is null then raise exception 'API-Schlüssel ungültig' using errcode = '28000'; end if;
  if k.letzte_nutzung is null or k.letzte_nutzung < now() - interval '1 minute' then
    update kalk_api_schluessel set letzte_nutzung = now() where id = k.id;
  end if;

  ids := array(select p.id from kalk_projekte p
    where p.firma_id = k.firma_id and not p.vertraulich
      and (k.gesellschaft_id is null or p.gesellschaft_id = k.gesellschaft_id
           or p.gesellschaft_id in (select id from gesellschaften where parent_id = k.gesellschaft_id)));

  if p_pfad = 'projekte' then
    select coalesce(jsonb_agg(x order by x->>'nummer'), '[]') into daten from (
      select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
             'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'updated_at', p.updated_at) x
      from kalk_projekte p where p.id = any(ids) order by p.nummer limit lim offset ofs) t;
  elsif p_pfad = 'projekt' then
    select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
           'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'arge', case when (p.arge->>'aktiv')::boolean then p.arge->'partner' end,
           'staende', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nummer', s.nummer, 'art', s.art, 'bezeichnung', s.bezeichnung, 'gesperrt', s.gesperrt,
                     'freigabe_status', s.freigabe_status, 'netto', coalesce(su.netto, 0)) order by s.nummer)
                     from kalk_staende s left join kalk_stand_summen su on su.stand_id = s.id where s.kalk_projekt_id = p.id), '[]'))
    into daten from kalk_projekte p where p.id = any(ids) and p.id = (p_parameter->>'id')::uuid;
    if daten is null then raise exception 'Projekt nicht gefunden' using errcode = 'P0002'; end if;
  elsif p_pfad = 'lv' then
    if not exists (select 1 from kalk_staende s where s.kalk_projekt_id = any(ids) and s.id = (p_parameter->>'stand')::uuid) then
      raise exception 'Stand nicht gefunden' using errcode = 'P0002';
    end if;
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', n.id, 'parent_id', n.parent_id, 'typ', n.typ, 'oz', n.oz, 'art', n.art, 'kurztext', n.kurztext, 'langtext', n.langtext,
             'menge', n.menge, 'einheit', n.einheit, 'ep', n.ep, 'rabatt', n.rabatt, 'gp', round(n.menge * case when n.rabatt = 0 then n.ep else round(n.ep * (1 - n.rabatt / 100), 2) end, 2)) x
      from lv_knoten n where n.stand_id = (p_parameter->>'stand')::uuid order by n.id limit lim offset ofs) t;
  elsif p_pfad = 'vergaben' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', v.id, 'projekt_id', v.kalk_projekt_id, 'nummer', v.nummer, 'titel', v.titel, 'art', v.art, 'status', v.status,
             'frist', v.frist, 'vergeben_am', v.vergeben_am, 'vergabe_summe', v.vergabe_summe, 'budget_summe', v.budget_summe,
             'auftragnehmer', (select b->>'name' from jsonb_array_elements(v.bieter) b where b->>'id' = v.vergeben_an)) x
      from kalk_vergaben v
      where v.kalk_projekt_id = any(ids) and (p_parameter->>'projekt' is null or v.kalk_projekt_id = (p_parameter->>'projekt')::uuid)
      order by v.kalk_projekt_id, v.nummer limit lim offset ofs) t;
  elsif p_pfad = 'rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum, 'leistung_bis', r.leistung_bis,
             'status', r.status, 'netto', r.netto, 'brutto', r.brutto, 'steuerschuld_umkehr', r.steuerschuld_umkehr, 'bezahlt_am', r.bezahlt_am, 'bezahlt_betrag', r.bezahlt_betrag) x
      from kalk_rechnungen r
      where r.kalk_projekt_id = any(ids) and r.status <> 'entwurf' and (von is null or r.datum >= von) and (bis is null or r.datum <= bis)
      order by r.datum, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'nu-rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'vergabe_id', r.vergabe_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum,
             'eingang', r.eingang, 'status', r.status, 'gefordert', r.gefordert, 'geprueft', r.geprueft) x
      from kalk_nu_rechnungen r
      where r.kalk_projekt_id = any(ids) and (von is null or coalesce(r.datum, r.eingang) >= von) and (bis is null or coalesce(r.datum, r.eingang) <= bis)
      order by r.eingang, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'controlling' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('projekt_id', m.kalk_projekt_id, 'periode', to_char(m.monat, 'YYYY-MM'),
             'leistung_kumuliert', (m.werte #>> '{erloes,kum}')::numeric, 'auftrag_prognose', (m.werte #>> '{erloes,prognose}')::numeric,
             'ist_kosten', (m.werte #>> '{kosten,istKum}')::numeric, 'kosten_prognose', (m.werte #>> '{kosten,prognose}')::numeric,
             'ergebnis_kalkuliert', (m.werte #>> '{ergebnis,kalkuliert}')::numeric, 'ergebnis_prognose', (m.werte #>> '{ergebnis,prognose}')::numeric,
             'kostenarten', coalesce(m.werte -> 'kostenarten', '[]'), 'gemeldet_am', m.gemeldet_am) x
      from kalk_leistungsmeldungen m
      where m.kalk_projekt_id = any(ids) and m.status = 'gemeldet' and (von is null or m.monat >= von) and (bis is null or m.monat <= bis)
      order by m.monat, m.kalk_projekt_id limit lim offset ofs) t;
  else
    raise exception 'Unbekannter Pfad %', p_pfad using errcode = '42883';
  end if;
  return jsonb_build_object('daten', daten, 'limit', lim, 'offset', ofs);
end $$;
revoke all on function kalk_api(text, text, jsonb) from public;
grant execute on function kalk_api(text, text, jsonb) to anon, authenticated;

-- ─── Webhooks ────────────────────────────────────────────────────────────────
create table if not exists kalk_webhooks (
  id          uuid primary key default gen_random_uuid(),
  firma_id    int not null references firmen(id) on delete cascade,
  url         text not null check (url ~ '^https://[^/]+' and url !~* '^https://(localhost|127\.|10\.|0\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|169\.254\.|\[|[^/]*\.local(/|:|$)|[^/]*\.internal(/|:|$))'),
  ereignisse  text[] not null default '{}',
  geheimnis   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  aktiv       boolean not null default true,
  erstellt_am timestamptz not null default now()
);
create table if not exists kalk_webhook_ausgang (
  id                bigserial primary key,
  firma_id          int not null,
  webhook_id        uuid not null references kalk_webhooks(id) on delete cascade,
  ereignis          text not null,
  nutzlast          jsonb not null,
  erstellt_am       timestamptz not null default now(),
  versuche          int not null default 0,
  request_id        bigint,
  naechster_versuch timestamptz not null default now(),
  status            int,
  fehler            text,
  zugestellt_am     timestamptz
);
create index if not exists kalk_webhook_ausgang_offen on kalk_webhook_ausgang(naechster_versuch) where zugestellt_am is null;
alter table kalk_webhooks enable row level security;
alter table kalk_webhook_ausgang enable row level security;
drop policy if exists kalk_webhooks_verwalten on kalk_webhooks;
create policy kalk_webhooks_verwalten on kalk_webhooks for all
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));
drop policy if exists kalk_webhook_ausgang_lesen on kalk_webhook_ausgang;
create policy kalk_webhook_ausgang_lesen on kalk_webhook_ausgang for select
  using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer'));
grant select, insert, update, delete on kalk_webhooks to authenticated;
grant select on kalk_webhook_ausgang to authenticated;

-- Senden über pg_net, falls aktiviert (sonst bleiben Einträge offen, bis pg_net da ist)
create or replace function kalk_webhooks_senden()
returns int language plpgsql security definer set search_path = public, extensions as $$
declare a record; rid bigint; koerper text; n int := 0;
begin
  if to_regnamespace('net') is null then return 0; end if;
  for a in select o.*, w.url, w.geheimnis from kalk_webhook_ausgang o join kalk_webhooks w on w.id = o.webhook_id
           where o.zugestellt_am is null and o.request_id is null and o.versuche < 6 and o.naechster_versuch <= now() and w.aktiv
           order by o.id limit 100 for update of o skip locked loop
    koerper := a.nutzlast::text;
    execute 'select net.http_post(url := $1, body := $2::jsonb, headers := $3, timeout_milliseconds := 5000)' into rid
      using a.url, koerper, jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'Polaris-Webhook/1',
            'X-Polaris-Ereignis', a.ereignis, 'X-Polaris-Zustellung', a.id::text,
            'X-Polaris-Signatur', 'sha256=' || encode(hmac(koerper, a.geheimnis, 'sha256'), 'hex'));
    update kalk_webhook_ausgang set request_id = rid, versuche = versuche + 1 where id = a.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Antworten auswerten: 2xx = zugestellt, sonst später erneut (1, 4, 16, 64, 256 Minuten)
create or replace function kalk_webhooks_auswerten()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if to_regclass('net._http_response') is null then return 0; end if;
  execute $q$
    with r as (
      select o.id, h.status_code, h.error_msg, h.timed_out from kalk_webhook_ausgang o join net._http_response h on h.id = o.request_id
      where o.zugestellt_am is null and o.request_id is not null)
    update kalk_webhook_ausgang o set status = r.status_code,
           zugestellt_am = case when r.status_code between 200 and 299 then now() end,
           fehler = case when r.status_code between 200 and 299 then null else coalesce(r.error_msg, case when r.timed_out then 'Zeitüberschreitung' end, 'HTTP ' || r.status_code) end,
           request_id = case when r.status_code between 200 and 299 then o.request_id end,
           naechster_versuch = now() + interval '1 minute' * power(4, greatest(o.versuche - 1, 0))
    from r where o.id = r.id $q$;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function kalk_webhooks_senden(), kalk_webhooks_auswerten() from public, anon, authenticated;

-- Ereignis an alle passenden Webhooks der Firma
create or replace function kalk_ereignis(p_firma int, p_ereignis text, p_daten jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into kalk_webhook_ausgang (firma_id, webhook_id, ereignis, nutzlast)
  select p_firma, w.id, p_ereignis, jsonb_build_object('ereignis', p_ereignis, 'zeit', now(), 'firma_id', p_firma, 'daten', p_daten)
  from kalk_webhooks w where w.firma_id = p_firma and w.aktiv and (p_ereignis = any(w.ereignisse) or p_ereignis = 'test.ping');
  if found then perform kalk_webhooks_senden(); end if;
end $$;
revoke all on function kalk_ereignis(int, text, jsonb) from public, anon, authenticated;

create or replace function kalk_webhook_testen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare w kalk_webhooks;
begin
  select * into w from kalk_webhooks where id = p_id and firma_id = eigene_firma_id();
  if w.id is null or eigene_rolle()::text not in ('administrator','geschaeftsfuehrer') then raise exception 'Webhook nicht gefunden'; end if;
  insert into kalk_webhook_ausgang (firma_id, webhook_id, ereignis, nutzlast)
  values (w.firma_id, w.id, 'test.ping', jsonb_build_object('ereignis', 'test.ping', 'zeit', now(), 'firma_id', w.firma_id, 'daten', jsonb_build_object('hinweis', 'Testnachricht aus Polaris')));
  perform kalk_webhooks_senden();
end $$;
grant execute on function kalk_webhook_testen(uuid) to authenticated;

-- Ereignisse aus den Tabellen (nur Kennungen und Eckwerte; Details über die API)
create or replace function kalk_ereignis_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'kalk_projekte' then
    if tg_op = 'INSERT' then perform kalk_ereignis(new.firma_id, 'projekt.angelegt', jsonb_build_object('projekt_id', new.id, 'nummer', new.nummer, 'name', new.name));
    elsif new.status is distinct from old.status then perform kalk_ereignis(new.firma_id, 'projekt.status', jsonb_build_object('projekt_id', new.id, 'status', new.status, 'vorher', old.status)); end if;
  elsif tg_table_name = 'kalk_staende' then
    if tg_op = 'UPDATE' then if new.freigabe_status = 'freigegeben' and old.freigabe_status is distinct from 'freigegeben' then
      perform kalk_ereignis(new.firma_id, 'angebot.freigegeben', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'stand_id', new.id, 'nummer', new.nummer,
              'netto', (select netto from kalk_stand_summen where stand_id = new.id)));
    end if; end if;
  elsif tg_table_name = 'kalk_vergaben' then
    if tg_op = 'UPDATE' then if new.status = 'vergeben' and old.status is distinct from 'vergeben' then
      perform kalk_ereignis(new.firma_id, 'vergabe.vergeben', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'vergabe_id', new.id, 'titel', new.titel,
              'summe', new.vergabe_summe, 'auftragnehmer', (select b->>'name' from jsonb_array_elements(new.bieter) b where b->>'id' = new.vergeben_an)));
    end if; end if;
  elsif tg_table_name = 'kalk_rechnungen' then
    if new.status = 'gestellt' and (tg_op = 'INSERT' or old.status is distinct from 'gestellt') then
      perform kalk_ereignis(new.firma_id, 'rechnung.gestellt', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'rechnung_id', new.id, 'nummer', new.nummer,
              'art', new.art, 'datum', new.datum, 'netto', new.netto, 'brutto', new.brutto));
    end if;
  elsif tg_table_name = 'kalk_nu_rechnungen' then
    if tg_op = 'INSERT' then
      perform kalk_ereignis(new.firma_id, 'nu_rechnung.eingegangen', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'nu_rechnung_id', new.id, 'vergabe_id', new.vergabe_id, 'nummer', new.nummer, 'gefordert', new.gefordert));
    elsif new.status = 'freigegeben' and old.status is distinct from 'freigegeben' then
      perform kalk_ereignis(new.firma_id, 'nu_rechnung.freigegeben', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'nu_rechnung_id', new.id, 'vergabe_id', new.vergabe_id, 'nummer', new.nummer, 'geprueft', new.geprueft));
    end if;
  elsif tg_table_name = 'kalk_bieter_abgaben' then
    perform kalk_ereignis(new.firma_id, 'bieterportal.abgabe', jsonb_build_object('vergabe_id', new.vergabe_id, 'bieter_id', new.bieter_id,
            'absage', coalesce((new.abgabe->>'absage')::boolean, false), 'aenderung', tg_op = 'UPDATE'));
  elsif tg_table_name = 'kalk_leistungsmeldungen' then
    if new.status = 'gemeldet' and (tg_op = 'INSERT' or old.status is distinct from 'gemeldet') then
      perform kalk_ereignis(new.firma_id, 'leistungsmeldung.gemeldet', jsonb_build_object('projekt_id', new.kalk_projekt_id, 'periode', to_char(new.monat, 'YYYY-MM')));
    end if;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['kalk_projekte','kalk_staende','kalk_vergaben','kalk_rechnungen','kalk_nu_rechnungen','kalk_bieter_abgaben','kalk_leistungsmeldungen'] loop
    execute format('drop trigger if exists %1$s_ereignis on %1$s', t);
    execute format('create trigger %1$s_ereignis after insert or update on %1$s for each row execute function kalk_ereignis_trigger()', t);
  end loop;
  foreach t in array array['kalk_webhooks','kalk_api_schluessel'] loop
    execute format('drop trigger if exists %1$s_protokoll on %1$s', t);
    execute format('create trigger %1$s_protokoll after insert or update or delete on %1$s for each row execute function kalk_protokollieren()', t);
  end loop;
end $$;

-- Wiederholungen jede Minute, wenn pg_cron aktiv ist
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'polaris-webhooks';
    perform cron.schedule('polaris-webhooks', '* * * * *', 'select kalk_webhooks_auswerten(); select kalk_webhooks_senden();');
  end if;
end $$;

-- ═══ Fix (2.25.1): Projekt anlegen nach 2.20 ═══════════════════════════════
-- kalk_projekt_recht(id) liest die Projektzeile neu. Beim Anlegen (insert … returning)
-- sieht die Funktion die neue Zeile noch nicht → 0 → „Berechtigung fehlt“.
-- Die Projekt-Policies rechnen deshalb mit den Werten der Zeile selbst.
create or replace function kalk_projekt_recht_zeile(p_projekt uuid, p_gesellschaft uuid, p_vertraulich boolean)
returns int language plpgsql stable security definer set search_path = public as $$
declare ges int; team int;
begin
  ges := kalk_recht(p_gesellschaft);
  select max(stufe) into team from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id = p_projekt;
  if coalesce(p_vertraulich, false) and ges < 4 then return coalesce(team, 0); end if;
  return greatest(ges, coalesce(team, 0));
end $$;
revoke all on function kalk_projekt_recht_zeile(uuid, uuid, boolean) from public, anon;
grant execute on function kalk_projekt_recht_zeile(uuid, uuid, boolean) to authenticated;

drop policy if exists kalk_projekte_lesen on kalk_projekte;
create policy kalk_projekte_lesen on kalk_projekte for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 1);
drop policy if exists kalk_projekte_schreiben on kalk_projekte;
create policy kalk_projekte_schreiben on kalk_projekte for insert
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_aendern on kalk_projekte;
create policy kalk_projekte_aendern on kalk_projekte for update
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2);

-- ═══ Fix (2.25.3): pgcrypto im Schema „extensions“ ════════════════════════
-- Supabase legt pgcrypto (digest, hmac, gen_random_bytes) im Schema „extensions“ an.
-- Funktionen mit search_path = public finden es nicht: Jede Änderung, die ins Protokoll
-- schreibt (Projekt anlegen, LV speichern, Aufmaß …), bricht mit
-- „function digest(text, unknown) does not exist“ ab.
alter function kalk_protokoll_hash(kalk_protokoll) set search_path = public, extensions;
alter function kalk_protokoll_verketten() set search_path = public, extensions;
alter function kalk_protokoll_pruefen() set search_path = public, extensions;
alter function kalk_api_schluessel_anlegen(text, uuid) set search_path = public, extensions;
alter function kalk_api(text, text, jsonb) set search_path = public, extensions;
alter function kalk_webhooks_senden() set search_path = public, extensions;
-- Webhook-Geheimnis ohne Erweiterung erzeugen
alter table kalk_webhooks alter column geheimnis set default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

-- ═══ GAEB 3.3: Einheitspreise mit drei Nachkommastellen (2.27) ══════════════
-- GAEB erlaubt Einheitspreise wie 17,126 €. Die Summen rechnen wie lib/kalk/lvBaum.js:
-- GP = Menge × UP auf Cent; mit Positionsrabatt wird der UP wie bisher auf Cent gerundet.
drop view if exists kalk_stand_summen;
alter table lv_knoten alter column ep type numeric(15,3);
create view kalk_stand_summen with (security_invoker = true) as
select stand_id,
       count(*) filter (where typ = 'position') as positionen,
       coalesce(sum(round(menge * case when rabatt = 0 then ep else round(ep * (1 - rabatt / 100), 2) end, 2))
         filter (where typ = 'position' and art not in ('bedarf','alternativ')), 0) as netto
from lv_knoten group by stand_id;
grant select on kalk_stand_summen to authenticated;

create or replace function kalk_api(p_schluessel text, p_pfad text, p_parameter jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k kalk_api_schluessel;
  lim int := least(greatest(coalesce((p_parameter->>'limit')::int, 500), 1), 5000);
  ofs int := greatest(coalesce((p_parameter->>'offset')::int, 0), 0);
  von date := nullif(p_parameter->>'von', '')::date;
  bis date := nullif(p_parameter->>'bis', '')::date;
  daten jsonb;
  ids uuid[];
begin
  select * into k from kalk_api_schluessel where hash = encode(digest(coalesce(p_schluessel, ''), 'sha256'), 'hex') and widerrufen_am is null;
  if k.id is null then raise exception 'API-Schlüssel ungültig' using errcode = '28000'; end if;
  if k.letzte_nutzung is null or k.letzte_nutzung < now() - interval '1 minute' then
    update kalk_api_schluessel set letzte_nutzung = now() where id = k.id;
  end if;

  ids := array(select p.id from kalk_projekte p
    where p.firma_id = k.firma_id and not p.vertraulich
      and (k.gesellschaft_id is null or p.gesellschaft_id = k.gesellschaft_id
           or p.gesellschaft_id in (select id from gesellschaften where parent_id = k.gesellschaft_id)));

  if p_pfad = 'projekte' then
    select coalesce(jsonb_agg(x order by x->>'nummer'), '[]') into daten from (
      select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
             'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'updated_at', p.updated_at) x
      from kalk_projekte p where p.id = any(ids) order by p.nummer limit lim offset ofs) t;
  elsif p_pfad = 'projekt' then
    select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
           'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'arge', case when (p.arge->>'aktiv')::boolean then p.arge->'partner' end,
           'staende', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nummer', s.nummer, 'art', s.art, 'bezeichnung', s.bezeichnung, 'gesperrt', s.gesperrt,
                     'freigabe_status', s.freigabe_status, 'netto', coalesce(su.netto, 0)) order by s.nummer)
                     from kalk_staende s left join kalk_stand_summen su on su.stand_id = s.id where s.kalk_projekt_id = p.id), '[]'))
    into daten from kalk_projekte p where p.id = any(ids) and p.id = (p_parameter->>'id')::uuid;
    if daten is null then raise exception 'Projekt nicht gefunden' using errcode = 'P0002'; end if;
  elsif p_pfad = 'lv' then
    if not exists (select 1 from kalk_staende s where s.kalk_projekt_id = any(ids) and s.id = (p_parameter->>'stand')::uuid) then
      raise exception 'Stand nicht gefunden' using errcode = 'P0002';
    end if;
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', n.id, 'parent_id', n.parent_id, 'typ', n.typ, 'oz', n.oz, 'art', n.art, 'kurztext', n.kurztext, 'langtext', n.langtext,
             'menge', n.menge, 'einheit', n.einheit, 'ep', n.ep, 'rabatt', n.rabatt, 'gp', round(n.menge * case when n.rabatt = 0 then n.ep else round(n.ep * (1 - n.rabatt / 100), 2) end, 2)) x
      from lv_knoten n where n.stand_id = (p_parameter->>'stand')::uuid order by n.id limit lim offset ofs) t;
  elsif p_pfad = 'vergaben' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', v.id, 'projekt_id', v.kalk_projekt_id, 'nummer', v.nummer, 'titel', v.titel, 'art', v.art, 'status', v.status,
             'frist', v.frist, 'vergeben_am', v.vergeben_am, 'vergabe_summe', v.vergabe_summe, 'budget_summe', v.budget_summe,
             'auftragnehmer', (select b->>'name' from jsonb_array_elements(v.bieter) b where b->>'id' = v.vergeben_an)) x
      from kalk_vergaben v
      where v.kalk_projekt_id = any(ids) and (p_parameter->>'projekt' is null or v.kalk_projekt_id = (p_parameter->>'projekt')::uuid)
      order by v.kalk_projekt_id, v.nummer limit lim offset ofs) t;
  elsif p_pfad = 'rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum, 'leistung_bis', r.leistung_bis,
             'status', r.status, 'netto', r.netto, 'brutto', r.brutto, 'steuerschuld_umkehr', r.steuerschuld_umkehr, 'bezahlt_am', r.bezahlt_am, 'bezahlt_betrag', r.bezahlt_betrag) x
      from kalk_rechnungen r
      where r.kalk_projekt_id = any(ids) and r.status <> 'entwurf' and (von is null or r.datum >= von) and (bis is null or r.datum <= bis)
      order by r.datum, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'nu-rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'vergabe_id', r.vergabe_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum,
             'eingang', r.eingang, 'status', r.status, 'gefordert', r.gefordert, 'geprueft', r.geprueft) x
      from kalk_nu_rechnungen r
      where r.kalk_projekt_id = any(ids) and (von is null or coalesce(r.datum, r.eingang) >= von) and (bis is null or coalesce(r.datum, r.eingang) <= bis)
      order by r.eingang, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'controlling' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('projekt_id', m.kalk_projekt_id, 'periode', to_char(m.monat, 'YYYY-MM'),
             'leistung_kumuliert', (m.werte #>> '{erloes,kum}')::numeric, 'auftrag_prognose', (m.werte #>> '{erloes,prognose}')::numeric,
             'ist_kosten', (m.werte #>> '{kosten,istKum}')::numeric, 'kosten_prognose', (m.werte #>> '{kosten,prognose}')::numeric,
             'ergebnis_kalkuliert', (m.werte #>> '{ergebnis,kalkuliert}')::numeric, 'ergebnis_prognose', (m.werte #>> '{ergebnis,prognose}')::numeric,
             'kostenarten', coalesce(m.werte -> 'kostenarten', '[]'), 'gemeldet_am', m.gemeldet_am) x
      from kalk_leistungsmeldungen m
      where m.kalk_projekt_id = any(ids) and m.status = 'gemeldet' and (von is null or m.monat >= von) and (bis is null or m.monat <= bis)
      order by m.monat, m.kalk_projekt_id limit lim offset ofs) t;
  else
    raise exception 'Unbekannter Pfad %', p_pfad using errcode = '42883';
  end if;
  return jsonb_build_object('daten', daten, 'limit', lim, 'offset', ofs);
end $$;
alter function kalk_api(text, text, jsonb) set search_path = public, extensions;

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

-- ═══ Kosten nach DIN 276 (2.34) ═════════════════════════════════════════════
-- Zuordnung der LV-Titel und -Positionen (über die Ordnungszahl) und der
-- Nachträge zu Kostengruppen, Budget je Kostengruppe und Bezugsgrößen
-- (BGF, BRI, NUF, Dachfläche). Rechte wie kalk_projekte. Mehrfach ausführbar.
alter table kalk_projekte add column if not exists din276 jsonb not null default '{}'::jsonb;

-- Supabase-API die neue Spalte sofort bekannt machen
notify pgrst, 'reload schema';

-- ═══ Akquise (2.35) ═════════════════════════════════════════════════════════
-- Ausschreibungsdaten, Termine, Go/No-Go-Bewertung und Ergebnis (Grund,
-- Preise, Rang) je Kalkulationsprojekt. Rechte wie kalk_projekte.
-- Mehrfach ausführbar.
alter table kalk_projekte add column if not exists akquise jsonb not null default '{}'::jsonb;

-- Supabase-API die neue Spalte sofort bekannt machen
notify pgrst, 'reload schema';
