-- Polaris 2.47: Baustellen-Chat
--
-- Jede Baustelle hat einen Chat. Mitglied ist, wer die Baustelle sehen darf
-- (dieselbe Regel wie für die Baustelle selbst). Nachrichten werden nicht
-- gelöscht, sondern ausgeblendet (geloescht_am), damit die Akte vollständig
-- bleibt. Ausblenden darf der Verfasser; Geschäftsführung, Bauleitung und
-- Polier dürfen jede Nachricht ihrer Baustelle ausblenden.
--
-- Setzt supabase-rollen-rechte.sql voraus (baustellen_rolle()). Mehrfach ausführbar;
-- nach einem Update der App einfach erneut ausführen.

create table if not exists baustellen_nachrichten (
  id           bigint generated always as identity primary key,
  firma_id     int not null references firmen(id) on delete cascade default eigene_firma_id(),
  projekt_id   bigint not null references projekte(id) on delete cascade,
  autor_id     uuid references profile(id) on delete set null default auth.uid(),
  autor_name   text not null default '',
  text         text not null default '',
  fotos        jsonb not null default '[]'::jsonb,
  audio        jsonb,
  antwort_auf  bigint references baustellen_nachrichten(id) on delete set null,
  aufgabe_id   bigint references aufgaben(id) on delete set null,
  client_id    uuid,
  created_at   timestamptz not null default now(),
  geloescht_am timestamptz,
  geloescht_von uuid,
  gepusht_am   timestamptz
);
create unique index if not exists baustellen_nachrichten_client_id_key on baustellen_nachrichten (client_id);
create index if not exists baustellen_nachrichten_projekt on baustellen_nachrichten (projekt_id, created_at desc);

-- Stummgeschaltete Baustellen je Person (keine Mitteilungen)
create table if not exists baustellen_chat_stumm (
  profil_id  uuid not null references profile(id) on delete cascade default auth.uid(),
  projekt_id bigint not null references projekte(id) on delete cascade,
  primary key (profil_id, projekt_id)
);

alter table baustellen_nachrichten enable row level security;
alter table baustellen_chat_stumm enable row level security;

-- Sichtbar, wenn die Baustelle sichtbar ist (die Unterabfrage läuft mit den
-- Rechten der Person, also mit den Regeln für projekte)
drop policy if exists baustellen_nachrichten_lesen on baustellen_nachrichten;
create policy baustellen_nachrichten_lesen on baustellen_nachrichten for select to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id));

drop policy if exists baustellen_nachrichten_schreiben on baustellen_nachrichten;
create policy baustellen_nachrichten_schreiben on baustellen_nachrichten for insert to authenticated
  with check (firma_id = eigene_firma_id() and autor_id = auth.uid()
    and exists (select 1 from projekte p where p.id = projekt_id));

-- Ändern nur zum Ausblenden und zum Verknüpfen mit einem Mangel
drop policy if exists baustellen_nachrichten_aendern on baustellen_nachrichten;
create policy baustellen_nachrichten_aendern on baustellen_nachrichten for update to authenticated
  using (firma_id = eigene_firma_id() and exists (select 1 from projekte p where p.id = projekt_id)
    and (autor_id = auth.uid() or baustellen_rolle() in ('geschaeftsfuehrer', 'bauleiter', 'polier')))
  with check (firma_id = eigene_firma_id());

-- Text, Fotos und Verfasser bleiben unverändert
create or replace function baustellen_nachricht_schuetzen()
returns trigger language plpgsql as $$
begin
  if new.text is distinct from old.text or new.fotos is distinct from old.fotos
     or new.audio is distinct from old.audio
     or new.autor_id is distinct from old.autor_id or new.projekt_id is distinct from old.projekt_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Nachrichten lassen sich nicht bearbeiten, nur ausblenden';
  end if;
  if new.geloescht_am is not null and old.geloescht_am is null then new.geloescht_von := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists baustellen_nachricht_schuetzen on baustellen_nachrichten;
create trigger baustellen_nachricht_schuetzen before update on baustellen_nachrichten
  for each row execute function baustellen_nachricht_schuetzen();

drop policy if exists baustellen_chat_stumm_eigen on baustellen_chat_stumm;
create policy baustellen_chat_stumm_eigen on baustellen_chat_stumm for all to authenticated
  using (profil_id = auth.uid()) with check (profil_id = auth.uid());

grant select, insert, update on baustellen_nachrichten to authenticated;
grant select, insert, delete on baustellen_chat_stumm to authenticated;

-- ── Sprachnachrichten (2.48) ──────────────────────────────────────────────
-- audio: { pfad, dauer (Sekunden), typ, abschrift }. Die Datei liegt im
-- privaten Bucket „baustellen-chat“ unter <firma>/<baustelle>/<datei>.
alter table baustellen_nachrichten add column if not exists audio jsonb;

insert into storage.buckets (id, name, public, file_size_limit)
values ('baustellen-chat', 'baustellen-chat', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- Lesen und Hochladen darf, wer die Baustelle im Pfad sehen darf
create or replace function baustellen_chat_pfad_recht(p_name text)
returns boolean language plpgsql stable security invoker set search_path = public as $$
declare teile text[] := string_to_array(p_name, '/'); pid bigint;
begin
  if array_length(teile, 1) < 3 or teile[1] <> eigene_firma_id()::text then return false; end if;
  begin pid := teile[2]::bigint; exception when others then return false; end;
  return exists (select 1 from projekte p where p.id = pid);
end $$;
grant execute on function baustellen_chat_pfad_recht(text) to authenticated;

drop policy if exists baustellen_chat_dateien_lesen on storage.objects;
create policy baustellen_chat_dateien_lesen on storage.objects for select to authenticated
  using (bucket_id = 'baustellen-chat' and baustellen_chat_pfad_recht(name));
drop policy if exists baustellen_chat_dateien_hochladen on storage.objects;
create policy baustellen_chat_dateien_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'baustellen-chat' and baustellen_chat_pfad_recht(name));

-- Live-Anzeige neuer Nachrichten
do $$ begin
  alter publication supabase_realtime add table baustellen_nachrichten;
exception when duplicate_object then null; when undefined_object then null; end $$;

notify pgrst, 'reload schema';
