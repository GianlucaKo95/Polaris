-- Polaris – Zugriffsregeln (RLS) für audit_log und plan_config absichern
-- Wiederholbar ausführbar. Beide Tabellen hatten im Repository keine
-- Zugriffsregeln; in der Live-Datenbank wurden sie womöglich schon über das
-- Dashboard gesetzt. Diese Datei stellt den gewünschten Zustand in jedem Fall her.

-- ─── 1. Prüfen: Tabellen ohne RLS im Schema public ────────────────────────
-- Vor und nach dem Ausführen laufen lassen. Erwartet: keine Zeilen.
--   select tablename from pg_tables
--   where schemaname = 'public' and not rowsecurity order by 1;

-- ─── 2. audit_log: nur anhängen, nie ändern ──────────────────────────────
alter table public.audit_log enable row level security;

drop policy if exists audit_log_einfuegen on public.audit_log;
create policy audit_log_einfuegen on public.audit_log
  for insert to authenticated
  with check (firma_id = eigene_firma_id() and (profil_id is null or profil_id = auth.uid()));

drop policy if exists audit_log_lesen on public.audit_log;
create policy audit_log_lesen on public.audit_log
  for select to authenticated
  using (
    firma_id = eigene_firma_id()
    and exists (select 1 from public.profile p
                where p.id = auth.uid() and p.rolle::text in ('administrator', 'geschaeftsfuehrer'))
  );
-- Bewusst keine Regeln für update und delete: Einträge sind unveränderlich.
revoke update, delete on public.audit_log from anon, authenticated;

-- ─── 3. plan_config: öffentlich lesbar, nur über das Dashboard änderbar ──
alter table public.plan_config enable row level security;

drop policy if exists plan_config_lesen on public.plan_config;
create policy plan_config_lesen on public.plan_config
  for select to anon, authenticated using (true);
revoke insert, update, delete on public.plan_config from anon, authenticated;

notify pgrst, 'reload schema';
