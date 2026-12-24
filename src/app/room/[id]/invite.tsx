import Ionicons from '@expo/vector-icons/Ionicons';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import * as Clipboard from 'expo-clipboard';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { createInvite, getInvites, getRoom, meId, now, revokeInvite, setRoomCover, useQuery } from '@/data/api';
import { openAvatarSheet } from '@/lib/startUpload';
import type { Invite } from '@/data/types';
import { canKakaoShare, preloadKakao, shareToKakao } from '@/lib/kakaoShare';
import { siteUrl } from '@/lib/site';
import { Avatar, Btn, Choice, confirmAsk, ErrorBox, notify, Notice, Screen, theme, ToggleRow } from '@/ui/kit';
import { KakaoMark } from '@/ui/SignIn';

const HOUR = 60 * 60 * 1000;
const HAND = 'NanumPenScript';

// 12/21: 예전엔 roovi.pages.dev(다른 서비스 주소)로 만들고 있었다
function linkOf(inv: Invite) {
  return `${siteUrl()}/invite/${inv.token}`;
}

/** 카카오톡 공유 카드: 보낸 사람·룸 이름이 제목, 아래 버튼 "들어가기" */
async function sendKakao(inv: Invite, roomName: string, myName: string) {
  await shareToKakao({
    title: myName ? `${myName}님이 '${roomName}' 룸에 초대했어요` : `'${roomName}' 룸에 초대받았어요`,
    description: 'roovi · 우리들의 일주일',
    url: linkOf(inv),
    // 12/23 카톡이 2:1 그림을 가운데만 정사각형 가깝게 잘라 roovi 글씨가 "ovi"로 잘림 → 정사각형 그림 + 크기 알림(옛 kakao-invite.png는 이미 보낸 카드용으로 남김)
    imageUrl: `${siteUrl()}/kakao-invite-sq.png`,
    imageWidth: 800,
    imageHeight: 800,
    button: '들어가기',
  });
}

