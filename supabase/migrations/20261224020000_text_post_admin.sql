-- 글만 올리기(12/24) 관리자 웹: 사진 경로를 주는 관리자 함수 셋이 글 카드(파일 없음)를 "없음(not_found)"으로 오해하지 않게
-- 글 카드면 빈 문자열을 준다. Worker는 빈 경로면 사진 대신 204 + X-Roovi-Text를 돌려주고, 관리자 웹은 한 줄 글을 카드로 그린다

create or replace function public.admin_image(p_image uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_browse(); k text;
begin
  select coalesce(i.r2_key, '') into k from public.images i
  where i.id = p_image and i.status = 'posted'
    and exists (select 1 from public.posts x where x.image_id = i.id and private.live_post(x));
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;

create or replace function public.admin_report_image(p_report uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select coalesce(i.r2_key, '') into k from public.reports r join public.images i on i.id = r.image_id
  where r.id = p_report and i.status in ('posted', 'purge');
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;

create or replace function public.admin_author_image(p_report uuid, p_image uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select coalesce(i.r2_key, '') into k from public.reports r join public.images i on i.owner_id = r.author_id
  where r.id = p_report and r.status = 'open' and i.id = p_image and i.status = 'posted';
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;
