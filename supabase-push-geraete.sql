-- Native Mitteilungen der Polaris-App (iOS über APNs, Android über FCM).
-- Jedes Gerät meldet beim Start ein Token; die Edge Functions
-- send-push-reminders und kundenportal-mangel-push schicken darüber dieselben
-- Erinnerungen wie per Web-Push (push_subscriptions).
-- Einmal im SQL-Editor ausführen. Mehrfaches Ausführen schadet nicht.

create table if not exists push_geraete (
  id              uuid primary key default gen_random_uuid(),
  profil_id       uuid not null references profile(id) on delete cascade,
  token           text not null unique,
  plattform       text not null check (plattform in ('ios', 'android')),
  -- nur iOS: 'production' (TestFlight, App Store) oder 'sandbox' (Debug aus Xcode)
  umgebung        text check (umgebung in ('production', 'sandbox')),
  aktualisiert_am timestamptz not null default now(),
  erstellt_am     timestamptz not null default now()
);
create index if not exists push_geraete_profil on push_geraete (profil_id);

alter table push_geraete enable row level security;

-- Jeder sieht und pflegt nur die eigenen Geräte. Senden läuft über die Edge
-- Functions mit dem Service-Role-Schlüssel (umgeht RLS).
drop policy if exists "push_geraete_eigene" on push_geraete;
create policy "push_geraete_eigene" on push_geraete
  for all to authenticated
  using (profil_id = auth.uid())
  with check (profil_id = auth.uid());

-- Wechselt ein Gerät den Nutzer (Abmelden, anderer meldet sich an), gehört
-- das Token dem neuen Nutzer. Der Upsert der App (on conflict token) darf die
-- fremde Zeile aber nicht sehen – deshalb übernimmt diese Funktion das Token.
create or replace function push_geraet_melden(p_token text, p_plattform text, p_umgebung text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  insert into push_geraete (profil_id, token, plattform, umgebung, aktualisiert_am)
  values (auth.uid(), p_token, p_plattform, p_umgebung, now())
  on conflict (token) do update
    set profil_id = auth.uid(), plattform = excluded.plattform,
        umgebung = excluded.umgebung, aktualisiert_am = now();
end;
$$;
revoke all on function push_geraet_melden(text, text, text) from public;
grant execute on function push_geraet_melden(text, text, text) to authenticated;
