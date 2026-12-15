-- ═══ Kosten nach DIN 276 (2.34) ═════════════════════════════════════════════
-- Zuordnung der LV-Titel und -Positionen (über die Ordnungszahl) und der
-- Nachträge zu Kostengruppen, Budget je Kostengruppe und Bezugsgrößen
-- (BGF, BRI, NUF, Dachfläche). Rechte wie kalk_projekte. Mehrfach ausführbar.
alter table kalk_projekte add column if not exists din276 jsonb not null default '{}'::jsonb;

-- Supabase-API die neue Spalte sofort bekannt machen
notify pgrst, 'reload schema';
