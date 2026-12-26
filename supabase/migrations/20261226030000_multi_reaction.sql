-- 이모지를 여러 개 (12/26 사용자 결정, 이용자 의견 "이모티콘 하나 말고 전체 사용").
-- 12/22 "한 사람이 사진 하나에 이모지 하나(다른 것을 누르면 바꿔 끼움)"를 되돌린다. 하트는 전처럼 따로.
-- 고를 수 있는 이모지 목록(❤️ 😂 😮 😢 👍 🎉, reactions.emoji 검사)과 같은 이모지 두 번 금지(기본 키)는 그대로라
-- 한 사람이 사진 하나에 남길 수 있는 것은 많아야 6개. 누르기 횟수 한도(reactions_limit)도 그대로.
-- 옛 앱은 다른 이모지를 누르면 화면에서 예전 것을 먼저 빼고 넣으므로 그대로 동작한다(서버만 여러 개를 허용).
drop trigger reactions_one on public.reactions;
drop function private.replace_reaction();
drop index public.reactions_one_emoji_per_person;
