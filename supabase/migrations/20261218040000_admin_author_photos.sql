-- 신고 판단용: 처리 전 신고가 있는 사람의 최근 사진(그 사람이 올린 것만) (12/18)
-- 사진 한 장만 보고 정지하지 않도록 맥락을 본다. 같은 룸의 다른 사람 사진은 보지 않는다.
-- 목록을 열 때, 사진 파일을 받을 때마다 기록을 남긴다. 개인정보처리방침에 적는다.

create function public.admin_author_photos(p_report uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); au uuid; out json;
begin
  select r.author_id into au from public.reports r where r.id = p_report and r.status = 'open';
  if au is null then raise exception 'not_found'; end if;
  select coalesce(json_agg(json_build_object(
      'image', i.id, 'posted_at', i.created_at, 'message', i.message,
      'rooms', (select string_agg(distinct m.name, ', ') from public.posts x join public.rooms m on m.id = x.room_id
        where x.image_id = i.id and x.deleted_at is null),
      'reported', exists (select 1 from public.reports z where z.image_id = i.id)
    ) order by i.created_at desc), '[]'::json) into out
  from public.images i
  where i.owner_id = au and i.status = 'posted'
    and exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > private.now());
  insert into private.admin_log (admin_id, action, target) values (a, 'view_author_photos', au::text);
  return out;
end $$;

-- 사진 파일 위치: 그 신고의 작성자가 올린, 아직 보이는 사진만
create function public.admin_author_image(p_report uuid, p_image uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select i.r2_key into k from public.reports r join public.images i on i.owner_id = r.author_id
  where r.id = p_report and r.status = 'open' and i.id = p_image and i.status = 'posted';
  if k is null then raise exception 'not_found'; end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'view_author_photo', p_image::text);
  return k;
end $$;

revoke execute on function public.admin_author_photos(uuid), public.admin_author_image(uuid, uuid) from public, anon;
grant execute on function public.admin_author_photos(uuid), public.admin_author_image(uuid, uuid) to authenticated;
