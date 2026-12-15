-- ═══ Fix (2.25.1): Projekt anlegen nach 2.20 ═══════════════════════════════
-- kalk_projekt_recht(id) liest die Projektzeile neu. Beim Anlegen (insert … returning)
-- sieht die Funktion die neue Zeile noch nicht → 0 → „Berechtigung fehlt“.
-- Die Projekt-Policies rechnen deshalb mit den Werten der Zeile selbst.
create or replace function kalk_projekt_recht_zeile(p_projekt uuid, p_gesellschaft uuid, p_vertraulich boolean)
returns int language plpgsql stable security definer set search_path = public as $$
declare ges int; team int;
begin
  ges := kalk_recht(p_gesellschaft);
  select max(stufe) into team from kalk_rechte where profil_id = auth.uid() and kalk_projekt_id = p_projekt;
  if coalesce(p_vertraulich, false) and ges < 4 then return coalesce(team, 0); end if;
  return greatest(ges, coalesce(team, 0));
end $$;
revoke all on function kalk_projekt_recht_zeile(uuid, uuid, boolean) from public, anon;
grant execute on function kalk_projekt_recht_zeile(uuid, uuid, boolean) to authenticated;

drop policy if exists kalk_projekte_lesen on kalk_projekte;
create policy kalk_projekte_lesen on kalk_projekte for select
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 1);
drop policy if exists kalk_projekte_schreiben on kalk_projekte;
create policy kalk_projekte_schreiben on kalk_projekte for insert
  with check (firma_id = eigene_firma_id() and kalk_recht(gesellschaft_id) >= 2);
drop policy if exists kalk_projekte_aendern on kalk_projekte;
create policy kalk_projekte_aendern on kalk_projekte for update
  using (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2)
  with check (firma_id = eigene_firma_id() and kalk_projekt_recht_zeile(id, gesellschaft_id, vertraulich) >= 2);
