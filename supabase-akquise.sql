-- ═══ Akquise (2.35) ═════════════════════════════════════════════════════════
-- Ausschreibungsdaten, Termine, Go/No-Go-Bewertung und Ergebnis (Grund,
-- Preise, Rang) je Kalkulationsprojekt. Rechte wie kalk_projekte.
-- Mehrfach ausführbar.
alter table kalk_projekte add column if not exists akquise jsonb not null default '{}'::jsonb;

-- Supabase-API die neue Spalte sofort bekannt machen
notify pgrst, 'reload schema';
