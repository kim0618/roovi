import Ionicons from '@expo/vector-icons/Ionicons';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import * as Clipboard from 'expo-clipboard';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { createInvite, getInvites, getRoom, meId, now, revokeInvite, useQuery } from '@/data/api';
import type { Invite } from '@/data/types';
import { Avatar, Btn, Choice, confirmAsk, ErrorBox, notify, Notice, Screen, theme, ToggleRow } from '@/ui/kit';

const HOUR = 60 * 60 * 1000;
const HAND = 'NanumPenScript';

function linkOf(inv: Invite) {
  return `https://roovi.pages.dev/invite/${inv.token}`;
}

async function share(inv: Invite, roomName: string) {
  const url = linkOf(inv);
  const message = `roovi ${roomName} 룸에 초대할게요\n${url}`;
  if (Platform.OS === 'web') {
    if (navigator.share) await navigator.share({ text: message }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(url).catch(() => {});
      notify('링크를 복사했어요');
    }
  } else await Share.share({ message });
}

/**
 * 초대하기 (12/15): 룸 폴라로이드 한 장 + "초대 링크 보내기" 한 번이면 끝
 * - 위: 룸의 가장 최근 사진(없으면 룸 색 + 첫 글자)을 폴라로이드로, 아래 칸에 손글씨 룸 이름, 그 밑에 멤버 얼굴·인원
 * - 링크 조건(유효 시간·횟수·오늘 사진)은 한 줄 요약으로 접어 두고 누르면 펼침
 * - 버튼 한 번에 링크를 만들고 바로 공유창(웹은 복사). 만든 링크는 아래 줄에 [복사]
 */
