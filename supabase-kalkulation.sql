-- ═══════════════════════════════════════════════════════════════════════
-- KI-Kalkulation: Stammpositionen mit Rezeptur je Einheit
-- ═══════════════════════════════════════════════════════════════════════
-- Einmalig im Supabase SQL-Editor ausführen. Idempotent.
--
-- stammpositionen: firmeneigene Leistungspositionen mit Rezeptur je
-- Mengeneinheit (siehe polier_pro/src/lib/stammpositionen.js). Liegt wie
-- einheitspreise/kalkulationspreise als JSON am Firmen-Datensatz — die
-- bestehenden RLS-Regeln für firmen gelten damit unverändert.
--
-- standard_zuschlaege wird hier nur zur Sicherheit mit angelegt (falls in
-- einer Installation noch nicht vorhanden); die App liest die Spalte seit
-- diesem Stand auch tatsächlich beim Laden der Firma.

alter table firmen add column if not exists stammpositionen jsonb not null default '[]'::jsonb;
alter table firmen add column if not exists standard_zuschlaege jsonb;

-- ── Nachträge und interne Freigabe (Polaris 1.50) ─────────────────────────
-- nachtrag_zu: Bezug eines Nachtragsangebots auf den Auftrag (angenommenes
-- Angebot), dessen Urkalkulation der KI-Assistent zuerst verwendet.
-- interne_freigabe: { status: angefragt|freigegeben|zurueckgewiesen|geaendert,
-- von, am, notiz } — Polier reicht ein, GF/Administrator gibt frei.
-- Typ von nachtrag_zu folgt dem Typ von angebote.id (bigint oder uuid).
do $$
declare id_typ text;
begin
  select data_type into id_typ from information_schema.columns
    where table_schema = 'public' and table_name = 'angebote' and column_name = 'id';
  execute format('alter table angebote add column if not exists nachtrag_zu %s', coalesce(id_typ, 'bigint'));
end $$;
alter table angebote add column if not exists interne_freigabe jsonb;

-- Poliere dürfen Angebote ihrer Firma lesen, anlegen und (solange nicht
-- digital angenommen/gesperrt) ändern. Zusätzliche Policies — die
-- bestehenden für Administrator/Geschäftsführer bleiben unverändert.
-- Hinweis: Freigabe und Kundenlink werden in der App gesperrt; wer das auch
-- serverseitig erzwingen will, braucht einen Trigger auf interne_freigabe.
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'angebote' and policyname = 'angebote_polier_lesen') then
    create policy "angebote_polier_lesen" on angebote for select using (
      eigene_rolle() = 'polier'
      and projekt_id in (select id from projekte where firma_id = eigene_firma_id()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'angebote' and policyname = 'angebote_polier_anlegen') then
    create policy "angebote_polier_anlegen" on angebote for insert with check (
      eigene_rolle() = 'polier'
      and projekt_id in (select id from projekte where firma_id = eigene_firma_id()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'angebote' and policyname = 'angebote_polier_aendern') then
    create policy "angebote_polier_aendern" on angebote for update using (
      eigene_rolle() = 'polier' and coalesce(gesperrt, false) = false
      and projekt_id in (select id from projekte where firma_id = eigene_firma_id()));
  end if;
end $$;

-- ── Freigaberegeln (Polaris 1.51) ─────────────────────────────────────────
-- angebot_regeln: { kompetenzgrenzePolier, rotErfordertFreigabe,
-- manuellePreiseErfordernFreigabe } — siehe src/lib/angebotRegeln.js.
alter table firmen add column if not exists angebot_regeln jsonb;

-- ── Kalkulationsgrundlagen (Polaris 1.52) ─────────────────────────────────
-- { mittellohn: {...}, geraete: [...] } — siehe src/lib/kalkulationsgrundlagen.js
alter table firmen add column if not exists kalkulationsgrundlagen jsonb;

-- ── Endsummenkalkulation und Nachtragsmanagement (Polaris 1.53) ───────────
alter table angebote add column if not exists endsumme jsonb;
alter table angebote add column if not exists nachtrag_info jsonb;

-- ── Stunden je LV-Position (Polaris 1.55) ─────────────────────────────────
-- Der Polier verteilt die Tagesstunden auf die Positionen der beauftragten
-- Angebote (views/LeistungView.jsx). position_id als Text, weil Positions-
-- IDs in angebote.positionen clientseitig vergeben werden.
do $$
declare id_typ text;
begin
  select data_type into id_typ from information_schema.columns
    where table_schema = 'public' and table_name = 'angebote' and column_name = 'id';
  execute format($f$
    create table if not exists stunden_positionen (
      id           bigserial primary key,
      projekt_id   int references projekte(id) on delete cascade,
      angebot_id   %s,
      position_id  text not null,
      datum        date not null,
      stunden      numeric(8,2) not null default 0,
      erfasst_von  uuid default auth.uid(),
      created_at   timestamptz default now()
    )$f$, coalesce(id_typ, 'bigint'));
end $$;
create index if not exists stunden_positionen_projekt on stunden_positionen(projekt_id, datum);
alter table stunden_positionen enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'stunden_positionen' and policyname = 'stunden_positionen_firma') then
    create policy "stunden_positionen_firma" on stunden_positionen for all using (
      projekt_id in (select id from projekte where firma_id = eigene_firma_id())
      and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier')
    ) with check (
      projekt_id in (select id from projekte where firma_id = eigene_firma_id())
      and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier')
    );
  end if;
end $$;

-- ── CO₂-Faktoren der Firma (Polaris 1.63, lib/co2.js) ──────────────────
alter table firmen add column if not exists co2_faktoren jsonb not null default '[]'::jsonb;

-- ── Lohnvorerfassung (Polaris 1.64, lib/lohnvorerfassung.js) ────────────
alter table firmen add column if not exists lohn_einstellungen jsonb;
create table if not exists lohn_monat (
  id          bigserial primary key,
  firma_id    int not null references firmen(id) on delete cascade,
  monat       date not null,                 -- immer der 1. des Monats
  profil_id   uuid not null references profile(id) on delete cascade,
  eingaben    jsonb not null default '{}'::jsonb,  -- schlechtwetter, erschwernis, ausloese
  updated_at  timestamptz default now(),
  unique (firma_id, monat, profil_id)
);
alter table lohn_monat enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'lohn_monat' and policyname = 'lohn_monat_firma') then
    create policy "lohn_monat_firma" on lohn_monat for all using (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter')
    ) with check (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter')
    );
  end if;
