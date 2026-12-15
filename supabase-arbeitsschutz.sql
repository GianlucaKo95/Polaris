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