export default function InviteScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const room = useQuery(() => getRoom(id), [id]);
  const invites = useQuery(() => getInvites(id), [id]);
  const [fontsLoaded] = useFonts({ [HAND]: NanumPenScript_400Regular });
  const [hours, setHours] = useState(24);
  const [uses, setUses] = useState(5);
  const [includeToday, setIncludeToday] = useState(false);
  const [openOpts, setOpenOpts] = useState(false);
  const [made, setMade] = useState<Invite>();
  const members = room.data?.members ?? [];
  const full = members.length >= 10;
  const name = room.data?.room.name ?? '';
  const recent = [...new Set(room.data?.days.flatMap((d) => d.posts).sort((a, b) => b.createdAt - a.createdAt).map((p) => p.photo) ?? [])];
  const latest = recent[0];
  const summary = `${hours === 168 ? '7일' : `${hours}시간`} · ${uses}명 · ${includeToday ? '오늘 사진부터 보여 줌' : '들어온 뒤 사진부터'}`;
  const live = invites.data?.filter((i) => i.expiresAt > now()) ?? [];
  // 만든 링크가 폐기·만료·다 쓰여 목록에서 빠지면 새 링크를 만든다
  const current = made && live.some((i) => i.token === made.token) ? made : undefined;
  const canRevoke = (inv: Invite) => inv.createdBy === meId() || room.data?.room.ownerId === meId();

  // 읽기 실패면 "0/10명" 같은 틀린 숫자 대신 실패 화면
  const failed = room.error ?? invites.error;
  if (failed) return <Screen title="초대하기">{<ErrorBox message={failed} />}</Screen>;
  return (
    <Screen
      title="초대하기"
      right={fresh ? <Btn label="건너뛰기" kind="text" onPress={() => router.replace(`/room/${id}`)} /> : undefined}
      footer={
        <Btn
          label={current ? '링크 다시 보내기' : '초대 링크 보내기'}
          disabled={full || !room.data}
          onPress={async () => {
            const inv = current ?? (await createInvite(id, { hours, maxUses: uses, includeToday }));
            setMade(inv);
            await share(inv, name);
          }}
        />
      }>
      {full && <Notice tone="warn">룸이 가득 찼어요 (10명).</Notice>}

      {/* 룸 폴라로이드: 뒤에 최근 사진 두 장이 부채처럼 펼쳐짐 (Fan cards) */}
      <View style={st.fanBox}>
        {recent.slice(1, 3).map((uri, i) => (
          <FanCard key={uri} uri={uri} side={i === 0 ? -1 : 1} />
        ))}
      <View style={st.polaroid}>
        <View style={[st.shot, { backgroundColor: latest ? theme.fill : room.data?.room.coverColor ?? theme.fill }]}>
          {latest ? <Image source={{ uri: latest }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={st.initial}>{name.slice(0, 1)}</Text>}
        </View>
        <Text numberOfLines={1} style={[st.hand, { fontFamily: fontsLoaded ? HAND : undefined }]}>
          {name}
        </Text>
      </View>
      </View>
      <View style={st.members}>
        <View style={{ flexDirection: 'row' }}>
          {members.slice(0, 6).map((m, i) => (
            <View key={m.user.id} style={{ marginLeft: i ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: theme.bg }}>
              <Avatar user={m.user} size={26} />
            </View>
          ))}
        </View>
        <Text style={st.count}>{members.length}/10명</Text>
      </View>

      {/* 링크 조건: 접어 두고 누르면 펼침 */}
      {!current && (
        <View style={st.opts}>
          <Pressable onPress={() => setOpenOpts((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: openOpts }} style={st.optsHead}>
            <Text style={st.optsLabel}>링크 조건</Text>
            <Text numberOfLines={1} style={st.optsSummary}>
              {summary}
            </Text>
            <Ionicons name={openOpts ? 'chevron-up' : 'chevron-down'} size={16} color={theme.sub} />
          </Pressable>
          {openOpts && (
            <View style={{ gap: 12, paddingTop: 4 }}>
              <Choice
                options={[
                  { label: '1시간', value: 1 },
                  { label: '24시간', value: 24 },
                  { label: '7일', value: 168 },
                ]}
                value={hours}
                onChange={setHours}
              />
              <Choice
                options={[
                  { label: '1명', value: 1 },
                  { label: '5명', value: 5 },
                  { label: '9명', value: 9 },
                ]}
                value={uses}
                onChange={setUses}
              />
              <ToggleRow label="오늘 사진도 보여 주기" value={includeToday} onChange={setIncludeToday} />
            </View>
          )}
        </View>
      )}

      {/* 만든 링크·사용 중인 링크 */}
      {live.length > 0 && (
        <View style={{ gap: 2 }}>
          {live.map((inv) => (
            <View key={inv.token} style={st.link}>
              <Ionicons name="link-outline" size={18} color={inv.token === current?.token ? theme.primaryText : theme.sub} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={st.linkUrl}>
                  {/* 링크 원문은 만든 기기만 안다(DB에는 해시만). 다른 기기에서 만든 링크는 주소를 가리고 폐기만 */}
                  {inv.token.startsWith('id:') ? 'roovi.pages.dev/invite/…' : linkOf(inv).replace('https://', '')}
                </Text>
                <Text style={st.linkMeta}>
                  {inv.uses}/{inv.maxUses}명 · {Math.round((inv.expiresAt - now()) / HOUR)}시간 남음
                </Text>
              </View>
              {!inv.token.startsWith('id:') && (
                <Pressable onPress={() => copy(inv)} hitSlop={6} accessibilityRole="button" accessibilityLabel="링크 복사" style={st.smallBtn}>
                  <Text style={st.smallBtnText}>복사</Text>
                </Pressable>
              )}
              {canRevoke(inv) && (
                <Pressable onPress={() => confirmAsk('이 링크로는 더 이상 들어올 수 없어요.', () => revokeInvite(inv.token), '폐기')} hitSlop={6} accessibilityRole="button" accessibilityLabel="링크 폐기">
                  <Ionicons name="close" size={18} color={theme.faint} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

/** 뒤에 깔린 폴라로이드: 처음엔 앞 장 뒤에 숨어 있다가 옆으로 펼쳐진다 */
function FanCard({ uri, side }: { uri: string; side: -1 | 1 }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(t, { toValue: 1, delay: side < 0 ? 120 : 220, friction: 6, tension: 70, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [t, side]);
  return (
    <Animated.View
      style={[
        st.polaroid,
        st.back,
        {
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, side * 58] }) },
            { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, 14] }) },
            { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', `${side * 11}deg`] }) },
          ],
        },
      ]}>
      <View style={st.shot}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      </View>
      <View style={{ height: 52 }} />
    </Animated.View>
  );
}

async function copy(inv: Invite) {
  if (Platform.OS === 'web') await navigator.clipboard?.writeText(linkOf(inv)).catch(() => {});
  else await Clipboard.setStringAsync(linkOf(inv));
  // 안드로이드 13 이상은 시스템이 복사 미리보기를 직접 띄우므로 겹치지 않게 뺀다
  if (!(Platform.OS === 'android' && Number(Platform.Version) >= 33)) notify('링크를 복사했어요');
}

const st = StyleSheet.create({
  fanBox: { alignItems: 'center', marginTop: 12 },
  back: { position: 'absolute', top: 0, opacity: 0.9 },
  polaroid: {
    alignSelf: 'center',
    width: 220,
    padding: 10,
    paddingBottom: 0,
    backgroundColor: '#FCFAF5',
    borderRadius: 3,
    transform: [{ rotate: '-2deg' }],
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  shot: { width: '100%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { color: '#3B2F27', fontSize: 64, fontWeight: '800' },
  hand: { color: '#3B2F27', fontSize: 26, height: 52, lineHeight: 52, textAlign: 'center' },
  members: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10 },
  count: { color: theme.sub, fontSize: 13 },
  opts: { borderRadius: 14, backgroundColor: theme.fill, paddingHorizontal: 14, paddingVertical: 4, paddingBottom: 10 },
  optsHead: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  optsLabel: { color: theme.text, fontSize: 14, fontWeight: '600' },
  optsSummary: { flex: 1, color: theme.sub, fontSize: 13, textAlign: 'right' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  linkUrl: { color: theme.text, fontSize: 14 },
  linkMeta: { color: theme.faint, fontSize: 12, marginTop: 1 },
  smallBtn: { height: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: theme.line, justifyContent: 'center' },
  smallBtnText: { color: theme.text, fontSize: 13, fontWeight: '600' },
});
