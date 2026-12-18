-- Polaris – Administrator nur Verwaltung, auch in den übrigen Tabellen
-- Erst NACH supabase-rollen-rechte.sql ausführen (braucht baustellen_rolle()).
-- Wiederholbar ausführbar.
--
-- Erzeugt aus den Live-Regeln vom 18.12.2026: In allen Regeln zu Baustellen,
-- Zeiten, Geld und Arbeitsschutz prüft die Datenbank jetzt die Rolle auf der
-- Baustelle (baustellen_rolle()) statt der Kontorolle. Wo bisher der
-- Administrator stand, steht jetzt der Geschäftsführer („oben sticht unten“).
-- Ein Administrator ohne Zusatzrolle hat hier keine Rechte mehr; mit
-- Zusatzrolle Geschäftsführer hat er dieselben Rechte wie bisher.
--
-- Unverändert beim Administrator bleiben die Verwaltungsregeln: Nutzer,
-- Profiländerungen, Einladungen, Projektzugriffe, Unternehmen, SSO,
-- Gesellschaften, Subunternehmer, Kalkulationsrechte, Freigabegrenzen,
-- API-Schlüssel, Webhooks, Protokoll und Urlaubsgenehmigung.

drop policy if exists angebot_freigaben_aendern on public.angebot_freigaben;
create policy angebot_freigaben_aendern on public.angebot_freigaben for UPDATE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))));

drop policy if exists angebot_freigaben_loeschen on public.angebot_freigaben;
create policy angebot_freigaben_loeschen on public.angebot_freigaben for DELETE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))));

drop policy if exists angebot_freigaben_schreiben on public.angebot_freigaben;
create policy angebot_freigaben_schreiben on public.angebot_freigaben for INSERT to public
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))));

drop policy if exists as_g_lesen on public.as_gefaehrdungen;
create policy as_g_lesen on public.as_gefaehrdungen for SELECT to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))));

drop policy if exists as_g_schreiben on public.as_gefaehrdungen;
create policy as_g_schreiben on public.as_gefaehrdungen for ALL to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text]))))
  with check (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text]))));

drop policy if exists as_q_lesen on public.as_qualifikationen;
create policy as_q_lesen on public.as_qualifikationen for SELECT to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))));

drop policy if exists as_q_schreiben on public.as_qualifikationen;
create policy as_q_schreiben on public.as_qualifikationen for ALL to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text]))))
  with check (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text]))));

drop policy if exists as_u_aendern on public.as_unterweisungen;
create policy as_u_aendern on public.as_unterweisungen for UPDATE to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))))
  with check ((firma_id = eigene_firma_id()));

drop policy if exists as_u_anlegen on public.as_unterweisungen;
create policy as_u_anlegen on public.as_unterweisungen for INSERT to public
  with check (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))));

drop policy if exists as_u_lesen on public.as_unterweisungen;
create policy as_u_lesen on public.as_unterweisungen for SELECT to public
  using (((firma_id = eigene_firma_id()) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))));

drop policy if exists as_u_loeschen on public.as_unterweisungen;
create policy as_u_loeschen on public.as_unterweisungen for DELETE to public
  using (((firma_id = eigene_firma_id()) AND (NOT abgeschlossen) AND ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text, 'bauleiter'::text, 'polier'::text, 'vorarbeiter'::text]))));

drop policy if exists aufgaben_aendern on public.aufgaben;
create policy aufgaben_aendern on public.aufgaben for UPDATE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists aufgaben_loeschen on public.aufgaben;
create policy aufgaben_loeschen on public.aufgaben for DELETE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists aufgaben_schreiben on public.aufgaben;
create policy aufgaben_schreiben on public.aufgaben for INSERT to public
  with check (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists aufgaben_kommentare_loeschen on public.aufgaben_kommentare;
create policy aufgaben_kommentare_loeschen on public.aufgaben_kommentare for DELETE to public
  using (((erstellt_von = auth.uid()) OR (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists baufortschritt_aendern on public.baufortschritt;
create policy baufortschritt_aendern on public.baufortschritt for UPDATE to public
  using (((projekt_id IN ( SELECT p.id
   FROM projekte p
  WHERE (p.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))));

drop policy if exists baufortschritt_schreiben on public.baufortschritt;
create policy baufortschritt_schreiben on public.baufortschritt for INSERT to public
  with check (((projekt_id IN ( SELECT p.id
   FROM projekte p
  WHERE (p.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))));

drop policy if exists eingangsrechnungen_firma on public.eingangsrechnungen;
create policy eingangsrechnungen_firma on public.eingangsrechnungen for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))));

drop policy if exists einsatzplan_schreiben on public.einsatzplan;
create policy einsatzplan_schreiben on public.einsatzplan for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle])) AND (projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id())))));

drop policy if exists fristen_firma on public.fristen;
create policy fristen_firma on public.fristen for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists geraete_schreiben on public.geraete;
create policy geraete_schreiben on public.geraete for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle]))));

drop policy if exists kalk_protokoll_lesen on public.kalk_protokoll;
create policy kalk_protokoll_lesen on public.kalk_protokoll for SELECT to public
  using (((firma_id = eigene_firma_id()) AND ((kalk_projekt_recht(kalk_projekt_id) >= 1) OR ((baustellen_rolle())::text = ANY (ARRAY['geschaeftsfuehrer'::text])))));

drop policy if exists kolonnen_delete on public.kolonnen;
create policy kolonnen_delete on public.kolonnen for DELETE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = 'geschaeftsfuehrer'::user_rolle)));