end $$;

-- ── Finanz-Nebenbuch (Polaris 1.65, lib/fibu.js) ─────────────────────────
alter table rechnungen add column if not exists zahlungen jsonb not null default '[]'::jsonb;
alter table rechnungen add column if not exists mahnungen jsonb not null default '[]'::jsonb;
alter table rechnungen add column if not exists faellig_am date;
create table if not exists eingangsrechnungen (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  projekt_id      bigint references projekte(id) on delete set null,
  lieferant       text not null,
  rechnungsnr     text default '',
  datum           date not null,
  faellig_am      date,
  netto           numeric(12,2),
  ust_satz        numeric(5,2) default 19,
  brutto          numeric(12,2) not null,
  konto           text,
  kreditorenkonto text,
  bauleistung     boolean default false,   -- Subunternehmer-Bauleistung (§ 48 EStG)
  freistellung    boolean default false,   -- Freistellungsbescheinigung liegt vor
  skonto_prozent  numeric(5,2),
  skonto_tage     int,
  status          text default 'offen',
  zahlungen       jsonb not null default '[]'::jsonb,
  notiz           text default '',
  erfasst_von     uuid default auth.uid(),
  created_at      timestamptz default now()
);
create index if not exists eingangsrechnungen_firma on eingangsrechnungen(firma_id, datum);
alter table eingangsrechnungen enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'eingangsrechnungen' and policyname = 'eingangsrechnungen_firma') then
    create policy "eingangsrechnungen_firma" on eingangsrechnungen for all using (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer')
    ) with check (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer')
    );
  end if;
end $$;

