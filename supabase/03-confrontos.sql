-- AppFoot | Opcional para instalações existentes de 01-schema.sql. Executar como dono.
begin;
set local search_path = '';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('appfoot:install:v1', 0));

do $guard$
begin
  if not exists (select from pg_catalog.pg_namespace n where n.nspname = 'appfoot'
      and pg_catalog.obj_description(n.oid, 'pg_namespace') = 'AppFoot: schema privado v1') or
    exists (select from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname = 'af_past_duels' and pg_catalog.obj_description(p.oid, 'pg_proc') is distinct from 'AppFoot: RPC v1') then
    raise exception 'Esquema AppFoot ausente ou RPC af_past_duels já ocupada; instalação cancelada.';
  end if;
end;
$guard$;

-- O checkpoint e os arquivos são lidos no mesmo snapshot. Nunca seguir o pai de uma cópia.
create or replace function public.af_past_duels(p_id uuid, p_opponent text, p_seasons int[], p_expected int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := appfoot.uid(); lib uuid; yr integer; rd integer;
begin
  select s.library_id, s.season, s.round into lib, yr, rd from appfoot.members m
    join appfoot.saves s on s.library_id = m.library_id where m.user_id = u and s.id = p_id
      and s.rev = p_expected and s.name <> 'Recebendo rodadas (' || p_id::text || ')';
  if not found then
    raise exception using errcode = '22023', message = 'Não há histórico remoto confirmado para esta versão da carreira.';
  end if;
  if p_seasons is null or p_opponent is null or pg_catalog.btrim(p_opponent) = '' or pg_catalog.char_length(p_opponent) > 128 then
    raise exception using errcode = '22023', message = 'Informe o adversário e as temporadas da consulta.';
  end if;
  return (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(hit) order by hit.season desc, hit.round desc), '[]'::jsonb)
    from (select r.season, r.round, f.m->'home' as home, f.m->'away' as away, f.m->'score' as score, a."clubId"
      from appfoot.rounds r join appfoot.round_data d on d.id = r.data_id
      cross join lateral pg_catalog.jsonb_to_record(d.data) as a("clubId" jsonb, matches jsonb)
      cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(a.matches) = 'array'
        then a.matches else '[]'::jsonb end) as f(m)
      cross join lateral (select appfoot.stat_num(f.m#>'{score,0}') as h, appfoot.stat_num(f.m#>'{score,1}') as v) g
      where r.library_id = lib and r.save_id = p_id and r.season = any(p_seasons) and (r.season,r.round) < (yr,rd)
        and pg_catalog.jsonb_typeof(a."clubId") = 'string' and pg_catalog.btrim(a."clubId" #>> '{}') <> ''
        and a."clubId" <> pg_catalog.to_jsonb(p_opponent)
        and ((f.m->'home' = a."clubId" and f.m->'away' = pg_catalog.to_jsonb(p_opponent))
          or (f.m->'away' = a."clubId" and f.m->'home' = pg_catalog.to_jsonb(p_opponent)))
        and appfoot.array_size(f.m->'score') = 2
        and g.h between 0 and 9007199254740991 and g.h = pg_catalog.trunc(g.h)
        and g.v between 0 and 9007199254740991 and g.v = pg_catalog.trunc(g.v)
      order by r.season desc, r.round desc limit 3) hit);
end;
$$;

-- Limpar inclusive grants automáticos do criador, apenas na assinatura instalada.
do $acl$
declare grantee_sql text;
begin
  for grantee_sql in select distinct case when a.grantee = 0 then 'public'
      else pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) end
    from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(
      coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    where p.oid = 'public.af_past_duels(uuid,text,integer[],integer)'::regprocedure and a.grantee <> p.proowner
  loop
    execute pg_catalog.format('revoke all privileges on function public.af_past_duels(uuid,text,int[],int) from %s', grantee_sql);
  end loop;
end;
$acl$;
comment on function public.af_past_duels(uuid,text,int[],int) is 'AppFoot: RPC v1';
grant execute on function public.af_past_duels(uuid,text,int[],int) to authenticated;
notify pgrst, 'reload schema';
commit;