drop policy if exists kolonnen_insert on public.kolonnen;
create policy kolonnen_insert on public.kolonnen for INSERT to public
  with check (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))));

drop policy if exists kolonnen_update on public.kolonnen;
create policy kolonnen_update on public.kolonnen for UPDATE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))));

drop policy if exists kundenportal_freigaben_aendern on public.kundenportal_freigaben;
create policy kundenportal_freigaben_aendern on public.kundenportal_freigaben for UPDATE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists kundenportal_freigaben_loeschen on public.kundenportal_freigaben;
create policy kundenportal_freigaben_loeschen on public.kundenportal_freigaben for DELETE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists kundenportal_freigaben_schreiben on public.kundenportal_freigaben;
create policy kundenportal_freigaben_schreiben on public.kundenportal_freigaben for INSERT to public
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists lohn_monat_firma on public.lohn_monat;
create policy lohn_monat_firma on public.lohn_monat for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists projekt_dokumente_loeschen on public.projekt_dokumente;
create policy projekt_dokumente_loeschen on public.projekt_dokumente for DELETE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists projekt_dokumente_schreiben on public.projekt_dokumente;
create policy projekt_dokumente_schreiben on public.projekt_dokumente for INSERT to public
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists projekte_delete on public.projekte;
create policy projekte_delete on public.projekte for DELETE to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = 'geschaeftsfuehrer'::user_rolle)));

drop policy if exists rechnungen_aendern on public.rechnungen;
create policy rechnungen_aendern on public.rechnungen for UPDATE to public
  using (((projekt_id IN ( SELECT p.id
   FROM projekte p
  WHERE (p.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle])) AND (status = 'entwurf'::text)));

drop policy if exists rechnungen_loeschen on public.rechnungen;
create policy rechnungen_loeschen on public.rechnungen for DELETE to public
  using (((projekt_id IN ( SELECT p.id
   FROM projekte p
  WHERE (p.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle])) AND (status = 'entwurf'::text)));

drop policy if exists rechnungen_schreiben on public.rechnungen;
create policy rechnungen_schreiben on public.rechnungen for INSERT to public
  with check (((projekt_id IN ( SELECT p.id
   FROM projekte p
  WHERE (p.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle]))));

drop policy if exists regieberichte_schreiben on public.regieberichte;
create policy regieberichte_schreiben on public.regieberichte for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle])) AND (projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id())))));

drop policy if exists sicherheiten_firma on public.sicherheiten;
create policy sicherheiten_firma on public.sicherheiten for ALL to public
  using (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))))
  with check (((firma_id = eigene_firma_id()) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle]))));

drop policy if exists stunden_positionen_firma on public.stunden_positionen;
create policy stunden_positionen_firma on public.stunden_positionen for ALL to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle]))))
  with check (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle, 'polier'::user_rolle]))));

drop policy if exists zeitbuchungen_eigene_aendern on public.zeitbuchungen;
create policy zeitbuchungen_eigene_aendern on public.zeitbuchungen for UPDATE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND ((profil_id = auth.uid()) OR (baustellen_rolle() = 'geschaeftsfuehrer'::user_rolle) OR ((baustellen_rolle() = 'polier'::user_rolle) AND hat_projekt_zugriff(projekt_id)))));

drop policy if exists zeitbuchungen_lesen on public.zeitbuchungen;
create policy zeitbuchungen_lesen on public.zeitbuchungen for SELECT to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND ((profil_id = auth.uid()) OR (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle])) OR ((baustellen_rolle() = 'polier'::user_rolle) AND hat_projekt_zugriff(projekt_id)) OR ((baustellen_rolle() = 'vorarbeiter'::user_rolle) AND (kolonne_id IS NOT NULL) AND (kolonne_id = eigene_kolonne_id())))));

drop policy if exists zeitbuchungen_loeschen on public.zeitbuchungen;
create policy zeitbuchungen_loeschen on public.zeitbuchungen for DELETE to public
  using (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND ((baustellen_rolle() = 'geschaeftsfuehrer'::user_rolle) OR ((baustellen_rolle() = 'polier'::user_rolle) AND hat_projekt_zugriff(projekt_id)))));

drop policy if exists zeitbuchungen_stempeln on public.zeitbuchungen;
create policy zeitbuchungen_stempeln on public.zeitbuchungen for INSERT to public
  with check (((projekt_id IN ( SELECT projekte.id
   FROM projekte
  WHERE (projekte.firma_id = eigene_firma_id()))) AND ((profil_id = auth.uid()) OR ((profil_id IS NULL) AND (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'polier'::user_rolle, 'vorarbeiter'::user_rolle]))))));

drop policy if exists zeiten_tenant_lesen on public.zeitbuchungen;
create policy zeiten_tenant_lesen on public.zeitbuchungen for SELECT to public
  using (((firma_id = eigene_firma_id()) AND ((profil_id = auth.uid()) OR (baustellen_rolle() = ANY (ARRAY['geschaeftsfuehrer'::user_rolle, 'bauleiter'::user_rolle])) OR ((baustellen_rolle() = 'polier'::user_rolle) AND hat_projekt_zugriff(projekt_id)) OR ((baustellen_rolle() = 'vorarbeiter'::user_rolle) AND (kolonne_id IS NOT NULL) AND (kolonne_id = eigene_kolonne_id())))));

notify pgrst, 'reload schema';
