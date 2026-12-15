-- ═══ Fix (2.25.3): pgcrypto im Schema „extensions“ ════════════════════════
-- Supabase legt pgcrypto (digest, hmac, gen_random_bytes) im Schema „extensions“ an.
-- Funktionen mit search_path = public finden es nicht: Jede Änderung, die ins Protokoll
-- schreibt (Projekt anlegen, LV speichern, Aufmaß …), bricht mit
-- „function digest(text, unknown) does not exist“ ab.
alter function kalk_protokoll_hash(kalk_protokoll) set search_path = public, extensions;
alter function kalk_protokoll_verketten() set search_path = public, extensions;
alter function kalk_protokoll_pruefen() set search_path = public, extensions;
alter function kalk_api_schluessel_anlegen(text, uuid) set search_path = public, extensions;
alter function kalk_api(text, text, jsonb) set search_path = public, extensions;
alter function kalk_webhooks_senden() set search_path = public, extensions;
-- Webhook-Geheimnis ohne Erweiterung erzeugen
alter table kalk_webhooks alter column geheimnis set default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
