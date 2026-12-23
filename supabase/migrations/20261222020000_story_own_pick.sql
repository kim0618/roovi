-- STORY 사진은 올린 사람이 고른다 (12/22 사용자 결정)
-- 전: 보는 사람마다 STORY 화면에서 남의 대표 사진을 바꿈(story_picks, 내 STORY에만 적용) → 멤버마다 STORY가 달랐다.
-- 후: 내 사진 ⋯ 메뉴 "오늘의 STORY로"로 그날·그 룸에 들어갈 내 사진 1장을 고르고, 모든 멤버에게 같게 보인다.
--     안 고르면 전처럼 자동(❤️ 가장 많은 것, 같으면 늦게 올린 것). 사진이 사라지기 전까지는 다시 고를 수 있다.
alter table public.posts add column story_pick boolean not null default false;
create unique index posts_story_pick_one on public.posts (room_id, record_date, author_id) where story_pick and deleted_at is null;
grant select (story_pick) on public.posts to authenticated;

create function public.set_story_post(p_post uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); x public.posts;
begin
  select * into x from public.posts p
  where p.id = p_post and p.author_id = u and p.deleted_at is null and p.expires_at > private.now()
    and exists (select 1 from public.room_members r where r.room_id = p.room_id and r.user_id = u)
  for update;
  if x.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.posts set story_pick = false
  where room_id = x.room_id and record_date = x.record_date and author_id = u and story_pick and id <> x.id;
  update public.posts set story_pick = true where id = x.id;
end $$;

revoke all on function public.set_story_post(uuid) from public, anon;
grant execute on function public.set_story_post(uuid) to authenticated;

-- 예전 "보는 사람이 바꾼 것"은 버린다. 표와 권한은 운영 앱(전 판)이 아직 읽으므로 새 앱 배포 뒤 다음 마이그레이션에서 지운다
delete from public.story_picks;
