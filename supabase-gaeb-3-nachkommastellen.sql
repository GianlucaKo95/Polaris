-- ═══ GAEB 3.3: Einheitspreise mit drei Nachkommastellen (2.27) ══════════════
-- GAEB erlaubt Einheitspreise wie 17,126 €. Die Summen rechnen wie lib/kalk/lvBaum.js:
-- GP = Menge × UP auf Cent; mit Positionsrabatt wird der UP wie bisher auf Cent gerundet.
drop view if exists kalk_stand_summen;
alter table lv_knoten alter column ep type numeric(15,3);
create view kalk_stand_summen with (security_invoker = true) as
select stand_id,
       count(*) filter (where typ = 'position') as positionen,
       coalesce(sum(round(menge * case when rabatt = 0 then ep else round(ep * (1 - rabatt / 100), 2) end, 2))
         filter (where typ = 'position' and art not in ('bedarf','alternativ')), 0) as netto
from lv_knoten group by stand_id;
grant select on kalk_stand_summen to authenticated;

create or replace function kalk_api(p_schluessel text, p_pfad text, p_parameter jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k kalk_api_schluessel;
  lim int := least(greatest(coalesce((p_parameter->>'limit')::int, 500), 1), 5000);
  ofs int := greatest(coalesce((p_parameter->>'offset')::int, 0), 0);
  von date := nullif(p_parameter->>'von', '')::date;
  bis date := nullif(p_parameter->>'bis', '')::date;
  daten jsonb;
  ids uuid[];
begin
  select * into k from kalk_api_schluessel where hash = encode(digest(coalesce(p_schluessel, ''), 'sha256'), 'hex') and widerrufen_am is null;
  if k.id is null then raise exception 'API-Schlüssel ungültig' using errcode = '28000'; end if;
  if k.letzte_nutzung is null or k.letzte_nutzung < now() - interval '1 minute' then
    update kalk_api_schluessel set letzte_nutzung = now() where id = k.id;
  end if;

  ids := array(select p.id from kalk_projekte p
    where p.firma_id = k.firma_id and not p.vertraulich
      and (k.gesellschaft_id is null or p.gesellschaft_id = k.gesellschaft_id
           or p.gesellschaft_id in (select id from gesellschaften where parent_id = k.gesellschaft_id)));

  if p_pfad = 'projekte' then
    select coalesce(jsonb_agg(x order by x->>'nummer'), '[]') into daten from (
      select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
             'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'updated_at', p.updated_at) x
      from kalk_projekte p where p.id = any(ids) order by p.nummer limit lim offset ofs) t;
  elsif p_pfad = 'projekt' then
    select jsonb_build_object('id', p.id, 'nummer', p.nummer, 'name', p.name, 'status', p.status, 'auftraggeber', p.auftraggeber, 'ort', p.ort,
           'gesellschaft_id', p.gesellschaft_id, 'aktueller_stand', p.aktueller_stand, 'arge', case when (p.arge->>'aktiv')::boolean then p.arge->'partner' end,
           'staende', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nummer', s.nummer, 'art', s.art, 'bezeichnung', s.bezeichnung, 'gesperrt', s.gesperrt,
                     'freigabe_status', s.freigabe_status, 'netto', coalesce(su.netto, 0)) order by s.nummer)
                     from kalk_staende s left join kalk_stand_summen su on su.stand_id = s.id where s.kalk_projekt_id = p.id), '[]'))
    into daten from kalk_projekte p where p.id = any(ids) and p.id = (p_parameter->>'id')::uuid;
    if daten is null then raise exception 'Projekt nicht gefunden' using errcode = 'P0002'; end if;
  elsif p_pfad = 'lv' then
    if not exists (select 1 from kalk_staende s where s.kalk_projekt_id = any(ids) and s.id = (p_parameter->>'stand')::uuid) then
      raise exception 'Stand nicht gefunden' using errcode = 'P0002';
    end if;
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', n.id, 'parent_id', n.parent_id, 'typ', n.typ, 'oz', n.oz, 'art', n.art, 'kurztext', n.kurztext, 'langtext', n.langtext,
             'menge', n.menge, 'einheit', n.einheit, 'ep', n.ep, 'rabatt', n.rabatt, 'gp', round(n.menge * case when n.rabatt = 0 then n.ep else round(n.ep * (1 - n.rabatt / 100), 2) end, 2)) x
      from lv_knoten n where n.stand_id = (p_parameter->>'stand')::uuid order by n.id limit lim offset ofs) t;
  elsif p_pfad = 'vergaben' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', v.id, 'projekt_id', v.kalk_projekt_id, 'nummer', v.nummer, 'titel', v.titel, 'art', v.art, 'status', v.status,
             'frist', v.frist, 'vergeben_am', v.vergeben_am, 'vergabe_summe', v.vergabe_summe, 'budget_summe', v.budget_summe,
             'auftragnehmer', (select b->>'name' from jsonb_array_elements(v.bieter) b where b->>'id' = v.vergeben_an)) x
      from kalk_vergaben v
      where v.kalk_projekt_id = any(ids) and (p_parameter->>'projekt' is null or v.kalk_projekt_id = (p_parameter->>'projekt')::uuid)
      order by v.kalk_projekt_id, v.nummer limit lim offset ofs) t;
  elsif p_pfad = 'rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum, 'leistung_bis', r.leistung_bis,
             'status', r.status, 'netto', r.netto, 'brutto', r.brutto, 'steuerschuld_umkehr', r.steuerschuld_umkehr, 'bezahlt_am', r.bezahlt_am, 'bezahlt_betrag', r.bezahlt_betrag) x
      from kalk_rechnungen r
      where r.kalk_projekt_id = any(ids) and r.status <> 'entwurf' and (von is null or r.datum >= von) and (bis is null or r.datum <= bis)
      order by r.datum, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'nu-rechnungen' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('id', r.id, 'projekt_id', r.kalk_projekt_id, 'vergabe_id', r.vergabe_id, 'nummer', r.nummer, 'art', r.art, 'datum', r.datum,
             'eingang', r.eingang, 'status', r.status, 'gefordert', r.gefordert, 'geprueft', r.geprueft) x
      from kalk_nu_rechnungen r
      where r.kalk_projekt_id = any(ids) and (von is null or coalesce(r.datum, r.eingang) >= von) and (bis is null or coalesce(r.datum, r.eingang) <= bis)
      order by r.eingang, r.nummer limit lim offset ofs) t;
  elsif p_pfad = 'controlling' then
    select coalesce(jsonb_agg(x), '[]') into daten from (
      select jsonb_build_object('projekt_id', m.kalk_projekt_id, 'periode', to_char(m.monat, 'YYYY-MM'),
             'leistung_kumuliert', (m.werte #>> '{erloes,kum}')::numeric, 'auftrag_prognose', (m.werte #>> '{erloes,prognose}')::numeric,
             'ist_kosten', (m.werte #>> '{kosten,istKum}')::numeric, 'kosten_prognose', (m.werte #>> '{kosten,prognose}')::numeric,
             'ergebnis_kalkuliert', (m.werte #>> '{ergebnis,kalkuliert}')::numeric, 'ergebnis_prognose', (m.werte #>> '{ergebnis,prognose}')::numeric,
             'kostenarten', coalesce(m.werte -> 'kostenarten', '[]'), 'gemeldet_am', m.gemeldet_am) x
      from kalk_leistungsmeldungen m
      where m.kalk_projekt_id = any(ids) and m.status = 'gemeldet' and (von is null or m.monat >= von) and (bis is null or m.monat <= bis)
      order by m.monat, m.kalk_projekt_id limit lim offset ofs) t;
  else
    raise exception 'Unbekannter Pfad %', p_pfad using errcode = '42883';
  end if;
  return jsonb_build_object('daten', daten, 'limit', lim, 'offset', ofs);
end $$;
alter function kalk_api(text, text, jsonb) set search_path = public, extensions;
