-- Polaris 2.48: Zugang für Nachunternehmer
--
-- Nachunternehmer bearbeiten die ihnen zugewiesenen Mängel und Aufgaben einer
-- Baustelle über einen Link, ohne Konto und ohne Nutzerlizenz (?nu=<token>).
-- Sie sehen nur ihre eigenen Einträge dieser Baustelle, melden sie mit
-- Pflichtfoto erledigt oder stellen eine Rückfrage. Polier oder Bauleitung
-- prüfen die Fertigmeldung wie jede andere (Status „zur_pruefung“).
-- Jede Meldung steht mit Zeitstempel in nu_meldungen (Nachweis).
--
-- Mehrfach ausführbar.

create table if not exists nu_zugaenge (
  id                uuid primary key default gen_random_uuid(),
  firma_id          int not null references firmen(id) on delete cascade default eigene_firma_id(),
  projekt_id        bigint not null references projekte(id) on delete cascade,
  sub_id            bigint,                       -- subunternehmer.id, falls aus den Stammdaten
  name              text not null,                -- Firma des Nachunternehmers
  kontakt           text not null default '',
  email             text not null default '',
  telefon           text not null default '',
  token             text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  aktiv             boolean not null default true,
  erstellt_von      uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  zuletzt_geoeffnet timestamptz
);
create index if not exists nu_zugaenge_projekt on nu_zugaenge (projekt_id);

alter table aufgaben add column if not exists nu_zugang_id uuid references nu_zugaenge(id) on delete set null;
create index if not exists aufgaben_nu_zugang on aufgaben (nu_zugang_id);

create table if not exists nu_meldungen (
  id          bigint generated always as identity primary key,
  firma_id    int not null references firmen(id) on delete cascade,
  aufgabe_id  bigint not null references aufgaben(id) on delete cascade,
  zugang_id   uuid references nu_zugaenge(id) on delete set null,
  art         text not null check (art in ('erledigt', 'frage')),
  text        text not null default '',
  fotos       jsonb not null default '[]'::jsonb,
  name        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists nu_meldungen_aufgabe on nu_meldungen (aufgabe_id, created_at);

-- Tageslog der Erinnerungsmails (nu-erinnerung), damit pro Tag nur eine Mail rausgeht
create table if not exists nu_erinnerung_log (
  zugang_id uuid not null references nu_zugaenge(id) on delete cascade,
  tag       date not null,
  art       text not null default 'nu',
  primary key (zugang_id, tag, art)
);

alter table nu_zugaenge enable row level security;
alter table nu_meldungen enable row level security;
alter table nu_erinnerung_log enable row level security;

-- Zugänge verwalten: Geschäftsführung, Bauleitung und Polier (Polier nur auf seinen Baustellen)
drop policy if exists nu_zugaenge_lesen on nu_zugaenge;
create policy nu_zugaenge_lesen on nu_zugaenge for select to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id));
drop policy if exists nu_zugaenge_schreiben on nu_zugaenge;
create policy nu_zugaenge_schreiben on nu_zugaenge for all to authenticated
  using (firma_id = eigene_firma_id() and (baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter')
    or (baustellen_rolle() = 'polier' and hat_projekt_zugriff(projekt_id::int))))
  with check (firma_id = eigene_firma_id() and (baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter')
    or (baustellen_rolle() = 'polier' and hat_projekt_zugriff(projekt_id::int))));

-- Meldungen sieht, wer die Aufgabe sieht; geschrieben wird nur über nu_portal_melden
drop policy if exists nu_meldungen_lesen on nu_meldungen;
create policy nu_meldungen_lesen on nu_meldungen for select to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from aufgaben a where a.id = aufgabe_id));

grant select, insert, update, delete on nu_zugaenge to authenticated;
grant select on nu_meldungen to authenticated;

