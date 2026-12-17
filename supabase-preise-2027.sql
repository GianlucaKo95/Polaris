-- Polaris – Paketpreise 2027 (netto, monatlich)
-- Passt zu den Stripe-Preisen mit den Kennnamen polaris_<plan>_monat und
-- polaris_<plan>_zusatz_baustelle (siehe supabase/functions/_shared/preise.ts).
-- Wiederholbar ausführbar.

alter table public.plan_config add column if not exists icon text;
alter table public.plan_config add column if not exists baustellen_inklusive int;
alter table public.plan_config add column if not exists preis_je_weitere_baustelle numeric(8,2);

insert into public.plan_config (plan, label, preis_monat, max_projekte, max_nutzer, max_storage_gb, baustellen_inklusive, preis_je_weitere_baustelle, features)
values
  ('starter', 'Starter', 149, 5, null, 25, 5, 29,
   '["Baustellen-App, Bautagebuch, Zeiterfassung", "Kalkulation, Angebote, Abrechnung", "5 Baustellen inklusive, je weitere 29 € / Monat"]'),
  ('pro', 'Pro', 449, 10, null, 100, 10, 25,
   '["Alles aus Starter", "KI-Funktionen und Kundenportal", "10 Baustellen inklusive, je weitere 25 € / Monat"]'),
  ('bauunternehmen', 'Bauunternehmen', 949, 25, null, 250, 25, 19,
   '["Alles aus Pro", "25 Baustellen inklusive, je weitere 19 € / Monat"]')
on conflict (plan) do update set
  label = excluded.label,
  preis_monat = excluded.preis_monat,
  max_projekte = excluded.max_projekte,
  max_nutzer = excluded.max_nutzer,
  max_storage_gb = excluded.max_storage_gb,
  baustellen_inklusive = excluded.baustellen_inklusive,
  preis_je_weitere_baustelle = excluded.preis_je_weitere_baustelle,
  features = excluded.features;

notify pgrst, 'reload schema';
