-- 로컬 시험 전용: Supabase가 DB에 미리 만들어 두는 것을 흉내 낸다 (진짜 Supabase에는 넣지 않는다).
-- 역할 anon·authenticated·service_role, auth.users, auth.uid(), public 표·함수 기본 권한.
-- 마이그레이션은 슈퍼유저가 아닌 migrator로 돌려 Supabase의 postgres 역할과 비슷하게 권한 문제를 잡는다.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login password 'pw' noinherit;
grant anon, authenticated, service_role to authenticator;
create role migrator login password 'pw' nosuperuser bypassrls;
grant anon, authenticated, service_role to migrator;
grant create on database roovi to migrator;
grant create, usage on schema public to migrator;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_app_meta_data jsonb not null default '{}',
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);
-- 로그인 회사별 계정(구글 sub·카카오 회원번호). 로그인 계정이 지워지면 같이 지워진다
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  provider_id text not null
);
-- Supabase와 같은 방식: 요청 토큰(JWT)의 sub
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(
    current_setting('request.jwt.claim.sub', true),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  ), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role, migrator;
grant select, references on auth.users to migrator;
grant select on auth.identities to migrator;
grant all on auth.identities to service_role;
grant all on auth.users to service_role;

grant usage on schema public to anon, authenticated, service_role;
-- Supabase 기본: public에 새로 만드는 표·함수·시퀀스는 세 역할 모두 전체 권한
alter default privileges for role migrator in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role migrator in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role migrator in schema public grant all on sequences to anon, authenticated, service_role;
