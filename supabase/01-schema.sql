-- AppFoot | Supabase PostgreSQL 15+ | executar como dono, antes de 02-catalog.sql.
-- Manter appfoot fora dos schemas expostos. Não instalar extensões nem alterar auth.users.
-- Uma transação por arquivo. Não há DROP/TRUNCATE nem alteração de defaults do projeto.
begin;
set local search_path = '';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('appfoot:install:v1', 0));

-- Não adotar schema ou RPC homônimos de outra aplicação num projeto compartilhado.
do $guard$
begin
  if exists (select from pg_catalog.pg_namespace n where n.nspname = 'appfoot'
      and pg_catalog.obj_description(n.oid, 'pg_namespace') is distinct from 'AppFoot: schema privado v1')
    or exists (select from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('af_library','af_pair_code','af_pair','af_catalog','af_list','af_load','af_round','af_past_duels','af_commit')
        and pg_catalog.obj_description(p.oid, 'pg_proc') is distinct from 'AppFoot: RPC v1') then
    raise exception 'Namespace appfoot ou RPC af_* já ocupado; instalação cancelada.';
  end if;
end;
$guard$;
create schema if not exists appfoot;
comment on schema appfoot is 'AppFoot: schema privado v1';

create table if not exists appfoot.catalog (
  season integer primary key check (season = 2025),
  snapshot jsonb not null check (pg_catalog.jsonb_typeof(snapshot) = 'object'),
  source_sha256 text not null, attribution text not null
);
create table if not exists appfoot.libraries (
  id uuid primary key default pg_catalog.gen_random_uuid()
);
create table if not exists appfoot.members (
  user_id uuid primary key, library_id uuid not null references appfoot.libraries
);
create table if not exists appfoot.pair_codes (
  library_id uuid primary key references appfoot.libraries,
  code_hash bytea not null unique, expires_at timestamptz not null
);
create table if not exists appfoot.saves (
  library_id uuid not null references appfoot.libraries, id uuid not null,
  name text not null check (pg_catalog.char_length(name) between 1 and 120),
  rev integer not null check (rev > 0), season integer not null, round integer not null,
  club_id text not null, updated_at timestamptz not null, state jsonb not null,
  primary key (library_id, id)
);
-- A revisão retornada por uma operação aceita nunca muda, mesmo após outros commits.
create table if not exists appfoot.commit_ops (
  library_id uuid not null, save_id uuid not null, op uuid not null, rev integer not null check (rev > 0),
  primary key (library_id, save_id, op), foreign key (library_id, save_id) references appfoot.saves
);
-- Payload imutável: uma cópia de carreira pode compartilhar até milhares de rodadas
-- sem duplicar os JSONs. Chaves/linhagem e revisões pertencem a cada save separadamente.
create table if not exists appfoot.round_data (
  id uuid primary key default pg_catalog.gen_random_uuid(), data jsonb not null
);
create table if not exists appfoot.rounds (
  library_id uuid not null, save_id uuid not null, season integer not null, round integer not null,
  rev integer not null check (rev > 0), data_id uuid not null references appfoot.round_data,
  primary key (library_id, save_id, season, round),
  foreign key (library_id, save_id) references appfoot.saves
);

alter table appfoot.catalog enable row level security;
alter table appfoot.libraries enable row level security;
alter table appfoot.members enable row level security;
alter table appfoot.pair_codes enable row level security;
alter table appfoot.saves enable row level security;
alter table appfoot.commit_ops enable row level security;
alter table appfoot.round_data enable row level security;
alter table appfoot.rounds enable row level security;
-- Sem políticas: default deny. Apenas o dono, inclusive pelas RPCs, deve tocar nas tabelas.

create or replace function appfoot.uid() returns uuid
language plpgsql stable security invoker set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception using errcode = '42501', message = 'Sessão autenticada necessária.'; end if;
  return u;
end;
$$;

-- Serializa inclusive o PRIMEIRO acesso (a linha de vínculo pode não existir ainda).
-- Ordem dos locks: identidade -> eventual código -> biblioteca de origem. A espera
-- nunca ocorre sobre auth.users nem requer locks globais entre bibliotecas distintas.
create or replace function appfoot.locked_uid() returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare u uuid := appfoot.uid();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('appfoot:member:' || u::text, 0));
  return u;
