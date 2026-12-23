-- 하트와 이모지는 따로 (12/22 사용자 "하트랑 이모티콘은 다른건데?")
-- 하트(좋아요)는 이모지와 상관없이 누르고 뺀다. 이모지(😂 😮 😢 👍 🎉)만 한 사람이 사진 하나에 하나, 다른 것을 누르면 바꿔 끼운다.
-- 한 사람이 남길 수 있는 것: 하트 + 이모지 하나까지.
drop index public.reactions_one_per_person;
create unique index reactions_one_emoji_per_person on public.reactions (post_id, user_id) where emoji <> '❤️';

create or replace function private.replace_reaction() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.emoji <> '❤️' then
    delete from public.reactions where post_id = new.post_id and user_id = new.user_id and emoji <> '❤️' and emoji <> new.emoji;
  end if;
  return new;
end $$;