async function share(inv: Invite, roomName: string) {
  const url = linkOf(inv);
  const message = `roovi ${roomName} 룸에 초대할게요\n${url}`;
  if (Platform.OS === 'web') {
    if (navigator.share) await navigator.share({ text: message }).catch(() => {});
    else notify((await copyWeb(url)) ? '링크를 복사했어요' : '복사하지 못했어요. 다시 눌러 주세요');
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
  const coverRef = useRef<ComponentRef<typeof View>>(null);
  const [made, setMade] = useState<Invite>();
  const members = room.data?.members ?? [];
  const full = members.length >= 10;
  const name = room.data?.room.name ?? '';
  const recent = [...new Set(room.data?.days.flatMap((d) => d.posts).sort((a, b) => b.createdAt - a.createdAt).map((p) => p.photo) ?? [])];
  // 12/22 대표 사진이 있으면 앞 카드는 대표 사진, 뒤 부채는 최근 사진. 없으면 지금처럼 최근 사진 → 색 + 글자
  const cover = room.data?.room.cover;
  const front = cover ?? recent[0];
  const fan = cover ? recent.slice(0, 2) : recent.slice(1, 3);
  const isOwner = room.data?.room.ownerId === meId();
  const [coverBusy, setCoverBusy] = useState(false);
  const changeCover = async (uri: string | null) => {
    setCoverBusy(true);
    try {
      await setRoomCover(id, uri);
    } catch (e) {
      notify(e instanceof Error ? e.message : '바꾸지 못했어요');
    } finally {
      setCoverBusy(false);
    }
  };
  const summary = `${hours === 168 ? '7일' : `${hours}시간`} · ${uses}명 · ${includeToday ? '오늘 사진부터 보여 줌' : '들어온 뒤 사진부터'}`;
  const canRevoke = (inv: Invite) => inv.createdBy === meId() || room.data?.room.ownerId === meId();
  // 12/22 목록에는 내가 만든 링크만(방장은 전부: 폐기용). 남의 링크는 주소도 못 보고 할 수 있는 게 없어 헷갈리기만 했다
  const live = invites.data?.filter((i) => i.expiresAt > now() && canRevoke(i)) ?? [];
  // 만든 링크가 폐기·만료·다 쓰여 목록에서 빠지면 새 링크를 만든다
  const current = made && live.some((i) => i.token === made.token) ? made : undefined;
  // 12/22 다시 들어와 보내도 새 링크가 쌓이지 않게: 이 기기에서 만든 같은 조건의 살아 있는 링크(남은 시간이 절반 이상)를 다시 쓴다
  const reusable = live
    .filter((i) => i.createdBy === meId() && !i.token.startsWith('id:') && i.maxUses === uses && i.includeToday === includeToday && i.expiresAt - now() >= (hours * HOUR) / 2)
    .sort((a, b) => b.expiresAt - a.expiresAt)[0];
  const myName = members.find((m) => m.user.id === meId())?.user.name ?? '';
  const kakao = canKakaoShare();
  useEffect(() => preloadKakao(), []);
  // 링크가 없으면 지금 조건으로 하나 만들고, 있으면 그 링크를 쓴다
  const linkNow = async () => {
    const inv = current ?? reusable ?? (await createInvite(id, { hours, maxUses: uses, includeToday }));
    setMade(inv);
    return inv;
  };

  // 읽기 실패면 "0/10명" 같은 틀린 숫자 대신 실패 화면
  const failed = room.error ?? invites.error;
  if (failed) return <Screen title="초대하기">{<ErrorBox message={failed} />}</Screen>;
  return (
    <Screen
      title="초대하기"
      right={fresh ? <Btn label="건너뛰기" kind="text" onPress={() => router.replace(`/room/${id}`)} /> : undefined}
      footer={
        kakao ? (
          // 웹: 카카오톡 공유가 기본, 카톡이 없는 사람에게는 링크 복사
          <View style={{ gap: 4 }}>
            <Pressable
              disabled={full || !room.data}
              accessibilityRole="button"
              onPress={() => void linkNow().then((inv) => sendKakao(inv, name, myName)).catch((e: unknown) => notify(e instanceof Error && e.message !== 'kakao sdk' ? e.message : '카카오톡을 열지 못했어요. 링크 복사로 보내 주세요.'))}
              style={({ pressed }) => [st.kakaoBtn, (full || !room.data) && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}>
              <KakaoMark />
              <Text style={st.kakaoText}>카카오톡으로 보내기</Text>
            </Pressable>
            <Btn label="링크 복사" kind="text" disabled={full || !room.data} onPress={() => void linkNow().then(copy).catch((e: unknown) => notify(e instanceof Error ? e.message : '링크를 만들지 못했어요'))} />
          </View>
        ) : (
          <Btn
            label={current ? '링크 다시 보내기' : '초대 링크 보내기'}
            disabled={full || !room.data}
            onPress={async () => {
              const inv = await linkNow();
              await share(inv, name);
            }}
          />
        )
      }>
      {full && <Notice tone="warn">룸이 가득 찼어요 (10명).</Notice>}

      {/* 룸 폴라로이드: 뒤에 최근 사진 두 장이 부채처럼 펼쳐짐 (Fan cards) */}
      <View style={st.fanBox}>
        {fan.map((uri, i) => (
          <FanCard key={uri} uri={uri} side={i === 0 ? -1 : 1} />
        ))}
      <View ref={coverRef} style={st.polaroid}>
        <Pressable
          disabled={!isOwner || coverBusy}
          onPress={() => openAvatarSheet((uri) => changeCover(uri), cover ? () => changeCover(null) : undefined, '대표 사진', coverRef.current)}
          accessibilityRole={isOwner ? 'button' : 'image'}
          accessibilityLabel={isOwner ? '대표 사진 바꾸기' : '대표 사진'}
          style={[st.shot, { backgroundColor: front ? theme.fill : room.data?.room.coverColor ?? theme.fill }]}>
          {front ? <Image source={{ uri: front }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <Text style={st.initial}>{name.slice(0, 1)}</Text>}
          {coverBusy && (
            <View style={[StyleSheet.absoluteFill, st.coverBusy]}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
          {isOwner && !coverBusy && (
            <View style={st.coverBadge}>
              <Ionicons name="camera" size={14} color="#fff" />
            </View>
          )}
        </Pressable>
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
                  {inv.token.startsWith('id:') ? `${siteUrl().replace(/^https?:\/\//, '')}/invite/…` : linkOf(inv).replace(/^https?:\/\//, '')}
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
                <Pressable onPress={() => confirmAsk('이 링크를 폐기할까요?', '이 링크로는 더 이상 들어올 수 없어요.', () => revokeInvite(inv.token), '폐기')} hitSlop={6} accessibilityRole="button" accessibilityLabel="링크 폐기">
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

/** 웹 복사: 실패하면 false (브라우저가 막으면 "복사했어요"를 띄우지 않는다) */
async function copyWeb(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function copy(inv: Invite) {
  if (Platform.OS === 'web') {
    if (!(await copyWeb(linkOf(inv)))) return notify('복사하지 못했어요. 다시 눌러 주세요');
  } else await Clipboard.setStringAsync(linkOf(inv));
  // 안드로이드 13 이상은 시스템이 복사 미리보기를 직접 띄우므로 겹치지 않게 뺀다
  if (!(Platform.OS === 'android' && Number(Platform.Version) >= 33)) notify('링크를 복사했어요');
}

const st = StyleSheet.create({
  kakaoBtn: { height: 52, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#FEE500' },
  kakaoText: { fontSize: 16, fontWeight: '600', color: 'rgba(0,0,0,0.85)' },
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
  coverBusy: { backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  coverBadge: { position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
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