-- ═══ Geräteverwaltung (1.71) ═══════════════════════════════════════════
-- Inventar mit Standort, Prüffristen, Wartung und Einsatzhistorie (für die
-- interne Gerätemiete je Baustelle). Logik: src/lib/geraete.js.
create table if not exists geraete (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  inventarnr      text default '',
  bezeichnung     text not null,
  kategorie       text default '',
  grundlage_id    bigint,                       -- Gerät aus firmen.kalkulationsgrundlagen.geraete (BGL-Stundensatz)
  tagessatz       numeric(10,2),                -- interne Miete € je Arbeitstag; leer = Stundensatz × stunden_je_tag
  stunden_je_tag  numeric(4,1) default 8,
  status          text not null default 'verfuegbar',  -- verfuegbar | einsatz | werkstatt | ausgemustert
  projekt_id      bigint references projekte(id) on delete set null,
  pruefungen      jsonb not null default '[]'::jsonb,  -- [{ art, intervall_monate, zuletzt }]
  wartungen       jsonb not null default '[]'::jsonb,  -- [{ datum, text, kosten }]
  einsaetze       jsonb not null default '[]'::jsonb,  -- [{ projekt_id, von, bis }]
  notiz           text default '',
  created_at      timestamptz default now()
);
create index if not exists geraete_firma on geraete(firma_id);
alter table geraete enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'geraete' and policyname = 'geraete_lesen') then
    create policy "geraete_lesen" on geraete for select using (firma_id = eigene_firma_id());
  end if;
  -- Umsetzen und Prüfung eintragen dürfen auch Bauleiter und Polier
  if not exists (select 1 from pg_policies where tablename = 'geraete' and policyname = 'geraete_schreiben') then
    create policy "geraete_schreiben" on geraete for all using (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier')
    ) with check (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier')
    );
  end if;
end $$;

-- ═══ Regieberichte / Stundenlohnzettel (1.72) ═══════════════════════════
-- § 15 VOB/B: Personal, Geräte, Material je Tag, Unterschrift des AG,
-- Rückgabefrist 6 Werktage. Logik: src/lib/regie.js.
alter table firmen add column if not exists regie_einstellungen jsonb;   -- { lohnsaetze: [{ bez, satz }], materialZuschlag, fristWerktage }
create table if not exists regieberichte (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  projekt_id      bigint not null references projekte(id) on delete cascade,
  nummer          int not null,
  datum           date not null,
  beschreibung    text default '',
  angeordnet_von  text default '',
  personal        jsonb not null default '[]'::jsonb,
  geraete         jsonb not null default '[]'::jsonb,
  material        jsonb not null default '[]'::jsonb,
  status          text not null default 'entwurf',     -- entwurf | eingereicht | unterschrieben | beanstandet
  eingereicht_am  date,
  unterschrift    jsonb,                                -- { name, am, bild (PNG als data-URL) }
  beanstandung    text default '',
  abgerechnet_in  jsonb,                                -- { angebot_id, am }
  erstellt_von    uuid default auth.uid(),
  created_at      timestamptz default now(),
  unique (projekt_id, nummer)
);
create index if not exists regieberichte_projekt on regieberichte(projekt_id, datum);
alter table regieberichte enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'regieberichte' and policyname = 'regieberichte_lesen') then
    create policy "regieberichte_lesen" on regieberichte for select using (firma_id = eigene_firma_id());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'regieberichte' and policyname = 'regieberichte_schreiben') then
    create policy "regieberichte_schreiben" on regieberichte for all using (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter')
    ) with check (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter')
      and projekt_id in (select id from projekte where firma_id = eigene_firma_id())
    );
  end if;
end $$;

-- ═══ Personal- und Geräteplanung (1.73) ═════════════════════════════════
-- Je Ressource (Kolonne nach Namen oder Gerät) und Kalenderwoche eine
-- Baustelle. Logik: src/lib/planung.js.
create table if not exists einsatzplan (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  art             text not null,                 -- kolonne | geraet
  ressource       text not null,                 -- "kolonne:<name klein>" | "geraet:<id>"
  ressource_name  text default '',
  projekt_id      bigint not null references projekte(id) on delete cascade,
  woche           date not null,                 -- Montag der Kalenderwoche
  notiz           text default '',
  created_at      timestamptz default now(),
  unique (firma_id, ressource, woche)
);
create index if not exists einsatzplan_woche on einsatzplan(firma_id, woche);
alter table einsatzplan enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'einsatzplan' and policyname = 'einsatzplan_lesen') then
    create policy "einsatzplan_lesen" on einsatzplan for select using (firma_id = eigene_firma_id());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'einsatzplan' and policyname = 'einsatzplan_schreiben') then
    create policy "einsatzplan_schreiben" on einsatzplan for all using (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter')
    ) with check (
      firma_id = eigene_firma_id() and eigene_rolle() in ('administrator','geschaeftsfuehrer','bauleiter')
      and projekt_id in (select id from projekte where firma_id = eigene_firma_id())
    );
  end if;
