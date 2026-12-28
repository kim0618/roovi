import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { addComment, blockUser, deleteComment, deletePost, editComment, editPost, getPost, markPostSeen, meId, now, setStoryPost, toggleCommentLike, toggleReaction, useQuery, userById } from '@/data/api';
import { formatAgo, formatTime, recordDateOf, shortLabel, weekdayOf } from '@/lib/day';
import { AlignPicker, alignOf, Avatar, confirmAsk, ErrorBox, goBack, notify, Photo, Polaroid, PolaroidLine, Screen, Skeleton, paperOf, TextShot, TextShotInput, theme } from '@/ui/kit';
import type { Align } from '@/data/types';
import { Burst, DoubleTap, StretchDots } from '@/ui/motion';
import { PhotoViewer } from '@/ui/PhotoViewer';
import { useBackToClose } from '@/lib/backClose';
import { showSheet } from '@/lib/overlay';
import { fileName, savePhoto, tellSaved } from '@/lib/save';
import { pushOnce } from '@/lib/nav';

const EMOJIS = ['❤️', '😂', '😮', '😢', '👍', '🎉'];
const DAY = 24 * 60 * 60 * 1000;

/**
 * 사진 상세 (12/15)
 * - 머리: 룸 이름 + 날짜, 오른쪽 ⋯ 는 작은 메뉴(저장·신고·차단·삭제, 내 사진은 수정·삭제)
 * - 사진 한 번 톡 = 크게 보기(12/22, 확대·옮기기), 두 번 톡 = 좋아요
 * - 수정(12/21): 내 사진의 한 줄을 그 자리에서 고친다(사진은 그대로, 이 룸 게시물만)
 * - 올린 사람 줄 오른쪽에 남은 날 알약("6일 남음", 마지막 날은 루비)
 * - 사진 위 점으로 그날 몇 번째인지, 사진 양옆을 누르면 이전·다음
 * - 반응: 누가 했는지 얼굴 겹침 + 이름, 그 아래 이모지 줄(내가 고른 건 루비 밑줄)
 * - 댓글 입력은 둥근 칸 + 오른쪽 루비 보내기 동그라미
 */
