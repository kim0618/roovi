import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { addComment, blockUser, deletePost, getPost, meId, now, toggleReaction, useQuery, userById } from '@/data/api';
import { formatAgo, formatExpiry, formatTime, shortLabel } from '@/lib/day';
import { Avatar, Btn, confirmAsk, goBack, ErrorBox, Field, Loading, notify, Photo, Screen, T, theme } from '@/ui/kit';

const EMOJIS = ['❤️', '😂', '😮', '😢', '👍', '🎉'];

/** 사진 상세: 반응·댓글·저장·신고·삭제, 같은 날 사진 넘기기 */
export default function PostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(() => getPost(id), [id]);
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);

  if (q.loading) return <Screen title="">{<Loading />}</Screen>;
  if (q.error || !q.data)
    return (
      <Screen title="">
        <ErrorBox message={q.error ?? '사진을 볼 수 없어요'} />
      </Screen>
    );

  const { post, author, room, date, expiresAt, dayPostIds } = q.data;
  const mine = post.authorId === meId();
  const idx = dayPostIds.indexOf(post.id);
  const prev = dayPostIds[idx - 1];
  const next = dayPostIds[idx + 1];

  return (
    <Screen
      title={`${room.name} · ${shortLabel(date)}`}
      right={
        <Pressable onPress={() => setMenu(!menu)} hitSlop={10}>
          <T bold>···</T>
        </Pressable>
      }
      footer={
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field value={text} onChange={setText} placeholder="댓글 남기기" maxLength={200} />
          </View>
          <Btn
            label="보내기"
            disabled={!text.trim()}
            style={{ marginBottom: 26 }}
            onPress={async () => {
              await addComment(post.id, text.trim());
              setText('');
            }}
          />
        </View>
      }>
      {menu && (
        <View style={{ borderWidth: 1, borderColor: theme.line, borderRadius: 12, overflow: 'hidden' }}>
          <Btn label="이 사진 저장" kind="text" onPress={() => notify('기기에 저장해요. (기능 구현 단계에서 연결)')} />
          {mine ? (
            <Btn
              label="삭제"
              kind="danger"
              onPress={() =>
                confirmAsk('룸에서 더 이상 보이지 않아요.\n이미 저장한 멤버의 기기에는 남을 수 있어요.', async () => {
                  await deletePost(post.id);
                  goBack(`/room/${room.id}`);
                }, '삭제')
              }
            />
          ) : (
            <>
              <Btn label="신고" kind="danger" onPress={() => router.push(`/report/${post.id}`)} />
              <Btn
                label={`${author.name}님 차단`}
                kind="danger"
                onPress={() =>
                  confirmAsk(`${author.name}님의 사진과 댓글이 더 이상 보이지 않아요.`, async () => {
                    await blockUser(author.id);
                    goBack(`/room/${room.id}`);
                  }, '차단')
                }
              />
            </>
          )}
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Avatar user={author} size={32} />
        <T bold>{mine ? '나' : author.name}</T>
        <T small faint>
          {formatTime(post.createdAt)}
        </T>
      </View>

      <Photo uri={post.photo} />

      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Btn label="‹ 이전" kind="text" disabled={!prev} onPress={() => prev && router.replace(`/post/${prev}`)} />
        <T small faint style={{ alignSelf: 'center' }}>
          이날 {idx + 1}/{dayPostIds.length}
        </T>
        <Btn label="다음 ›" kind="text" disabled={!next} onPress={() => next && router.replace(`/post/${next}`)} />
      </View>

      {!!post.message && <T>{post.message}</T>}
      <T small faint>
        {formatExpiry(expiresAt)}에 사라져요
      </T>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {EMOJIS.map((e) => {
          const r = post.reactions.find((x) => x.emoji === e);
          const on = r?.userIds.includes(meId());
          return (
            <Pressable
              key={e}
              onPress={() => toggleReaction(post.id, e)}
              style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: on ? theme.primary : theme.fill, flexDirection: 'row', gap: 4 }}>
              <T>{e}</T>
              {!!r && <T style={{ color: on ? '#fff' : theme.text }}>{r.userIds.length}</T>}
            </Pressable>
          );
        })}
      </View>
      {post.reactions.length > 0 && (
        <T small sub>
          {post.reactions.map((r) => `${r.emoji} ${r.userIds.map((u) => (u === meId() ? '나' : userById(u).name)).join(', ')}`).join('   ')}
        </T>
      )}

      <View style={{ gap: 12, marginTop: 4 }}>
        <T small sub bold>
          댓글 {post.comments.length}
        </T>
        {post.comments.length === 0 && (
          <T small faint>
            첫 댓글을 남겨 보세요
          </T>
        )}
        {post.comments.map((c) => {
          const u = userById(c.authorId);
          return (
            <View key={c.id} style={{ flexDirection: 'row', gap: 8 }}>
              <Avatar user={u} size={24} />
              <View style={{ flex: 1 }}>
                <T small>
                  <T small bold>
                    {c.authorId === meId() ? '나' : u.name}
                  </T>
                  {'  '}
                  {c.text}
                </T>
                <T small faint>
                  {formatAgo(c.createdAt, now())}
                </T>
              </View>
            </View>
          );
        })}
      </View>
    </Screen>
  );
}