end $$;

-- ═══ Sicherheiten und Fristen (1.74) ════════════════════════════════════
-- Bürgschaften und Bareinbehalte (gestellt an AG / erhalten von NU) sowie
-- Gewährleistungs- und Vertragsfristen je Baustelle. Logik: src/lib/fristen.js.
create table if not exists sicherheiten (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  projekt_id      bigint references projekte(id) on delete set null,
  art             text not null,                  -- vertragserfuellung | gewaehrleistung | vorauszahlung | abschlag | einbehalt
  richtung        text not null default 'gestellt',  -- gestellt (an AG) | erhalten (von NU)
  partner         text default '',
  aussteller      text default '',                -- Bank / Kreditversicherer
  nummer          text default '',
  betrag          numeric(12,2),
  prozent         numeric(5,2),
  ausgestellt_am  date,
  befristet_bis   date,
  rueckgabe_am    date,                           -- vereinbarter Rückgabezeitpunkt (sonst nach VOB/B berechnet)
  status          text not null default 'gestellt',  -- gestellt | zurueckgefordert | zurueck
  aval_prozent    numeric(5,3),
  notiz           text default '',
  created_at      timestamptz default now()
);
create table if not exists fristen (
  id              bigserial primary key,
  firma_id        int not null references firmen(id) on delete cascade,
  projekt_id      bigint references projekte(id) on delete set null,
  art             text not null default 'sonstig',   -- gewaehrleistung | abnahme | schlusszahlung | vertrag | sonstig
  titel           text default '',
  datum           date,                           -- Termin (bei Gewährleistung: abweichend vereinbartes Ende)
  abnahme_am      date,
  jahre           numeric(4,1) default 4,
  erinnerung_tage int default 30,
  erledigt_am     date,
  notiz           text default '',
  created_at      timestamptz default now()
);
alter table sicherheiten enable row level security;
alter table fristen enable row level security;
do $$
declare t text;
begin
  foreach t in array array['sicherheiten','fristen'] loop
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_firma') then
      execute format('create policy %I on %I for all using (firma_id = eigene_firma_id() and eigene_rolle() in (''administrator'',''geschaeftsfuehrer'',''bauleiter'')) with check (firma_id = eigene_firma_id() and eigene_rolle() in (''administrator'',''geschaeftsfuehrer'',''bauleiter''))', t || '_firma', t);
    end if;
  end loop;
end $$;

-- ═══ Preisstand je Angebot und Urkalkulation (1.75) ════════════════════
-- Kopie der Kalkulationspreise, des Mittellohns und der Zuschläge im
-- Angebot (lib/preisstand.js). Ab Annahme ist er die Urkalkulation: der
-- Trigger hält ihn fest, auch wenn ein Client ihn noch überschreiben will.
alter table angebote add column if not exists preisstand jsonb;
create or replace function angebote_urkalkulation_festhalten() returns trigger language plpgsql as $$
begin
  if old.status = 'angenommen' and old.preisstand is not null then
    new.preisstand := old.preisstand;
    if new.preisstand ->> 'eingefroren_am' is null then
      new.preisstand := jsonb_set(new.preisstand, '{eingefroren_am}', to_jsonb(to_char(now(), 'YYYY-MM-DD')));
    end if;
  elsif new.status = 'angenommen' and new.preisstand is not null and new.preisstand ->> 'eingefroren_am' is null then
    new.preisstand := jsonb_set(new.preisstand, '{eingefroren_am}', to_jsonb(to_char(now(), 'YYYY-MM-DD')));
  end if;
  return new;
end $$;
drop trigger if exists angebote_urkalkulation on angebote;
create trigger angebote_urkalkulation before update on angebote
  for each row execute function angebote_urkalkulation_festhalten();

-- ═══ Abnahme je Baustelle und E-Mail-Erinnerung (1.77) ═══════════════════
-- Abnahme (§ 12 VOB/B, § 640 BGB): Beginn der Gewährleistung und Grundlage
-- für die Rückgabe der Bürgschaften (src/lib/fristen.js). Fehlt sie, rechnet
-- Polaris ersatzweise mit abschluss_datum.
alter table projekte add column if not exists abnahme_datum date;
alter table projekte add column if not exists abnahme_art text;          -- foermlich | fiktiv | schluessig | teil
alter table projekte add column if not exists abnahme_vorbehalte text default '';