end;
$$;
create or replace function appfoot.ensure_library(u uuid) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare lib uuid;
begin
  select m.library_id into lib from appfoot.members m where m.user_id = u;
  if lib is null then
    insert into appfoot.libraries default values returning id into lib;
    insert into appfoot.members (user_id, library_id) values (u, lib);
  end if;
  return lib;
end;
$$;
create or replace function public.af_library() returns uuid
language sql volatile security definer set search_path = '' as $$
  select appfoot.ensure_library(appfoot.locked_uid());
$$;

create or replace function public.af_pair_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare lib uuid := appfoot.ensure_library(appfoot.locked_uid()); token text;
begin
  -- 24 bytes vindos de dois UUIDv4 do PostgreSQL; 182 bits aleatórios após os
  -- bits fixos de versão/variante. Base64url sem padding, sem extensão pgcrypto.
  token := pg_catalog.translate(pg_catalog.encode(pg_catalog.uuid_send(pg_catalog.gen_random_uuid()) ||
    pg_catalog.substr(pg_catalog.uuid_send(pg_catalog.gen_random_uuid()), 1, 8), 'base64'), '+/', '-_');
  insert into appfoot.pair_codes (library_id, code_hash, expires_at)
    values (lib, pg_catalog.sha256(pg_catalog.convert_to(token, 'UTF8')), pg_catalog.clock_timestamp() + interval '10 minutes')
    on conflict (library_id) do update set code_hash = excluded.code_hash, expires_at = pg_catalog.clock_timestamp() + interval '10 minutes';
  return token;
end;
$$;
create or replace function public.af_pair(p_code text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := appfoot.locked_uid(); old_lib uuid; target uuid; deadline timestamptz;
begin
  if p_code is null or pg_catalog.octet_length(p_code) <> 32 or p_code !~ '^[A-Za-z0-9_-]{32}$' then
    raise exception using errcode = '22023', message = 'Código inválido ou expirado.';
  end if;
  select k.library_id, k.expires_at into target, deadline from appfoot.pair_codes k
    where k.code_hash = pg_catalog.sha256(pg_catalog.convert_to(p_code, 'UTF8')) for update;
  if target is null or deadline <= pg_catalog.clock_timestamp() then
    raise exception using errcode = '22023', message = 'Código inválido ou expirado.';
  end if;
  select m.library_id into old_lib from appfoot.members m where m.user_id = u;
  if old_lib is not null and old_lib <> target then
    -- Mesmo lock do commit de QUALQUER dispositivo da biblioteca, antes de olhar os saves.
    perform 1 from appfoot.libraries l where l.id = old_lib for no key update;
    if exists (select from appfoot.saves s where s.library_id = old_lib) then
      raise exception using errcode = '22023', message = 'Este dispositivo já tem uma biblioteca com saves.';
    end if;
  end if;
  if deadline <= pg_catalog.clock_timestamp() then
    raise exception using errcode = '22023', message = 'Código inválido ou expirado.';
  end if;
  insert into appfoot.members (user_id, library_id) values (u, target)
    on conflict (user_id) do update set library_id = excluded.library_id;
  delete from appfoot.pair_codes k where k.library_id = target;
  return target;
end;
$$;

create or replace function public.af_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform appfoot.uid();
  select c.snapshot into result from appfoot.catalog c where c.season = 2025;
  if not found then raise exception 'Catálogo 2025 não instalado: aplique 02-catalog.sql.'; end if;
  return result;
end;
$$;
create or replace function public.af_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := appfoot.uid();
begin
  return (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',s.id,'name',s.name,'rev',s.rev,'season',s.season,'round',s.round,'clubId',s.club_id,'updatedAt',s.updated_at
  ) order by s.updated_at desc, s.id), '[]'::jsonb)
  from appfoot.members m join appfoot.saves s on s.library_id = m.library_id where m.user_id = u);