export default function PostDetail() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const q = useQuery(() => getPost(id), [id]);
  // 사진을 열어 봤으면 그 사진의 새 사진·반응·댓글 알림은 읽음(푸시·룸에서 바로 들어와도, 12/26)
  useEffect(() => {
    if (q.data) void markPostSeen(id).catch(() => undefined);
  }, [q.data, id]);
  // 앞·뒤 장 사진을 미리 받아 둔다(넘길 때 사진 칸이 회색으로 깜빡이지 않게)
  const near = q.data ? [q.data.dayPhotos[q.data.dayPostIds.indexOf(q.data.post.id) - 1], q.data.dayPhotos[q.data.dayPostIds.indexOf(q.data.post.id) + 1]].filter(Boolean).join('|') : '';
  useEffect(() => {
    if (near) void Image.prefetch(near.split('|')).catch(() => undefined);
  }, [near]);
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<string>();
  // 고칠 때 고르는 정렬(12/26). 수정을 열 때 지금 정렬로 채운다
  const [editAlign, setEditAlign] = useState<Align>('center');
  // 고치는 중인 내 댓글(12/26)
  const [cEdit, setCEdit] = useState<{ id: string; text: string }>();
  const [cSaving, setCSaving] = useState(false);
  // 답글 다는 중인 댓글(12/26 대댓글)
  const [replyTo, setReplyTo] = useState<{ id: string; name: string }>();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const lastTap = useRef<{ id: string; at: number }>(undefined);
  const startReply = (id: string, name: string) => {
    setReplyTo({ id, name });
    inputRef.current?.focus();
  };
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const dismissMenu = useBackToClose(menu, closeMenu);

  if (q.loading) return <Screen title="">{<Skeleton kind="post" />}</Screen>;
  if (q.error || !q.data)
    return (
      <Screen title="">
        <ErrorBox message={q.error ?? '사진을 볼 수 없어요'} />
      </Screen>
    );

  const { post, author, room, date, expiresAt, dayPostIds, authorDayCount, inStory } = q.data;
  const mine = post.authorId === meId();
  const idx = dayPostIds.indexOf(post.id);
  const prev = dayPostIds[idx - 1];
  const next = dayPostIds[idx + 1];
  const daysLeft = Math.max(1, Math.floor((expiresAt - now()) / DAY));
  const lastDay = expiresAt - now() <= DAY;
  const reactors = [...new Set(post.reactions.flatMap((r) => r.userIds))];
  const nameOf = (u: string) => (u === meId() ? '나' : userById(u).name);
  // 12/26 사용자 "옆으로 넘기면 새로 고침되듯 나타남": 화면을 새로 열지(replace) 않고 주소의 사진 번호만 바꾼다.
  // 새 사진을 받는 동안에도 앞 사진이 그대로 보이고, 이 화면에서 쓰던 것(댓글·고치기·메뉴)은 비운다
  const go = (to?: string) => {
    if (!to) return;
    setText('');
    setMenu(false);
    setEditing(undefined);
    setCEdit(undefined);
    setReplyTo(undefined);
    setZoom(false);
    router.setParams({ id: to, from: String(idx) });
  };
  // 옆으로 밀기: 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전 (세로 스크롤은 그대로)
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (g.dx < -50) go(next);
      else if (g.dx > 50) go(prev);
    },
  });
  const showReactors = () =>
    showSheet(
      <View style={{ paddingHorizontal: 20, paddingBottom: 6, gap: 14 }}>
        <Text style={st.sheetTitle}>반응</Text>
        {reactors.map((u) => (
          <View key={u} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar user={userById(u)} size={36} />
            <Text style={[st.cName, { flex: 1, fontSize: 15 }]}>{nameOf(u)}</Text>
            <Text style={{ fontSize: 20 }}>{post.reactions.filter((r) => r.userIds.includes(u)).map((r) => r.emoji).join(' ')}</Text>
          </View>
        ))}
      </View>,
    );
  // 댓글 하트(12/28): 하트를 누르면 켜고 끄고, 댓글 글을 두 번 누르면 켠다. 하트를 꾹 누르면 누른 사람
  const likeComment = (id: string) => toggleCommentLike(post.id, id).catch((e) => notify(e instanceof Error ? e.message : '하트를 남기지 못했어요'));
  // 두 번 누르기는 사진처럼 켜기만 한다(끄기는 하트 버튼으로)
  const tapComment = (id: string, t: number) => {
    if (lastTap.current?.id === id && t - lastTap.current.at < 320) {
      lastTap.current = undefined;
      if (!post.comments.find((x) => x.id === id)?.likes?.includes(meId())) likeComment(id);
    } else lastTap.current = { id, at: t };
  };
  const showLikers = (likes: string[]) =>
    likes.length > 0 &&
    showSheet(
      <View style={{ paddingHorizontal: 20, paddingBottom: 6, gap: 14 }}>
        <Text style={st.sheetTitle}>좋아요</Text>
        {likes.map((u) => (
          <View key={u} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar user={userById(u)} size={36} />
            <Text style={[st.cName, { flex: 1, fontSize: 15 }]}>{nameOf(u)}</Text>
          </View>
        ))}
      </View>,
    );
  const send = async () => {
    if (!text.trim()) return;
    await addComment(post.id, text.trim(), replyTo?.id);
    setText('');
    setReplyTo(undefined);
  };

  const commentRow = (c: (typeof post.comments)[number], reply: boolean) => {
          const u = userById(c.authorId);
          return (
            <View key={c.id} style={{ flexDirection: 'row', gap: 10, marginLeft: reply ? 38 : 0 }}>
              <Avatar user={u} size={reply ? 22 : 28} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.cName}>
                  {c.authorId === meId() ? '나' : u.name} <Text style={st.cTime}>{formatAgo(c.createdAt, now())}{c.edited ? ' · 수정됨' : ''}</Text>
                </Text>
                {cEdit?.id === c.id ? (
                  // 12/26 이용자 의견 "댓글 수정": 그 자리에서 바로 고친다
                  <View style={{ gap: 6 }}>
                    <TextInput
                      value={cEdit.text}
                      onChangeText={(t) => setCEdit({ id: c.id, text: t })}
                      maxLength={200}
                      multiline
                      autoFocus
                      submitBehavior="blurAndSubmit"
                      onSubmitEditing={saveComment}
                      accessibilityLabel="댓글 수정"
                      style={[st.cEditInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
                    />
                    <View style={st.editRow}>
                      <Text onPress={() => setCEdit(undefined)} accessibilityRole="button" style={st.editCancel}>
                        취소
                      </Text>
                      <Text onPress={saveComment} accessibilityRole="button" style={[st.editSave, cSaving && { opacity: 0.5 }]}>
                        {cSaving ? '저장하는 중…' : '저장'}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <>
                    <Text style={st.cText} onPress={(e) => tapComment(c.id, e.timeStamp)} suppressHighlighting>
                      {c.text}
                    </Text>
                    {/* 12/26 대댓글: 누르면 아래 입력 칸이 이 댓글에 답글을 단다(답글에 달아도 같은 원댓글 아래로) */}
                    <Text onPress={() => startReply(c.id, c.authorId === meId() ? '나' : u.name)} accessibilityRole="button" style={st.cReply}>
                      답글 달기
                    </Text>
                  </>
                )}
              </View>
              {/* 내 댓글은 고치기(연필). 고치는 중엔 버튼을 숨긴다 */}
              {c.authorId === meId() && cEdit?.id !== c.id && (
                <Pressable onPress={() => setCEdit({ id: c.id, text: c.text })} hitSlop={6} accessibilityRole="button" accessibilityLabel="댓글 수정하기" style={st.cDel}>
                  <Ionicons name="pencil-outline" size={16} color={theme.sub} />
                </Pressable>
              )}
              {/* 12/26 이용자 의견 "댓글 삭제 필요": 시간 옆 흐린 글씨라 못 찾았다 → 줄 오른쪽 휴지통 버튼 */}
              {(c.authorId === meId() || mine) && cEdit?.id !== c.id && (
                <Pressable onPress={() => confirmAsk('댓글을 지울까요?', undefined, () => deleteComment(post.id, c.id), '삭제')} hitSlop={6} accessibilityRole="button" accessibilityLabel="댓글 삭제" style={st.cDel}>
                  <Ionicons name="trash-outline" size={17} color={theme.sub} />
                </Pressable>
              )}
              {cEdit?.id !== c.id && (() => {
                const likes = c.likes ?? [];
                const on = likes.includes(meId());
                return (
                  <Burst on={on} onPress={() => likeComment(c.id)} onLongPress={() => showLikers(likes)} hitSlop={6} size={26} accessibilityLabel={on ? '댓글 하트 취소' : '댓글에 하트'} style={st.cLike}>
                    <Ionicons name={on ? 'heart' : 'heart-outline'} size={15} color={on ? theme.primaryText : theme.faint} />
                    <Text style={[st.cLikeN, on && { color: theme.primaryText }]}>{likes.length || ' '}</Text>
                  </Burst>
                );
              })()}
            </View>
          );
  };

  const saveComment = async () => {
    if (cSaving || !cEdit || !post) return;
    const before = post.comments.find((x) => x.id === cEdit.id)?.text;
    if (cEdit.text.trim() === before) return setCEdit(undefined);
    setCSaving(true);
    try {
      await editComment(post.id, cEdit.id, cEdit.text);
      setCEdit(undefined);
    } catch (e) {
      notify(e instanceof Error ? e.message : '고치지 못했어요');
    } finally {
      setCSaving(false);
    }
  };

  const saveEdit = async () => {
    if (saving || editing === undefined) return;
    if (editing.trim() === post.message && editAlign === alignOf(post)) return setEditing(undefined);
    setSaving(true);
    try {
      await editPost(post.id, editing, editAlign);
      setEditing(undefined);
    } catch (e) {
      notify(e instanceof Error ? e.message : '고치지 못했어요');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      title={`${room.name} · ${shortLabel(date)} ${weekdayOf(date)}`}
      // 고치는 중에는 자판이 아래 취소·저장을 가리므로(12/24 에뮬레이터) 위 막대 오른쪽에 저장, 댓글 칸은 숨김
      right={
        editing !== undefined ? (
          <Text onPress={saveEdit} accessibilityRole="button" style={[st.editSave, saving && { opacity: 0.5 }]}>
            {saving ? '저장 중…' : '저장'}
          </Text>
        ) : (
        <Pressable onPress={() => (menu ? dismissMenu() : setMenu(true))} hitSlop={10} accessibilityRole="button" accessibilityLabel="더 보기">
          <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
        </Pressable>
        )
      }
      footer={
        editing !== undefined ? undefined : (
        <View style={{ gap: 6 }}>
        {replyTo && (
          <View style={st.replyBar}>
            <Text style={st.replyBarText} numberOfLines={1}>
              {replyTo.name === '나' ? '내 댓글' : `${replyTo.name}님`}에게 답글 남기는 중
            </Text>
            <Pressable onPress={() => setReplyTo(undefined)} hitSlop={8} accessibilityRole="button" accessibilityLabel="답글 취소">
              <Ionicons name="close" size={16} color={theme.sub} />
            </Pressable>
          </View>
        )}
        <View style={st.inputRow}>
          <TextInput
            ref={inputRef}
            value={text}
            onChangeText={(t) => setText(t.replace(/\n/g, ''))}
            placeholder={replyTo ? '답글 남기기' : '댓글 남기기'}
            placeholderTextColor={theme.faint}
            maxLength={200}
            // 12/23 갤럭시 크롬: 한 줄 칸(input)이면 자판 위에 열쇠·카드·위치 줄이 하나 더 떠서 화면을 가렸다.
            // 여러 줄 칸(textarea)엔 안 뜬다. 보이는 건 한 줄 그대로, 엔터는 보내기
            multiline
            submitBehavior="submit"
            onSubmitEditing={send}
            // 웹 여러 줄 칸은 엔터를 보내기로 치지 않아서 직접 받는다(한글 조합 중 엔터는 글자 확정이라 뺀다)
            onKeyPress={(e) => {
              const n = e.nativeEvent as unknown as { key: string; shiftKey?: boolean; isComposing?: boolean };
              if (Platform.OS !== 'web' || n.key !== 'Enter' || n.shiftKey || n.isComposing) return;
              e.preventDefault();
              void send();
            }}
            style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none', resize: 'none', paddingTop: 12, lineHeight: 20 } as object)]}
          />
          <Pressable onPress={send} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel="보내기" style={[st.send, !text.trim() && { opacity: 0.35 }]}>
            <Ionicons name="arrow-up" size={16} color="#fff" />
          </Pressable>
        </View>
        </View>
        )
      }
      overlay={
        menu && (
          <>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => dismissMenu()} accessibilityLabel="메뉴 닫기" />
            <View style={st.menu}>
              {!post.textOnly && <MenuItem close={dismissMenu} label="이 사진 저장" icon="download-outline" onPress={async () => tellSaved(await savePhoto(post.photo, fileName('roovi', room.name, date, userById(post.authorId).name)), '사진을 저장했어요')} />}
              {mine ? (
                <>
                {authorDayCount > 1 && !inStory && (
                  <MenuItem
                    close={dismissMenu}
                    label={date === recordDateOf(now()) ? '오늘의 STORY로' : '이날의 STORY로'}
                    icon="albums-outline"
                    onPress={async () => {
                      try {
                        await setStoryPost(post.id);
                        notify(post.textOnly ? '이 글이 STORY에 들어가요' : '이 사진이 STORY에 들어가요');
                      } catch (e) {
                        notify(e instanceof Error ? e.message : '바꾸지 못했어요');
                      }
                    }}
                  />
                )}
                <MenuItem close={dismissMenu} label="수정" icon="create-outline" onPress={() => {
                  setEditAlign(alignOf(post));
                  setEditing(post.message);
                }} />
                <MenuItem
                  close={dismissMenu}
                  label="삭제"
                  icon="trash-outline"
                  danger
                  onPress={() =>
                    confirmAsk(post.textOnly ? '글을 삭제할까요?' : '사진을 삭제할까요?', '룸에서 더 이상 보이지 않아요. 이미 저장한 멤버의 기기에는 남을 수 있어요.', async () => {
                      await deletePost(post.id);
                      goBack(`/room/${room.id}`);
                    }, '삭제')
                  }
                />
                </>
              ) : (
                <>
                  <MenuItem close={dismissMenu} label="신고" icon="flag-outline" danger onPress={() => pushOnce(`/report/${post.id}`)} />
                  <MenuItem
                    close={dismissMenu}
                    label={`${author.name}님 차단`}
                    icon="remove-circle-outline"
                    danger
                    onPress={() =>
                      confirmAsk(`${author.name}님을 차단할까요?`, '이 사람의 사진과 댓글이 더 이상 보이지 않아요.', async () => {
                        await blockUser(author.id);
                        goBack(`/room/${room.id}`);
                      }, '차단')
                    }
                  />
                </>
              )}
            </View>
          </>
        )
      }>

      {zoom && <PhotoViewer uri={post.photo} onClose={() => setZoom(false)} />}

      {/* 올린 사람 + 남은 날 */}
      <View style={st.head}>
        <Avatar user={author} size={32} />
        <Text style={st.author} numberOfLines={1}>
          {mine ? '나' : author.name}
        </Text>
        <Text style={st.time}>{formatTime(post.createdAt)}</Text>
        {mine && authorDayCount > 1 && inStory && <Text style={st.storyTag}>STORY</Text>}
        <View style={{ flex: 1 }} />
        <View style={[st.left, lastDay && { backgroundColor: theme.primarySoft }]}>
          <Ionicons name="hourglass-outline" size={12} color={lastDay ? theme.primaryText : theme.sub} />
          <Text style={[st.leftText, lastDay && { color: theme.primaryText }]}>{lastDay ? '곧 사라져요' : `${daysLeft}일 남음`}</Text>
        </View>
      </View>

      {/* 방 카드와 같은 폴라로이드(크림 종이 + 아래 손글씨 한 줄). 크게 보는 화면이라 기울이지 않는다(12/24 "들어가면 폴라로이드가 없어지네") */}
      {/* 사진: 위 점 = 그날 몇 번째, 양옆 누르거나 옆으로 밀면 이전·다음, 두 번 톡 = 좋아요 */}
      <Polaroid
        photo={
          <View {...swipe.panHandlers} style={post.textOnly ? StyleSheet.absoluteFill : undefined}>
            {/* 글 카드 수정은 카드 안에서 바로(올리기 화면과 같은 칸) */}
            {post.textOnly && editing !== undefined ? (
              <TextShotInput value={editing} onChange={setEditing} label="글 수정" placeholder="글을 적어 주세요" paper={post.paper} align={editAlign} />
            ) : (
            <DoubleTap style={post.textOnly ? StyleSheet.absoluteFill : undefined} onDouble={() => !post.reactions.find((r) => r.emoji === '❤️')?.userIds.includes(meId()) && toggleReaction(post.id, '❤️')} onSingle={() => !post.textOnly && setZoom(true)} accessibilityLabel={post.textOnly ? '글 (두 번 누르면 좋아요)' : '사진 (한 번 누르면 크게 보기, 두 번 누르면 좋아요)'}>
              {post.textOnly ? <TextShot text={post.message} paper={post.paper} align={alignOf(post)} /> : <Photo uri={post.photo} radius={0} />}
            </DoubleTap>
            )}
            {dayPostIds.length > 1 && (
              <View style={st.dots} pointerEvents="none">
                <StretchDots key={post.id} count={dayPostIds.length} index={idx} from={from !== undefined ? Number(from) : undefined} />
              </View>
            )}
            {prev && (
              <Pressable onPress={() => go(prev)} accessibilityRole="button" accessibilityLabel="이전 사진" style={[st.side, { left: 0 }]}>
                <View style={st.sideBtn}>
                  <Ionicons name="chevron-back" size={18} color="#fff" />
                </View>
              </Pressable>
            )}
            {next && (
              <Pressable onPress={() => go(next)} accessibilityRole="button" accessibilityLabel="다음 사진" style={[st.side, { right: 0, alignItems: 'flex-end' }]}>
                <View style={st.sideBtn}>
                  <Ionicons name="chevron-forward" size={18} color="#fff" />
                </View>
              </Pressable>
            )}
          </View>
        }
        photoBg={post.textOnly ? paperOf(post.paper).bg : undefined}
        caption={editing === undefined ? <PolaroidLine lines={3} align={alignOf(post)}>{post.textOnly ? ' ' : post.message}</PolaroidLine> : null}
      />

      {editing !== undefined ? (
        <View style={{ gap: 8 }}>
          {!post.textOnly && (
          <View style={st.editBox}>
            <TextInput
              value={editing}
              onChangeText={setEditing}
              placeholder="한 줄 남기기"
              placeholderTextColor={theme.faint}
              maxLength={80}
              autoFocus
              accessibilityLabel="한 줄 수정"
              style={[st.editInput, { textAlign: editAlign }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
            />
          </View>
          )}
          <AlignPicker value={editAlign} onChange={setEditAlign} />
          <View style={st.editRow}>
            {editing.length >= 64 && <Text style={st.cTime}>{editing.length}/80</Text>}
            <Text onPress={() => setEditing(undefined)} accessibilityRole="button" style={st.editCancel}>
              취소
            </Text>
            <Text
              onPress={saveEdit}
              accessibilityRole="button"
              style={[st.editSave, saving && { opacity: 0.5 }]}>
              {saving ? '저장하는 중…' : '저장'}
            </Text>
          </View>
        </View>
      ) : null}

      {/* 반응 */}
      <View style={{ gap: 10 }}>
        {reactors.length > 0 && (
          <Pressable onPress={showReactors} accessibilityRole="button" accessibilityLabel="반응한 사람 보기" style={st.reactors}>
            <View style={{ flexDirection: 'row' }}>
              {reactors.slice(0, 4).map((u, i) => (
                <View key={u} style={{ marginLeft: i ? -7 : 0, borderRadius: 12, borderWidth: 2, borderColor: theme.bg }}>
                  <Avatar user={userById(u)} size={20} />
                </View>
              ))}
            </View>
            <Text numberOfLines={1} style={st.reactorText}>
              {reactors.slice(0, 2).map(nameOf).join(', ')}
              {reactors.length > 2 ? ` 외 ${reactors.length - 2}명` : ''}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={theme.faint} />
          </Pressable>
        )}
        <View style={st.emojis}>
          {EMOJIS.map((e) => {
            const r = post.reactions.find((x) => x.emoji === e);
            const on = !!r?.userIds.includes(meId());
            return (
              <Burst key={e} on={on} onPress={() => toggleReaction(post.id, e)} accessibilityLabel={`${e} 반응`} size={40} style={st.emoji}>
                <Text style={{ fontSize: 22, opacity: r || on ? 1 : 0.55 }}>{e}</Text>
                <Text style={[st.emojiCount, on && { color: theme.primaryText }]}>{r ? r.userIds.length : ' '}</Text>
                <View style={[st.underline, on && { backgroundColor: theme.primaryText }]} />
              </Burst>
            );
          })}
        </View>
      </View>

      {/* 댓글 */}
      <View style={{ gap: 14, marginTop: 6 }}>
        <Text style={st.section}>댓글 {post.comments.length}</Text>
        {/* 원댓글 아래에 그 답글들을 들여 쓴다(12/26 대댓글, 한 단계만). 원댓글이 안 보이면(차단 등) 답글은 원댓글처럼 */}
        {post.comments
          .filter((c) => !c.parentId || !post.comments.some((x) => x.id === c.parentId))
          .map((top) => (
            <View key={top.id} style={{ gap: 12 }}>
              {commentRow(top, false)}
              {post.comments.filter((r) => r.parentId === top.id).map((r) => commentRow(r, true))}
            </View>
          ))}
      </View>
    </Screen>
  );
}

function MenuItem({ label, icon, danger, onPress, close }: { close: (after?: () => void) => void; label: string; icon: 'download-outline' | 'albums-outline' | 'create-outline' | 'trash-outline' | 'flag-outline' | 'remove-circle-outline'; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      // 메뉴를 닫는 뒤로 기록 되돌리기가 끝난 뒤에 실행해야 화면 이동이 취소되지 않는다
      onPress={() => close(onPress)}
      accessibilityRole="button"
      style={({ pressed }) => [st.menuItem, pressed && { backgroundColor: theme.dark ? 'rgba(255,255,255,0.05)' : theme.fill }]}>
      <Text style={[st.menuText, danger && { color: theme.danger }]}>{label}</Text>
      <Ionicons name={icon} size={18} color={danger ? theme.danger : theme.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  sheetTitle: { color: theme.text, fontSize: 16, fontWeight: '700', textAlign: 'center', marginBottom: 2 },
  cDel: { width: 32, height: 32, marginTop: -4, marginRight: -6, alignItems: 'center', justifyContent: 'center' },
  menu: { position: 'absolute', top: 6, right: 16, width: 200, borderRadius: 14, overflow: 'hidden', backgroundColor: theme.dark ? '#232227' : theme.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line },
  menuItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  menuText: { color: theme.text, fontSize: 15 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  author: { color: theme.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  // 긴 이름이면 시각이 "오후 / 12:10"으로 갈라졌음(12/23): 줄어드는 쪽은 이름
  time: { color: theme.faint, fontSize: 13, flexShrink: 0 },
  storyTag: { color: theme.primaryText, fontSize: 11, fontWeight: '700', letterSpacing: 0.4, borderWidth: 1, borderColor: theme.primaryText, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
  left: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: 12, backgroundColor: theme.fill },
  leftText: { color: theme.sub, fontSize: 12, fontWeight: '600' },
  dots: { position: 'absolute', top: 10, alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.32)' },
  side: { position: 'absolute', top: 0, bottom: 0, width: '30%', justifyContent: 'center', paddingHorizontal: 8 },
  sideBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  editBox: { borderRadius: 14, backgroundColor: theme.fill, paddingHorizontal: 14, height: 46, justifyContent: 'center' },
  editInput: { color: theme.text, fontSize: 16, paddingVertical: 0, height: 44 },
  cLike: { width: 28, marginTop: -2, marginRight: -6, alignItems: 'center' },
  cLikeN: { color: theme.faint, fontSize: 10, fontWeight: '600', lineHeight: 12, textAlign: 'center' },
  cReply: { color: theme.faint, fontSize: 12, fontWeight: '600', marginTop: 2, alignSelf: 'flex-start' },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  replyBarText: { flex: 1, color: theme.sub, fontSize: 12 },
  cEditInput: { color: theme.text, fontSize: 14, lineHeight: 20, minHeight: 40, borderRadius: 10, backgroundColor: theme.fill, paddingHorizontal: 10, paddingVertical: 8 },
  editRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 18 },
  editCancel: { color: theme.sub, fontSize: 14, fontWeight: '600' },
  editSave: { color: theme.primaryText, fontSize: 14, fontWeight: '700' },
  reactors: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reactorText: { color: theme.sub, fontSize: 13, flexShrink: 1 },
  emojis: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  emoji: { alignItems: 'center', width: 44, gap: 1 },
  emojiCount: { color: theme.sub, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  underline: { width: 18, height: 2, borderRadius: 1, backgroundColor: 'transparent', marginTop: 2 },
  section: { color: theme.sub, fontSize: 13, fontWeight: '700' },
  cName: { color: theme.text, fontSize: 14, fontWeight: '700' },
  cTime: { color: theme.faint, fontSize: 12, fontWeight: '400' },
  cText: { color: theme.text, fontSize: 14, lineHeight: 20 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingLeft: 16, paddingRight: 5, borderRadius: 21, backgroundColor: theme.fill },
  input: { flex: 1, color: theme.text, fontSize: 15, paddingVertical: 0, height: 40 },
  send: { width: 32, height: 32, borderRadius: 16, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' },
});