-- Erinnerung per E-Mail (Edge Function fristen-erinnerung, src/lib/erinnerung.js)
alter table firmen add column if not exists erinnerung_einstellungen jsonb;   -- { aktiv, rhythmus, rollen, vorlaufTage }
alter table profile add column if not exists erinnerung_email boolean default true;
create table if not exists erinnerung_log (
  id          bigint generated always as identity primary key,
  firma_id    int not null references firmen(id) on delete cascade,
  tag         date not null,
  schluessel  jsonb not null default '[]'::jsonb,   -- gemeldete Punkte, damit "nur Neues" funktioniert
  empfaenger  int default 0,
  fehler      jsonb,
  created_at  timestamptz default now(),
  unique (firma_id, tag)
);
alter table erinnerung_log enable row level security;
-- Bewusst keine Policies: nur die Edge Function (service_role) liest und schreibt.

-- Täglicher Lauf um 06:30 Uhr deutscher Winterzeit (05:30 UTC; im Sommer 07:30 Uhr).
-- Voraussetzung: Extensions pg_cron und pg_net aktiv (Dashboard → Database → Extensions).
-- Platzhalter ersetzen und einmal ausführen:
--
-- select cron.schedule('fristen-erinnerung', '30 5 * * *', $$
--   select net.http_post(
--     url := 'https://qnbludwskdyupmyjxmql.supabase.co/functions/v1/fristen-erinnerung',
--     headers := jsonb_build_object('Authorization', 'Bearer ' || 'DEIN-SERVICE-ROLE-KEY', 'Content-Type', 'application/json'),
--     body := '{}'::jsonb
--   );
-- $$);

-- ═══ Regiesätze je Baustelle und Unterschrift per Link (1.78) ══════════
-- Eigene Verrechnungssätze einer Baustelle (z. B. aus dem LV), null = Sätze der Firma
alter table projekte add column if not exists regie_saetze jsonb;   -- { lohnsaetze: [{ bez, satz }], materialZuschlag, fristWerktage }

-- Link für den Auftraggeber: einmal gültig, läuft nach 14 Tagen ab
alter table regieberichte add column if not exists freigabe_token text;
alter table regieberichte add column if not exists freigabe_bis timestamptz;
create unique index if not exists regieberichte_freigabe_token on regieberichte(freigabe_token) where freigabe_token is not null;