-- ── Portal ohne Konto ─────────────────────────────────────────────────────
create or replace function nu_portal_daten(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare z nu_zugaenge; p projekte; f firmen;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into z from nu_zugaenge where token = p_token and aktiv;
  if z.id is null then return null; end if;
  update nu_zugaenge set zuletzt_geoeffnet = now() where id = z.id;
  select * into p from projekte where id = z.projekt_id;
  select * into f from firmen where id = z.firma_id;
  return jsonb_build_object(
    'zugang', jsonb_build_object('name', z.name, 'kontakt', z.kontakt),
    'firma', jsonb_build_object('name', f.name, 'telefon', f.telefon, 'email', f.email),
    'projekt', jsonb_build_object('name', p.name, 'adresse', p.adresse, 'plz', p.plz, 'ort', p.ort),
    'aufgaben', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titel', a.titel, 'beschreibung', a.beschreibung, 'status', a.status, 'prioritaet', a.prioritaet,
        'faellig_am', a.faellig_am, 'ist_mangel', a.ist_mangel, 'fotos', a.fotos, 'behebung_fotos', a.behebung_fotos,
        'plan_bild_url', a.plan_bild_url, 'plan_x', a.plan_x, 'plan_y', a.plan_y, 'created_at', a.created_at,
        'kommentare', coalesce((select jsonb_agg(jsonb_build_object('text', k.text, 'am', k.created_at,
            'von', coalesce(nullif(trim(coalesce(pr.vorname, '') || ' ' || coalesce(pr.nachname, '')), ''), f.name)) order by k.created_at)
          from aufgaben_kommentare k left join profile pr on pr.id = k.erstellt_von where k.aufgabe_id = a.id), '[]'::jsonb),
        'meldungen', coalesce((select jsonb_agg(jsonb_build_object('art', m.art, 'text', m.text, 'name', m.name, 'am', m.created_at,
            'fotos', jsonb_array_length(m.fotos)) order by m.created_at)
          from nu_meldungen m where m.aufgabe_id = a.id), '[]'::jsonb))
        order by (a.status = 'abgeschlossen'), a.faellig_am nulls last, a.created_at)
      from aufgaben a
      where a.nu_zugang_id = z.id
        and (a.status <> 'abgeschlossen' or a.updated_at > now() - interval '30 days')), '[]'::jsonb));
end $$;

create or replace function nu_portal_melden(p_token text, p_aufgabe bigint, p_art text, p_text text, p_fotos jsonb, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare z nu_zugaenge; a aufgaben; fotos jsonb := coalesce(p_fotos, '[]'::jsonb);
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Link ungültig'; end if;
  select * into z from nu_zugaenge where token = p_token and aktiv;
  if z.id is null then raise exception 'Link ungültig oder abgelaufen'; end if;
  select * into a from aufgaben where id = p_aufgabe and nu_zugang_id = z.id;
  if a.id is null then raise exception 'Eintrag nicht gefunden'; end if;
  if p_art not in ('erledigt', 'frage') then raise exception 'Unbekannte Meldung'; end if;
  if jsonb_typeof(fotos) <> 'array' or jsonb_array_length(fotos) > 6 or length(fotos::text) > 12000000 then
    raise exception 'Bitte höchstens 6 Fotos';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Bitte deinen Namen angeben'; end if;
  if p_art = 'erledigt' then
    if a.status = 'abgeschlossen' then raise exception 'Schon abgeschlossen'; end if;
    if jsonb_array_length(fotos) < 1 then raise exception 'Bitte mindestens ein Foto der Behebung'; end if;
    update aufgaben set status = 'zur_pruefung', behebung_fotos = fotos, vorschlag_am = now(), vorschlag_von = null
      where id = a.id;
  elsif coalesce(trim(p_text), '') = '' then
    raise exception 'Bitte die Frage eingeben';
  end if;
  insert into nu_meldungen (firma_id, aufgabe_id, zugang_id, art, text, fotos, name)
    values (z.firma_id, a.id, z.id, p_art, left(coalesce(p_text, ''), 4000), fotos, left(trim(p_name), 120));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function nu_portal_daten(text), nu_portal_melden(text, bigint, text, text, jsonb, text) from public;
grant execute on function nu_portal_daten(text), nu_portal_melden(text, bigint, text, text, jsonb, text) to anon, authenticated;

-- ── Tägliche Erinnerung (Edge Function nu-erinnerung) ──────────────────────
-- Nachunternehmer bekommen eine Mail mit Link, wenn Einträge morgen fällig oder
-- überfällig sind; ab 3 Tagen Verzug zusätzlich die Bauleitung.
-- Voraussetzung wie bei fristen-erinnerung: pg_cron, pg_net, RESEND_API_KEY.
-- Platzhalter ersetzen und einmal ausführen:
--
-- select cron.schedule('nu-erinnerung', '45 5 * * 1-5', $$
--   select net.http_post(
--     url := 'https://qnbludwskdyupmyjxmql.supabase.co/functions/v1/nu-erinnerung',
--     headers := jsonb_build_object('Authorization', 'Bearer ' || 'DEIN-SERVICE-ROLE-KEY', 'Content-Type', 'application/json'),
--     body := '{}'::jsonb
--   );
-- $$);

notify pgrst, 'reload schema';
