import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getInvite, getMe, joinByInvite, useQuery, useScenario } from '@/data/api';
import { Avatar, Btn, ErrorBox, Loading, notify, theme, Wordmark } from '@/ui/kit';
import { pushOnce } from '@/lib/nav';

const HAND = 'NanumPenScript';

/**
 * 초대 링크로 들어온 화면 (12/15): 폴라로이드 초대장 한 장
 * - 룸 사진은 들어오기 전엔 안 보여 준다 → 룸 색 + 첫 글자 폴라로이드, 아래 칸에 손글씨 룸 이름
 * - 위에 roovi, 아래에 "OO님이 초대했어요"·인원, 볼 수 있는 범위는 한 줄로
 * - 쓸 수 없는 링크도 같은 자리에 빈 폴라로이드 + 이유
 * - [들어가기]를 누르면 내 얼굴(루비 테두리)이 버튼 위에서 폴라로이드로 날아 들어가고 폴라로이드가 한 번 튄 뒤 룸으로 (Follow 모션)
 */
export default function InviteLanding() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const sc = useScenario();
  const q = useQuery(() => getInvite(token), [token]);
  const [fontsLoaded] = useFonts({ [HAND]: NanumPenScript_400Regular });
  const hand = fontsLoaded ? HAND : undefined;
  const v = q.data;
  const ok = v?.status === 'ok' ? v : undefined;
  const me = useQuery(getMe);
  // 들어가기 (Follow): 내 얼굴이 버튼 위에서 폴라로이드로 날아 들어가고, 폴라로이드가 한 번 튄 뒤 룸으로
  const [h, setH] = useState(0);
  const [fly] = useState(() => new Animated.Value(0));
  const [bump] = useState(() => new Animated.Value(0));
  const [flying, setFlying] = useState(false);
  const joinWithMotion = (go: () => void) => {
    setFlying(true);
    const nd = Platform.OS !== 'web';
    Animated.sequence([
      Animated.timing(fly, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.cubic), useNativeDriver: nd }),
      Animated.sequence([
        Animated.timing(bump, { toValue: 1, duration: 110, useNativeDriver: nd }),
        Animated.spring(bump, { toValue: 0, friction: 4, tension: 160, useNativeDriver: nd }),
      ]),
    ]).start(go);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      <View style={st.top}>
        <Wordmark size={26} />
      </View>
      <View style={st.body}>
        {q.loading && <Loading />}
        {q.error && <ErrorBox message={q.error} />}
        {v && (
          <>
            {ok && (
              <View style={st.from}>
                <Avatar user={ok.inviter} size={22} />
                <Text style={st.fromText}>{ok.inviter.name}님이 초대했어요</Text>
              </View>
            )}
            <Animated.View style={[st.polaroid, !ok && { opacity: theme.dark ? 0.45 : 1, transform: [{ rotate: '2deg' }] }, ok && { transform: [{ rotate: '-2deg' }, { scale: bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] }]}>
              <View style={[st.shot, { backgroundColor: ok ? ok.room.coverColor : theme.dark ? '#2A292E' : theme.line }]}>
                {ok ? <Text style={st.initial}>{ok.room.name.slice(0, 1)}</Text> : null}
              </View>
              <Text numberOfLines={1} style={[st.hand, { fontFamily: hand }]}>
                {ok ? ok.room.name : ' '}
              </Text>
            </Animated.View>
            {ok ? (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Text style={st.meta}>
                  멤버 {ok.memberCount}명 · 비공개 룸{sc.signedIn && ok.alreadyMember ? ' · 이미 참여 중' : ''}
                </Text>
              </View>
            ) : (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Text style={st.title}>
                  {v.status === 'expired' && '초대 링크가 만료됐어요'}
                  {v.status === 'used_up' && '이미 다 사용된 링크예요'}
                  {v.status === 'not_found' && '없거나 폐기된 링크예요'}
                  {v.status === 'room_full' && '룸이 가득 찼어요'}
                </Text>
                <Text style={st.sub}>{v.status === 'room_full' ? '한 룸은 10명까지예요.' : '초대한 사람에게 새 링크를 받아 주세요.'}</Text>
              </View>
            )}
          </>
        )}
      </View>
      <View style={{ padding: 20, gap: 4 }}>
        {ok && (
          <Btn
            label={!sc.signedIn ? '로그인하고 들어가기' : ok.alreadyMember ? '룸으로 가기' : '들어가기'}
            onPress={async () => {
              if (!sc.signedIn) {
                pushOnce({ pathname: '/login', params: { invite: token } });
                return;
              }
              try {
                const roomId = await joinByInvite(token);
                if (ok.alreadyMember || !me.data) router.replace(`/room/${roomId}`);
                else joinWithMotion(() => router.replace(`/room/${roomId}`));
              } catch (e) {
                notify(e instanceof Error ? e.message : '들어가지 못했어요');
              }
            }}
          />
        )}
        <Btn label="roovi 둘러보기" kind="text" onPress={() => router.replace('/')} />
      </View>
      {flying && me.data && h > 0 && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            alignSelf: 'center',
            top: h - 150,
            opacity: fly.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
            transform: [
              { translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, h / 2 - (h - 150) - 20] }) },
              { translateX: fly.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -36, 0] }) },
              { scale: fly.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1.15, 0.5] }) },
            ],
          }}>
          <View style={{ borderRadius: 30, borderWidth: 3, borderColor: theme.primaryText }}>
            <Avatar user={me.data} size={52} />
          </View>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  top: { height: 60, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22, paddingHorizontal: 28 },
  from: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fromText: { color: theme.text, fontSize: 15, fontWeight: '600' },
  polaroid: {
    width: 230,
    padding: 11,
    paddingBottom: 0,
    backgroundColor: '#FCFAF5',
    borderRadius: 3,
    transform: [{ rotate: '-2deg' }],
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  shot: { width: '100%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#3B2F27', fontSize: 68, fontWeight: '800' },
  hand: { color: '#3B2F27', fontSize: 28, height: 56, lineHeight: 56, textAlign: 'center' },
  meta: { color: theme.text, fontSize: 14 },
  sub: { color: theme.sub, fontSize: 13, textAlign: 'center' },
  title: { color: theme.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
});