-- Liefert genau den Bericht zum Token, ohne interne Felder (keine IDs, kein Token)
create or replace function public.regie_freigabe_daten(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  b regieberichte;
  p projekte;
  f firmen;
  e jsonb;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into b from regieberichte where freigabe_token = p_token;
  if not found then return null; end if;
  select * into p from projekte where id = b.projekt_id;
  select * into f from firmen where id = b.firma_id;
  e := coalesce(f.regie_einstellungen, '{}'::jsonb) || coalesce(p.regie_saetze, '{}'::jsonb);
  return jsonb_build_object(
    'bericht', jsonb_build_object(
      'nummer', b.nummer, 'datum', b.datum, 'beschreibung', b.beschreibung, 'angeordnet_von', b.angeordnet_von,
      'personal', b.personal, 'geraete', b.geraete, 'material', b.material,
      'status', b.status, 'eingereicht_am', b.eingereicht_am, 'freigabe_bis', b.freigabe_bis,
      'unterschrift', case when b.unterschrift is null then null else b.unterschrift - 'bild' end,
      'abgerechnet_in', case when b.abgerechnet_in is null then null else jsonb_build_object('am', b.abgerechnet_in->'am') end),
    'projekt', jsonb_build_object('name', p.name, 'ort', p.ort),
    'firma', jsonb_build_object('name', f.name),
    'einst', jsonb_build_object('materialZuschlag', coalesce((e->>'materialZuschlag')::numeric, 0),
                                'fristWerktage', coalesce((e->>'fristWerktage')::int, 6)));
end $$;

-- Unterschreiben oder beanstanden; dieselben Regeln wie freigabeEntscheiden in src/lib/regie.js.
-- Danach ist der Token verbraucht.
create or replace function public.regie_freigabe_entscheiden(
  p_token text, p_entscheidung text, p_name text, p_signatur text default null, p_grund text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  b regieberichte;
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Link nicht gültig'; end if;
  select * into b from regieberichte where freigabe_token = p_token for update;
  if not found then raise exception 'Link nicht gültig'; end if;
  if b.abgerechnet_in is not null then raise exception 'Der Bericht ist bereits abgerechnet'; end if;
  if b.status <> 'eingereicht' then raise exception 'Der Bericht wurde bereits beantwortet'; end if;
  if b.freigabe_bis is null or b.freigabe_bis < now() then raise exception 'Der Link ist abgelaufen'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Bitte den eigenen Namen eintragen'; end if;

  if p_entscheidung = 'unterschreiben' then
    if p_signatur is null or p_signatur not like 'data:image/png;base64,%' or length(p_signatur) > 400000 then
      raise exception 'Bitte im Feld unterschreiben';
    end if;
    update regieberichte set status = 'unterschrieben', freigabe_token = null, freigabe_bis = null,
      unterschrift = jsonb_build_object('name', left(trim(p_name), 120), 'am', now(), 'bild', p_signatur, 'per', 'link')
      where id = b.id;
  elsif p_entscheidung = 'beanstanden' then
    if coalesce(trim(p_grund), '') = '' then raise exception 'Bitte kurz beschreiben, was nicht stimmt'; end if;
    update regieberichte set status = 'beanstandet', freigabe_token = null, freigabe_bis = null,
      beanstandung = left(trim(p_grund), 2000) || ' (' || left(trim(p_name), 120) || ')'
      where id = b.id;
  else
    raise exception 'Unbekannte Entscheidung';
  end if;
  return case when p_entscheidung = 'unterschreiben' then 'unterschrieben' else 'beanstandet' end;
end $$;

revoke all on function public.regie_freigabe_daten(text) from public;
revoke all on function public.regie_freigabe_entscheiden(text, text, text, text, text) from public;
grant execute on function public.regie_freigabe_daten(text) to anon, authenticated;
grant execute on function public.regie_freigabe_entscheiden(text, text, text, text, text) to anon, authenticated;

-- ═══ Angebotsschreiben und Submission (1.89) ═══════════════════════════
-- Anschreiben mit Annahmen, Ausschlüssen, Zahlungsbedingungen (lib/anschreiben.js)
alter table angebote add column if not exists anschreiben jsonb;
-- Submissionsergebnis bzw. Bestbieter bei verlorenen Angeboten (lib/submission.js)
alter table angebote add column if not exists submission jsonb;

-- ═══ Disposition tagesgenau (2.29) ═══════════════════════════════════════════
-- Einsatzplan je Ressource und Kalenderwoche mit Wochentagen (Bitmaske:
-- Mo = 1, Di = 2, Mi = 4, Do = 8, Fr = 16). Eine Kolonne kann so Mo–Mi auf
-- Baustelle A und Do–Fr auf Baustelle B stehen. Je Ressource und Tag höchstens
-- eine Baustelle (Trigger statt der bisherigen Eindeutigkeit je Woche).
-- Bestehende Zeilen gelten als ganze Woche. Mehrfach ausführbar.

alter table einsatzplan add column if not exists tage smallint not null default 31;
alter table einsatzplan drop constraint if exists einsatzplan_tage_check;
alter table einsatzplan add constraint einsatzplan_tage_check check (tage between 1 and 31);
alter table einsatzplan drop constraint if exists einsatzplan_firma_id_ressource_woche_key;
create index if not exists einsatzplan_ressource on einsatzplan(firma_id, ressource, woche);

create or replace function einsatzplan_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
declare belegt int;
begin
  if extract(isodow from new.woche) <> 1 then raise exception 'Die Woche muss mit einem Montag angegeben werden'; end if;
  -- gleichzeitige Zuweisungen derselben Ressource nacheinander prüfen
  perform pg_advisory_xact_lock(hashtext(new.firma_id::text || '|' || new.ressource || '|' || new.woche::text));
  select bit_or(tage) into belegt from einsatzplan
   where firma_id = new.firma_id and ressource = new.ressource and woche = new.woche and id is distinct from new.id;
  if coalesce(belegt, 0) & new.tage <> 0 then
    raise exception '% ist an diesen Tagen schon verplant', coalesce(nullif(new.ressource_name, ''), new.ressource);
  end if;
  return new;
end $$;
drop trigger if exists einsatzplan_pruefen on einsatzplan;
create trigger einsatzplan_pruefen before insert or update on einsatzplan
  for each row execute function einsatzplan_pruefen();

-- ═══ Arbeitsschutz (2.32) ════════════════════════════════════════════════════
-- Qualifikationen je Person mit Ablauf, Unterweisungen mit Unterschrift der
-- Teilnehmer, Gefährdungsbeurteilung je Baustelle. Büro (Admin, GF, Bauleitung)
-- pflegt Qualifikationen und Gefährdungsbeurteilungen; Polier und Vorarbeiter
-- führen Unterweisungen durch. Abgeschlossene Unterweisungen und freigegebene
-- Beurteilungen bleiben als Nachweis unverändert. Mehrfach ausführbar.

create table if not exists as_qualifikationen (
  id            bigserial primary key,
  firma_id      int not null references firmen(id) on delete cascade,
  person        text not null,
  art           text not null default 'sonstiges',
  bezeichnung   text default '',
  erworben_am   date,
  gueltig_bis   date,
  notiz         text default '',
  created_at    timestamptz default now()
);
create index if not exists as_qualifikationen_firma on as_qualifikationen(firma_id, gueltig_bis);

create table if not exists as_unterweisungen (
  id                 bigserial primary key,
  firma_id           int not null references firmen(id) on delete cascade,
  projekt_id         bigint references projekte(id) on delete set null,
  thema              text not null,
  vorlage            text default '',
  jaehrlich          boolean not null default false,
  punkte             jsonb not null default '[]'::jsonb,
  teilnehmer         jsonb not null default '[]'::jsonb,     -- [{ name, unterschrift (PNG als data-URL), bestaetigt, zeit }]
  datum              date,
  durchgefuehrt_von  text default '',
  abgeschlossen      boolean not null default false,
  created_by         uuid default auth.uid(),
  created_at         timestamptz default now()
);
create index if not exists as_unterweisungen_firma on as_unterweisungen(firma_id, datum);

create table if not exists as_gefaehrdungen (
  id                bigserial primary key,
  firma_id          int not null references firmen(id) on delete cascade,
  projekt_id        bigint references projekte(id) on delete cascade,
  datum             date default current_date,
  taetigkeiten      jsonb not null default '[]'::jsonb,
  status            text not null default 'entwurf' check (status in ('entwurf','freigegeben')),
  freigegeben_am    timestamptz,
  freigegeben_von   uuid,
  freigegeben_name  text,
  notiz             text default '',
  created_at        timestamptz default now()
);
create index if not exists as_gefaehrdungen_projekt on as_gefaehrdungen(firma_id, projekt_id);

-- Unterweisung: abgeschlossen = unveränderlich, Größe begrenzt, Baustelle der Firma
create or replace function as_unterweisung_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.abgeschlossen then raise exception 'Eine abgeschlossene Unterweisung bleibt als Nachweis unverändert'; end if;
  if jsonb_typeof(new.teilnehmer) <> 'array' or jsonb_typeof(new.punkte) <> 'array' then raise exception 'Unterweisung ungültig'; end if;
  if length(new.teilnehmer::text) > 3000000 then raise exception 'Zu viele oder zu große Unterschriften'; end if;
  if new.projekt_id is not null and not exists (select 1 from projekte where id = new.projekt_id and firma_id = new.firma_id) then
    raise exception 'Die Baustelle gehört nicht zur Firma';
  end if;
  if new.abgeschlossen and (new.datum is null or jsonb_array_length(new.teilnehmer) = 0) then
    raise exception 'Zum Abschließen braucht die Unterweisung ein Datum und Teilnehmer';
  end if;
  return new;
end $$;
drop trigger if exists as_unterweisungen_pruefen on as_unterweisungen;
create trigger as_unterweisungen_pruefen before insert or update on as_unterweisungen
  for each row execute function as_unterweisung_pruefen();

-- Gefährdungsbeurteilung: Freigabe mit Zeit und Person, danach unverändert
create or replace function as_gefaehrdung_pruefen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'freigegeben' then
    -- erlaubt bleibt nur, umgesetzte Maßnahmen abzuhaken
    if new.status <> 'freigegeben' or new.projekt_id is distinct from old.projekt_id or new.notiz is distinct from old.notiz
       or (select jsonb_agg(jsonb_set(t, '{gefaehrdungen}', (select coalesce(jsonb_agg(jsonb_set(g, '{massnahmen}', (select coalesce(jsonb_agg(m - 'erledigt'), '[]') from jsonb_array_elements(g->'massnahmen') m))), '[]') from jsonb_array_elements(t->'gefaehrdungen') g))) from jsonb_array_elements(new.taetigkeiten) t)
          is distinct from
          (select jsonb_agg(jsonb_set(t, '{gefaehrdungen}', (select coalesce(jsonb_agg(jsonb_set(g, '{massnahmen}', (select coalesce(jsonb_agg(m - 'erledigt'), '[]') from jsonb_array_elements(g->'massnahmen') m))), '[]') from jsonb_array_elements(t->'gefaehrdungen') g))) from jsonb_array_elements(old.taetigkeiten) t) then
      raise exception 'Die freigegebene Gefährdungsbeurteilung bleibt unverändert; für Änderungen eine neue Fassung anlegen';
    end if;
    new.freigegeben_am := old.freigegeben_am; new.freigegeben_von := old.freigegeben_von; new.freigegeben_name := old.freigegeben_name;
    return new;
  end if;
  if new.status = 'freigegeben' then
    new.freigegeben_am := now(); new.freigegeben_von := auth.uid();
    new.freigegeben_name := (select trim(coalesce(vorname,'') || ' ' || coalesce(nachname,'')) from profile where id = auth.uid());
  end if;
  if new.projekt_id is not null and not exists (select 1 from projekte where id = new.projekt_id and firma_id = new.firma_id) then
    raise exception 'Die Baustelle gehört nicht zur Firma';
  end if;
  return new;
end $$;
drop trigger if exists as_gefaehrdungen_pruefen on as_gefaehrdungen;
create trigger as_gefaehrdungen_pruefen before insert or update on as_gefaehrdungen
  for each row execute function as_gefaehrdung_pruefen();

alter table as_qualifikationen enable row level security;
alter table as_unterweisungen enable row level security;
alter table as_gefaehrdungen enable row level security;

drop policy if exists as_q_lesen on as_qualifikationen;
create policy as_q_lesen on as_qualifikationen for select using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'));
drop policy if exists as_q_schreiben on as_qualifikationen;
create policy as_q_schreiben on as_qualifikationen for all using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter'));

drop policy if exists as_u_lesen on as_unterweisungen;
create policy as_u_lesen on as_unterweisungen for select using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'));
drop policy if exists as_u_anlegen on as_unterweisungen;
create policy as_u_anlegen on as_unterweisungen for insert with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'));
drop policy if exists as_u_aendern on as_unterweisungen;
create policy as_u_aendern on as_unterweisungen for update using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'))
  with check (firma_id = eigene_firma_id());
drop policy if exists as_u_loeschen on as_unterweisungen;
create policy as_u_loeschen on as_unterweisungen for delete using (firma_id = eigene_firma_id() and not abgeschlossen and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'));

drop policy if exists as_g_lesen on as_gefaehrdungen;
create policy as_g_lesen on as_gefaehrdungen for select using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter','polier','vorarbeiter'));
drop policy if exists as_g_schreiben on as_gefaehrdungen;
create policy as_g_schreiben on as_gefaehrdungen for all using (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter'))
  with check (firma_id = eigene_firma_id() and eigene_rolle()::text in ('administrator','geschaeftsfuehrer','bauleiter'));
-- Polier darf umgesetzte Maßnahmen abhaken (der Trigger lässt bei freigegebenen nur das zu)
drop policy if exists as_g_abhaken on as_gefaehrdungen;
create policy as_g_abhaken on as_gefaehrdungen for update using (firma_id = eigene_firma_id() and status = 'freigegeben' and eigene_rolle()::text in ('polier','vorarbeiter'))
  with check (firma_id = eigene_firma_id() and status = 'freigegeben');

grant select, insert, update, delete on as_qualifikationen, as_unterweisungen, as_gefaehrdungen to authenticated;
grant usage on sequence as_qualifikationen_id_seq, as_unterweisungen_id_seq, as_gefaehrdungen_id_seq to authenticated;

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