end;
$$;
create or replace function public.af_load(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := appfoot.uid();
begin
  return (select pg_catalog.jsonb_build_object('id',s.id,'name',s.name,'rev',s.rev,'season',s.season,
    'round',s.round,'clubId',s.club_id,'updatedAt',s.updated_at,'state',s.state)
    from appfoot.members m join appfoot.saves s on s.library_id = m.library_id where m.user_id = u and s.id = p_id);
end;
$$;
create or replace function public.af_round(p_id uuid, p_season int, p_round int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := appfoot.uid();
begin
  -- O envelope de escrita endereça a rodada; o objeto de leitura é seu data integral.
  return (select d.data from appfoot.members m join appfoot.rounds r on r.library_id = m.library_id
    join appfoot.round_data d on d.id = r.data_id
    where m.user_id = u and r.save_id = p_id and r.season = p_season and r.round = p_round);
end;
$$;

-- Helpers privados: JSON ausente/nulo ou de outro tipo nunca passa como número/array.
create or replace function appfoot.array_size(j jsonb) returns integer
language sql immutable security invoker set search_path = '' as $$
  select case when pg_catalog.jsonb_typeof(j) = 'array' then pg_catalog.jsonb_array_length(j) else -1 end;
$$;
create or replace function appfoot.stat_num(j jsonb) returns numeric
language sql immutable strict security invoker set search_path = '' as $$
  select case when pg_catalog.jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric end;
$$;
create or replace function appfoot.game_int(j jsonb, hi integer) returns integer
language sql immutable security invoker set search_path = '' as $$
  select case when n between 1 and hi and pg_catalog.trunc(n) = n then n::integer end from (select appfoot.stat_num(j) as n) v;
$$;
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

create or replace function appfoot.check_state(st jsonb) returns void
language plpgsql immutable security invoker set search_path = '' as $$
declare team jsonb;
begin
  if st is null or st->'version' is distinct from '1'::jsonb or pg_catalog.octet_length(st::text) > 33554432 or
     appfoot.game_int(st->'season', 999999) is null or appfoot.game_int(st->'round', 39) is null or
     pg_catalog.jsonb_typeof(st->'clubId') is distinct from 'string' or
     pg_catalog.char_length(st->>'clubId') not between 1 and 128 or appfoot.array_size(st->'clubs') <> 40 or
     appfoot.array_size(st#>'{fixtures,A}') <> 38 or appfoot.array_size(st#>'{fixtures,B}') <> 38 or
     appfoot.array_size(st->'history') < 0 or appfoot.stat_num(st->'seed') is null then
    raise exception using errcode = '22023', message = 'Checkpoint incompleto, inválido ou maior que 32 MiB.';
  end if;
  for team in select value from pg_catalog.jsonb_array_elements(st->'clubs') loop
    if pg_catalog.jsonb_typeof(team->'id') is distinct from 'string' or
       appfoot.array_size(team->'players') not between 11 and 256 or appfoot.array_size(team->'lineup') <> 11 or
       appfoot.stat_num(team#>'{teamStrength,attack}') is null or appfoot.stat_num(team#>'{teamStrength,midfield}') is null or
       appfoot.stat_num(team#>'{teamStrength,defense}') is null then
      raise exception using errcode = '22023', message = 'Clube sem identificação, elenco, escalação ou teamStrength válido.';
    end if;
    if exists (select from pg_catalog.jsonb_array_elements(team->'players') p
      where pg_catalog.jsonb_typeof(p.value) is distinct from 'object'
         or pg_catalog.jsonb_typeof(p.value->'id') is distinct from 'string'
         or pg_catalog.char_length(p.value->>'id') not between 1 and 128) then
      raise exception using errcode = '22023', message = 'Jogador sem identificador válido no checkpoint.';
    end if;
  end loop;
  if not exists (select from pg_catalog.jsonb_array_elements(st->'clubs') c where c.value->'id' = st->'clubId') then
    raise exception using errcode = '22023', message = 'O clube gerenciado não pertence ao checkpoint.';
  end if;
end;
$$;

create or replace function public.af_commit(p_id uuid, p_name text, p_expected int, p_op uuid,
    p_state jsonb, p_archives jsonb, p_parent uuid default null, p_parent_rev int default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  u uuid := appfoot.locked_uid(); lib uuid; current_rev integer; next_rev integer; replay integer;
  parent_rev integer; title text; a jsonb; payload jsonb; yr integer; rd integer; blob_id uuid;
begin
  if p_id is null or p_op is null or p_expected is null or p_expected < 0 then
    raise exception using errcode = '22023', message = 'Informe id, operação e revisão esperada não negativa.';
  end if;
  select m.library_id into lib from appfoot.members m where m.user_id = u;
  if lib is null then
    if p_expected > 0 then return pg_catalog.jsonb_build_object('rev',0,'conflict',true); end if;
    lib := appfoot.ensure_library(u);
  end if;
  -- Abrange a ausência de linha na criação, o CAS entre dispositivos, a decisão de
  -- abandonar a biblioteca e a leitura do pai ao copiar. Não bloqueia as leituras.
  perform 1 from appfoot.libraries l where l.id = lib for no key update;
  select o.rev into replay from appfoot.commit_ops o where (o.library_id,o.save_id,o.op) = (lib,p_id,p_op);
  if found then return pg_catalog.jsonb_build_object('rev',replay,'conflict',false); end if;
  select s.rev into current_rev from appfoot.saves s where (s.library_id,s.id) = (lib,p_id);
  if p_expected <> coalesce(current_rev, 0) then
    return pg_catalog.jsonb_build_object('rev',coalesce(current_rev,0),'conflict',true);
  end if;
  title := pg_catalog.btrim(p_name);
  if title is null or pg_catalog.char_length(title) not between 1 and 120 or title ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Nome de save inválido (1 a 120 caracteres).';
  end if;
  if (p_parent is null) <> (p_parent_rev is null) or
     (p_parent is not null and (p_expected <> 0 or p_parent = p_id or p_parent_rev < 0)) then
    raise exception using errcode = '22023', message = 'Pai e revisão só são válidos juntos, na criação de uma cópia.';
  end if;
  if p_parent is not null then
    select s.rev into parent_rev from appfoot.saves s where (s.library_id,s.id) = (lib,p_parent);
    if parent_rev is null or p_parent_rev > parent_rev then
      raise exception using errcode = '22023', message = 'Save de origem ou revisão indisponível.';
    end if;
  end if;
  perform appfoot.check_state(p_state);
  if appfoot.array_size(p_archives) not between 0 and 38 or pg_catalog.octet_length(p_archives::text) > 16777216 then
    raise exception using errcode = '22023', message = 'Esperado array de até 38 arquivos e 16 MiB por commit.';
  end if;
  next_rev := p_expected + 1;
  if current_rev is null then
    if (select pg_catalog.count(*) from appfoot.saves s where s.library_id = lib) >= 64 then
      raise exception using errcode = '22023', message = 'Limite de 64 saves por biblioteca.';
    end if;
    insert into appfoot.saves (library_id,id,name,rev,season,round,club_id,updated_at,state)
      values (lib,p_id,title,next_rev,appfoot.game_int(p_state->'season',999999),appfoot.game_int(p_state->'round',39),
        p_state->>'clubId',pg_catalog.clock_timestamp(),p_state);
    if p_parent is not null then
      insert into appfoot.rounds (library_id,save_id,season,round,rev,data_id)
        select lib,p_id,r.season,r.round,next_rev,r.data_id from appfoot.rounds r
        where (r.library_id,r.save_id) = (lib,p_parent) and r.rev <= p_parent_rev;
    end if;
  else
    update appfoot.saves set name = title, rev = next_rev, season = appfoot.game_int(p_state->'season',999999),
      round = appfoot.game_int(p_state->'round',39), club_id = p_state->>'clubId', updated_at = pg_catalog.clock_timestamp(), state = p_state
      where (library_id,id) = (lib,p_id);
  end if;
  for a in select value from pg_catalog.jsonb_array_elements(p_archives) loop
    yr := appfoot.game_int(a->'season',999999); rd := appfoot.game_int(a->'round',38); payload := a->'data';
    if yr is null or rd is null or appfoot.array_size(payload->'matches') not between 0 and 20 or
       appfoot.array_size(payload->'clubs') not between 0 and 40 or pg_catalog.octet_length(payload::text) > 4194304 then
      raise exception using errcode = '22023', message = 'Rodada inválida: confira temporada, rodada, matches, clubs e teto de 4 MiB.';
    end if;
    if exists (select from pg_catalog.jsonb_array_elements(payload->'matches') f
                 where (f.value->>'division' in ('A','B')) is not true) or
       exists (select from pg_catalog.jsonb_array_elements(payload->'clubs') c where pg_catalog.jsonb_typeof(c.value) <> 'object') then
      raise exception using errcode = '22023', message = 'Arquivo deve conter partidas com divisão A/B e objetos de clubes.';
    end if;
    select r.data_id into blob_id from appfoot.rounds r where (r.library_id,r.save_id,r.season,r.round) = (lib,p_id,yr,rd);
    if found then
      if (select d.data from appfoot.round_data d where d.id = blob_id) <> payload then
        raise exception using errcode = '22023', message = 'Já existe outro arquivo imutável para esta rodada.';
      end if;
    else
      insert into appfoot.round_data (data) values (payload) returning id into blob_id;
      insert into appfoot.rounds (library_id,save_id,season,round,rev,data_id) values (lib,p_id,yr,rd,next_rev,blob_id);
    end if;
  end loop;
  insert into appfoot.commit_ops (library_id,save_id,op,rev) values (lib,p_id,p_op,next_rev);
  return pg_catalog.jsonb_build_object('rev',next_rev,'conflict',false);
end;
$$;

-- Consultas do DONO no Table/SQL Editor, não RPCs. Filtros por library_id e save_id
-- são úteis antes de expandir JSON de toda a carreira. Notas ausentes ficam NULL.
create or replace view appfoot.v_players with (security_invoker = true) as
select s.library_id, s.id as save_id, s.season, s.round, s.rev, c.value->>'division' as division,
  c.value->>'id' as club_id, p.value->>'id' as player_id, p.value->>'name' as player_name,
  p.value->>'position' as position, appfoot.stat_num(p.value->'goals') as goals,
  appfoot.stat_num(p.value->'minutes') as minutes, appfoot.stat_num(p.value->'rating') as rating,
  appfoot.stat_num(p.value->'overall') as overall, appfoot.stat_num(p.value->'potential') as potential,
  appfoot.stat_num(p.value->'matchRating') as match_rating,
  appfoot.stat_num(p.value->'averageMatchRating') as average_match_rating,
  appfoot.stat_num(p.value->'ratedGames') as rated_games
from appfoot.saves s cross join lateral pg_catalog.jsonb_array_elements(s.state->'clubs') c
  cross join lateral pg_catalog.jsonb_array_elements(c.value->'players') p;
create or replace view appfoot.v_strength with (security_invoker = true) as
select s.library_id, s.id as save_id, s.season, s.round, s.rev, c.value->>'division' as division,
  c.value->>'id' as club_id, c.value->>'name' as club_name, appfoot.stat_num(c.value#>'{teamStrength,attack}') as attack,
  appfoot.stat_num(c.value#>'{teamStrength,midfield}') as midfield, appfoot.stat_num(c.value#>'{teamStrength,defense}') as defense
from appfoot.saves s cross join lateral pg_catalog.jsonb_array_elements(s.state->'clubs') c;
create or replace view appfoot.v_matches with (security_invoker = true) as
select r.library_id, r.save_id, r.season, r.round, r.rev, f.value->>'division' as division,
  f.value->>'home' as home, f.value->>'away' as away, appfoot.stat_num(f.value#>'{score,0}') as home_goals,
  appfoot.stat_num(f.value#>'{score,1}') as away_goals, f.value as match
from appfoot.rounds r join appfoot.round_data d on d.id = r.data_id
  cross join lateral pg_catalog.jsonb_array_elements(d.data->'matches') f;
create or replace view appfoot.v_goals with (security_invoker = true) as
select m.library_id, m.save_id, m.season, m.round, m.division, m.home, m.away,
  appfoot.stat_num(e.value->'minute') as minute, e.value->>'team' as club_id, e.value->>'player' as player_id,
  e.value->>'text' as description
from appfoot.v_matches m cross join lateral pg_catalog.jsonb_array_elements(
  case when pg_catalog.jsonb_typeof(m.match->'events') = 'array' then m.match->'events' else '[]'::jsonb end) e
where e.value->>'type' = 'goal';

create or replace view appfoot.v_match_ratings with (security_invoker = true) as
select m.library_id, m.save_id, m.season, m.round, m.division, m.home, m.away,
  side.value->>'id' as club_id, p.value->>'id' as player_id,
  appfoot.stat_num(p.value->'minutes') as minutes, appfoot.stat_num(p.value->'goals') as goals,
  appfoot.stat_num(p.value->'matchRating') as match_rating
from appfoot.v_matches m cross join lateral pg_catalog.jsonb_array_elements(m.match->'sides') side
  cross join lateral pg_catalog.jsonb_array_elements(side.value->'stats') p
where appfoot.stat_num(p.value->'minutes') > 0;
create or replace view appfoot.v_round_players with (security_invoker = true) as
select r.library_id, r.save_id, r.season, r.round, c.value->>'division' as division,
  c.value->>'id' as club_id, c.value->'teamStrength' as team_strength,
  p.value->>'id' as player_id, p.value->>'name' as player_name,
  appfoot.stat_num(p.value->'overall') as overall, appfoot.stat_num(p.value->'potential') as potential,
  appfoot.stat_num(p.value->'goals') as season_goals, appfoot.stat_num(p.value->'averageMatchRating') as average_match_rating,
  p.value as player
from appfoot.rounds r join appfoot.round_data d on d.id = r.data_id
  cross join lateral pg_catalog.jsonb_array_elements(d.data->'clubs') c
  cross join lateral pg_catalog.jsonb_array_elements(c.value->'players') p;

-- Remover ACLs inclusive de PUBLIC, service_role e de grants automáticos/customizados
-- do criador. Apenas objetos deste pacote. Não mudar grants/defaults do schema public.
do $acl$
declare obj record; grantee_sql text;
begin
  for obj in
    with objects(kind, target, acl, owner_id, privilege_kind) as (
      select 'schema', 'appfoot', n.nspacl, n.nspowner, 'n'::"char" from pg_catalog.pg_namespace n where n.nspname = 'appfoot'
      union all
      select 'table',pg_catalog.format('appfoot.%I',c.relname),c.relacl,c.relowner,'r'::"char"
        from pg_catalog.pg_class c where c.relnamespace = 'appfoot'::regnamespace and c.relname in
        ('catalog','libraries','members','pair_codes','saves','commit_ops','round_data','rounds','v_players','v_strength','v_matches','v_goals','v_match_ratings','v_round_players')
      union all
      select 'function',p.oid::regprocedure::text,p.proacl,p.proowner,'f'::"char" from pg_catalog.pg_proc p where
        (p.pronamespace = 'appfoot'::regnamespace and p.proname in
          ('uid','locked_uid','ensure_library','array_size','stat_num','game_int','check_state')) or
        (p.pronamespace = 'public'::regnamespace and p.proname in
          ('af_library','af_pair_code','af_pair','af_catalog','af_list','af_load','af_round','af_past_duels','af_commit'))
    ) select distinct o.kind, o.target, a.grantee from objects o cross join lateral
      pg_catalog.aclexplode(coalesce(o.acl,pg_catalog.acldefault(o.privilege_kind,o.owner_id))) a where a.grantee <> o.owner_id
  loop
    grantee_sql := case when obj.grantee = 0 then 'public' else pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(obj.grantee)) end;
    execute pg_catalog.format('revoke all privileges on %s %s from %s', obj.kind, obj.target, grantee_sql);
  end loop;
end;
$acl$;
comment on function public.af_library() is 'AppFoot: RPC v1';
comment on function public.af_pair_code() is 'AppFoot: RPC v1';
comment on function public.af_pair(text) is 'AppFoot: RPC v1';
comment on function public.af_catalog() is 'AppFoot: RPC v1';
comment on function public.af_list() is 'AppFoot: RPC v1';
comment on function public.af_load(uuid) is 'AppFoot: RPC v1';
comment on function public.af_round(uuid,int,int) is 'AppFoot: RPC v1';
comment on function public.af_past_duels(uuid,text,int[],int) is 'AppFoot: RPC v1';
comment on function public.af_commit(uuid,text,int,uuid,jsonb,jsonb,uuid,int) is 'AppFoot: RPC v1';
grant execute on function public.af_library(), public.af_pair_code(), public.af_pair(text), public.af_catalog(),
  public.af_list(), public.af_load(uuid), public.af_round(uuid,int,int), public.af_past_duels(uuid,text,int[],int),
  public.af_commit(uuid,text,int,uuid,jsonb,jsonb,uuid,int) to authenticated;
notify pgrst, 'reload schema';
commit;
