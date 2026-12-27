-- AppFoot | Opcional para instalações existentes de 01-schema.sql. Executar como dono.
-- Cria public.af_delete(uuid): apaga UM save da biblioteca do chamador, com as rodadas arquivadas e o registro
-- de operações dele. Não mexe em outros saves, nem em cópias feitas a partir dele (cada cópia tem as próprias linhas).
begin;
set local search_path = '';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('appfoot:install:v1', 0));
do $guard$
begin
  if not exists (select from pg_catalog.pg_namespace n where n.nspname = 'appfoot'
      and pg_catalog.obj_description(n.oid, 'pg_namespace') = 'AppFoot: schema privado v1') or
    exists (select from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname = 'af_delete' and pg_catalog.obj_description(p.oid, 'pg_proc') is distinct from 'AppFoot: RPC v1') then
    raise exception 'Esquema AppFoot ausente ou RPC af_delete já ocupada; instalação cancelada.';
  end if;
end;
$guard$;
-- Devolve true se apagou e false se o save não existe (idempotente). A trava da biblioteca é a mesma do af_commit,
-- então uma publicação em andamento termina antes e nenhuma outra começa no meio da exclusão.
create or replace function public.af_delete(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := appfoot.locked_uid(); lib uuid; blobs uuid[];
begin
  if p_id is null then
    raise exception using errcode = '22023', message = 'Informe o save a apagar.';
  end if;
  select m.library_id into lib from appfoot.members m where m.user_id = u;
  if lib is null then return false; end if;
  perform 1 from appfoot.libraries l where l.id = lib for no key update;
  perform 1 from appfoot.saves s where (s.library_id,s.id) = (lib,p_id) for update;
  if not found then return false; end if;
  select coalesce(pg_catalog.array_agg(distinct r.data_id), '{}'::uuid[]) into blobs
    from appfoot.rounds r where (r.library_id,r.save_id) = (lib,p_id);
  delete from appfoot.rounds r where (r.library_id,r.save_id) = (lib,p_id);
  delete from appfoot.commit_ops o where (o.library_id,o.save_id) = (lib,p_id);
  delete from appfoot.saves s where (s.library_id,s.id) = (lib,p_id);
  -- Só os payloads que este save usava e que nenhum outro save (cópia) ainda referencia.
  delete from appfoot.round_data d where d.id = any(blobs)
    and not exists (select from appfoot.rounds r where r.data_id = d.id);
  return true;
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
    where p.oid = 'public.af_delete(uuid)'::regprocedure and a.grantee <> p.proowner
  loop
    execute pg_catalog.format('revoke all privileges on function public.af_delete(uuid) from %s', grantee_sql);
  end loop;
end;
$acl$;
comment on function public.af_delete(uuid) is 'AppFoot: RPC v1';
grant execute on function public.af_delete(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
