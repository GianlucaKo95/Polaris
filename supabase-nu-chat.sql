-- Polaris 2.51: Chat-Kanal je Nachunternehmer
--
-- Neben dem internen Baustellen-Chat gibt es für jeden Nachunternehmer-
-- Zugang einen eigenen Kanal. Darin schreiben die eigenen Leute in der App
-- und der Nachunternehmer über seinen Link (ohne Konto). Interne Nachrichten
-- (nu_zugang_id leer) sieht der Nachunternehmer nie.
--
-- Setzt supabase-baustellen-chat.sql und supabase-nachunternehmer.sql voraus.
-- Mehrfach ausführbar.

alter table baustellen_nachrichten add column if not exists nu_zugang_id uuid references nu_zugaenge(id) on delete cascade;
alter table baustellen_nachrichten add column if not exists von_nu boolean not null default false;
create index if not exists baustellen_nachrichten_nu on baustellen_nachrichten (nu_zugang_id, created_at desc);

-- Wann der Nachunternehmer zuletzt per E-Mail auf neue Nachrichten hingewiesen wurde
alter table nu_zugaenge add column if not exists chat_benachrichtigt_am timestamptz;

-- Ein Nachunternehmer-Kanal gehört immer zur Baustelle seines Zugangs
create or replace function baustellen_nachricht_kanal_pruefen()
returns trigger language plpgsql as $$
begin
  if new.nu_zugang_id is not null and not exists (
    select 1 from nu_zugaenge z where z.id = new.nu_zugang_id and z.projekt_id = new.projekt_id and z.firma_id = new.firma_id) then
    raise exception 'Nachunternehmer gehört nicht zu dieser Baustelle';
  end if;
  return new;
end $$;
drop trigger if exists baustellen_nachricht_kanal_pruefen on baustellen_nachrichten;
create trigger baustellen_nachricht_kanal_pruefen before insert on baustellen_nachrichten
  for each row execute function baustellen_nachricht_kanal_pruefen();

-- ── Portal ohne Konto ─────────────────────────────────────────────────────
create or replace function nu_portal_nachrichten(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare z nu_zugaenge;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into z from nu_zugaenge where token = p_token and aktiv;
  if z.id is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'text', n.text, 'fotos', n.fotos, 'autor_name', n.autor_name,
      'von_nu', n.von_nu, 'created_at', n.created_at, 'ausgeblendet', n.geloescht_am is not null) order by n.created_at)
    from (select * from baustellen_nachrichten where nu_zugang_id = z.id order by created_at desc limit 200) n), '[]'::jsonb);
end $$;

create or replace function nu_portal_nachricht_senden(p_token text, p_text text, p_fotos jsonb, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare z nu_zugaenge; fotos jsonb := coalesce(p_fotos, '[]'::jsonb); neu bigint;
begin
  if p_token is null or length(p_token) < 32 then raise exception 'Link ungültig'; end if;
  select * into z from nu_zugaenge where token = p_token and aktiv;
  if z.id is null then raise exception 'Link ungültig oder abgelaufen'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Bitte deinen Namen angeben'; end if;
  if coalesce(trim(p_text), '') = '' and jsonb_array_length(fotos) = 0 then raise exception 'Leere Nachricht'; end if;
  if jsonb_typeof(fotos) <> 'array' or jsonb_array_length(fotos) > 6 or length(fotos::text) > 12000000 then raise exception 'Bitte höchstens 6 Fotos'; end if;
  -- Schutz gegen Dauerfeuer über den Link: höchstens 30 Nachrichten in 10 Minuten
  if (select count(*) from baustellen_nachrichten where nu_zugang_id = z.id and von_nu and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Zu viele Nachrichten, bitte kurz warten';
  end if;
  insert into baustellen_nachrichten (firma_id, projekt_id, autor_id, autor_name, text, fotos, nu_zugang_id, von_nu)
    values (z.firma_id, z.projekt_id, null, left(trim(p_name), 80) || ' (' || z.name || ')', left(coalesce(p_text, ''), 4000), fotos, z.id, true)
    returning id into neu;
  return jsonb_build_object('ok', true, 'id', neu);
end $$;

revoke all on function nu_portal_nachrichten(text), nu_portal_nachricht_senden(text, text, jsonb, text) from public;
grant execute on function nu_portal_nachrichten(text), nu_portal_nachricht_senden(text, text, jsonb, text) to anon, authenticated;

notify pgrst, 'reload schema';
