-- 반응은 한 사람이 사진 하나에 하나 (12/22 사용자 "이모티콘이 계속 늘어나면 안될거같은데")
-- 다른 이모지를 누르면 바꿔 끼운다(카톡 공감처럼). 앱은 그대로 넣기만 하고, 넣기 전에 DB가 내 예전 반응을 지운다.

-- 이미 여러 개 남긴 것은 가장 최근 것만 남긴다
delete from public.reactions r
using public.reactions n
where n.post_id = r.post_id and n.user_id = r.user_id
  and (n.created_at, n.emoji) > (r.created_at, r.emoji);

create function private.replace_reaction() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.reactions where post_id = new.post_id and user_id = new.user_id and emoji <> new.emoji;
  return new;
end $$;
revoke execute on function private.replace_reaction() from public, anon, authenticated;

-- 이름 순으로 돈다: reactions_limit(횟수 한도) 다음에 바꿔 끼우기
create trigger reactions_one before insert on public.reactions for each row execute function private.replace_reaction();
create unique index reactions_one_per_person on public.reactions (post_id, user_id);
