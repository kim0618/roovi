import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { meId, now, toggleReaction, userById } from '@/data/api';
import type { Post } from '@/data/types';
import { formatAgo, formatTime } from '@/lib/day';
import { Avatar, HAND_FONT, PAPER, Photo, theme } from '@/ui/kit';
import { Burst, DoubleTap } from '@/ui/motion';
import { pushOnce } from '@/lib/nav';

/** 하트 말고 고를 수 있는 반응 (사진 상세와 같은 6개 중 나머지) */
const MORE = ['😂', '😮', '😢', '👍', '🎉'];
const INK = '#3B2F27';

/**
 * 사진 카드 = 폴라로이드 (12/15 2차, "우리 앱만의 모양이 피드에서 끊긴다" 보완)
 * - 한 번 톡 = 사진 상세, 두 번 톡 = 좋아요(큰 하트)
 * - 크림색 종이 안에 사진, 사진 아래 여백에 한 줄을 손글씨로. 카드마다 아주 살짝 기울기가 다르다
 * - 올린 사람·시각은 사진 왼쪽 위 알약
 * - 반응은 종이 밖 아래 한 줄: 왼쪽 반응한 얼굴, 오른쪽 하트 + 내가 고른 이모지 + 이모지 고르기 + 댓글.
 *   하트는 따로, 이모지는 한 사람이 하나(12/22): 고른 이모지 칸은 많아야 하나, 다른 이모지를 고르면 바꿔 끼운다
 * - 하트 숫자는 안 보여 준다(10명 룸이라 인기 숫자보다 "누가"가 궁금하다). 얼굴마다 그 사람이 남긴 이모지를 작게 붙이고, 5명부터 +N
 * - 그 아래 최근 댓글 한 줄(이름 + 내용). 누르면 사진 상세
 * room을 주면(홈) 알약에 룸 이름을 붙이고 시각은 "2시간 전"
 */
