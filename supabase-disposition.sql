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

-- Supabase-API die neuen Tabellen sofort bekannt machen
notify pgrst, 'reload schema';
