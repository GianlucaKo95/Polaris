-- Polaris 2.46: Offline-Erfassung auf der Baustelle
--
-- Jede neue Zeile aus der App bekommt eine im Gerät erzeugte client_id. Wird
-- ein Eintrag nach einem Funkloch noch einmal gesendet, legt der Server ihn
-- nicht doppelt an (on_conflict=client_id, ignore-duplicates).
--
-- Einmal im SQL-Editor von Supabase ausführen. Ohne diese Spalten läuft die
-- App weiter, dann aber ohne Schutz vor doppelten Einträgen.

alter table aufgaben            add column if not exists client_id uuid;
alter table aufgaben_kommentare add column if not exists client_id uuid;
alter table zeitbuchungen       add column if not exists client_id uuid;
alter table tagesberichte       add column if not exists client_id uuid;
alter table regieberichte       add column if not exists client_id uuid;
alter table as_unterweisungen   add column if not exists client_id uuid;

-- Eindeutig, aber leere Werte erlaubt (bestehende Zeilen bleiben null).
-- Kein Teilindex: ON CONFLICT (client_id) braucht einen vollständigen
-- Unique-Index, und NULL-Werte gelten in Postgres ohnehin als verschieden.
create unique index if not exists aufgaben_client_id_key            on aufgaben (client_id);
create unique index if not exists aufgaben_kommentare_client_id_key on aufgaben_kommentare (client_id);
create unique index if not exists zeitbuchungen_client_id_key       on zeitbuchungen (client_id);
create unique index if not exists tagesberichte_client_id_key       on tagesberichte (client_id);
create unique index if not exists regieberichte_client_id_key       on regieberichte (client_id);
create unique index if not exists as_unterweisungen_client_id_key   on as_unterweisungen (client_id);

notify pgrst, 'reload schema';