export function PostCard({ p, room }: { p: Post; room?: { id: string; name: string; isPersonal: boolean } }) {
  const author = userById(p.authorId);
  const reactors = [...new Set(p.reactions.flatMap((r) => r.userIds))];
  // 그 사람이 남긴 반응(하트와 이모지를 둘 다 남겼으면 이모지: 하트보다 더 많은 걸 말해 준다)
  const emojiOf = (u: string) => {
    const mineList = p.reactions.filter((r) => r.userIds.includes(u)).map((r) => r.emoji);
    return mineList.find((e) => e !== '❤️') ?? mineList[0];
  };
  const last = p.comments[p.comments.length - 1];
  const nameOf = (u: string) => (u === meId() ? '나' : userById(u).name);
  const mine = (e: string) => !!p.reactions.find((r) => r.emoji === e)?.userIds.includes(meId());
  const heart = mine('❤️');
  const myOther = MORE.find(mine);
  const [picking, setPicking] = useState(false);
  // 카드마다 기울기를 조금씩 다르게 (id로 정해서 다시 그려도 같은 각도)
  const tilt = ([...p.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 5) * 0.3 - 0.6;

  return (
    <View style={{ paddingTop: 18, paddingHorizontal: 16, gap: 8 }}>
      <DoubleTap
        onSingle={() => pushOnce(`/post/${p.id}`)}
        onDouble={() => !heart && toggleReaction(p.id, '❤️')}
        accessibilityLabel={`${author.name}의 사진`}
        style={[st.paper, { transform: [{ rotate: `${tilt}deg` }] }]}>
        <View>
          <Photo uri={p.photo} radius={2} />
          <View style={st.pill} pointerEvents="none">
            <Avatar user={author} size={20} />
            <Text style={st.pillName}>{p.authorId === meId() ? '나' : author.name}</Text>
            <Text style={st.pillTime}>{room ? `${room.name} · ${formatAgo(p.createdAt, now())}` : formatTime(p.createdAt)}</Text>
          </View>
        </View>
        <Text numberOfLines={2} style={[st.hand, { fontFamily: HAND_FONT }]}>
          {p.message}
        </Text>
      </DoubleTap>

      <View style={st.bar}>
        {reactors.length > 0 && (
          <Pressable onPress={() => pushOnce(`/post/${p.id}`)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${reactors.length}명이 반응`} style={st.faces}>
            {reactors.slice(0, 4).map((u, i) => (
              <View key={u} style={{ marginLeft: i ? -4 : 0 }}>
                <View style={st.face}>
                  <Avatar user={userById(u)} size={22} />
                </View>
                <Text style={st.badge}>{emojiOf(u)}</Text>
              </View>
            ))}
            {reactors.length > 4 && <Text style={st.more}>+{reactors.length - 4}</Text>}
          </Pressable>
        )}
        <View style={{ flex: 1 }} />
        <Burst on={heart} onPress={() => toggleReaction(p.id, '❤️')} hitSlop={6} accessibilityLabel={heart ? '좋아요 취소' : '좋아요'} style={st.icon}>
          <Ionicons name={heart ? 'heart' : 'heart-outline'} size={24} color={heart ? theme.primaryText : theme.text} />
        </Burst>
        {myOther && (
          <Burst key={myOther} on onPress={() => toggleReaction(p.id, myOther)} hitSlop={4} accessibilityLabel={`${myOther} 반응 취소`} style={st.icon}>
            <Text style={{ fontSize: 20 }}>{myOther}</Text>
          </Burst>
        )}
        <Pressable onPress={() => setPicking((v) => !v)} hitSlop={6} accessibilityRole="button" accessibilityLabel="반응 고르기" style={st.icon}>
          <Ionicons name={picking ? 'close' : 'happy-outline'} size={23} color={theme.text} />
        </Pressable>
        <Pressable onPress={() => pushOnce(`/post/${p.id}`)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`댓글 ${p.comments.length}`} style={[st.icon, { flexDirection: 'row', gap: 3, width: undefined, paddingLeft: 6 }]}>
          <Ionicons name="chatbubble-outline" size={21} color={theme.text} />
          {p.comments.length > 0 && <Text style={st.commentN}>{p.comments.length}</Text>}
        </Pressable>

        {picking && (
          <View style={st.picker}>
            {MORE.map((e) => (
              <Burst
                key={e}
                on={mine(e)}
                onPress={() => {
                  toggleReaction(p.id, e);
                  setPicking(false);
                }}
                hitSlop={4}
                accessibilityLabel={`${e} 반응`}
                style={st.pick}>
                <Text style={{ fontSize: 24 }}>{e}</Text>
              </Burst>
            ))}
          </View>
        )}
      </View>

      {last && (
        <Pressable onPress={() => pushOnce(`/post/${p.id}`)} accessibilityRole="button" accessibilityLabel={`최근 댓글 ${nameOf(last.authorId)}: ${last.text}`} style={st.comment}>
          <Text numberOfLines={1} style={st.commentText}>
            <Text style={st.commentName}>{nameOf(last.authorId)}</Text> {last.text}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  paper: {
    backgroundColor: PAPER,
    padding: 10,
    paddingBottom: 4,
    borderRadius: 3,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  hand: { color: INK, fontSize: 24, lineHeight: 30, minHeight: 34, paddingHorizontal: 4, paddingTop: 4 },
  pill: { position: 'absolute', top: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingLeft: 4, paddingRight: 10, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)' },
  pillName: { color: '#fff', fontSize: 13, fontWeight: '700' },
  pillTime: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 2 },
  icon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  commentN: { color: theme.text, fontSize: 13, fontWeight: '600' },
  faces: { flexDirection: 'row', alignItems: 'center', paddingBottom: 4 },
  face: { borderRadius: 13, borderWidth: 2, borderColor: theme.bg },
  // 얼굴 오른쪽 아래에 겹치는 작은 이모지
  badge: { position: 'absolute', right: -5, bottom: -5, fontSize: 11, lineHeight: 14 },
  more: { color: theme.sub, fontSize: 12, fontWeight: '700', marginLeft: 8 },
  comment: { marginTop: -4, paddingHorizontal: 4, paddingBottom: 2 },
  commentText: { color: theme.sub, fontSize: 14, lineHeight: 20 },
  commentName: { color: theme.text, fontWeight: '700' },
  picker: {
    position: 'absolute',
    right: 30,
    bottom: 42,
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 26,
    backgroundColor: theme.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.line,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  pick: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
});
