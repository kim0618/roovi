import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { getMe, getMyWeek, signOut, useQuery } from '@/data/api';
import { Avatar, confirmAsk, Loading, notify, Screen, TextShot, theme } from '@/ui/kit';
import { siteUrl } from '@/lib/site';
import { pushOnce } from '@/lib/nav';
import { openUploadSheet } from '@/lib/startUpload';
import { useInstallWay } from '@/lib/install';
import { openInstallGuide } from '@/ui/InstallGuide';

type Icon = ComponentProps<typeof Ionicons>['name'];

/**
 * 나 (12/15)
 * - 위: 얼굴·이름, 그 아래 "나의 일주일" 7칸(오래된 날 → 오늘). 그날 올린 사진이 있으면 그 사진, 없으면 빈 칸. 누르면 그 사진
 * - 설정은 둥근 묶음 두 개(계정 / 안내), 줄마다 선 아이콘. 로그아웃·계정 삭제는 맨 아래 글자 줄
 */
/**
 * roovi 알려주기 (12/21): 룸이 아니라 roovi 주소만 보낸다. 받은 사람은 자기 모임 룸을 새로 만든다(다른 모임으로 퍼지는 길)
 * 휴대폰은 공유 창(카톡 등), 공유 창이 없는 PC 웹은 주소 복사
 */
async function shareRoovi() {
  const url = siteUrl();
  const text = '우리끼리 일주일만 남는 사진방, roovi';
  if (Platform.OS !== 'web') {
    await Share.share({ message: `${text}\n${url}` }).catch(() => {});
    return;
  }
  if (navigator.share) {
    await navigator.share({ text, url }).catch(() => {});
    return;
  }
  const copied = await navigator.clipboard?.writeText(url).then(
    () => true,
    () => false,
  );
  notify(copied ? '주소를 복사했어요' : '복사하지 못했어요. 다시 눌러 주세요');
}

/** 나의 일주일 칸 순서: 오늘(올렸든 안 올렸든) + 지난 6일 중 올린 날만, 최신이 왼쪽 */
function packWeek<T extends { post?: unknown }>(days?: T[]): T[] {
  if (!days?.length) return [];
  const today = days[days.length - 1];
  return [today, ...days.slice(0, -1).filter((d) => d.post).reverse()];
}

export default function Me() {
  const q = useQuery(getMe);
  const week = useQuery(getMyWeek);
  // 웹에서 아직 홈 화면에 추가하지 않았으면(휴대폰) "홈 화면에 추가" 줄
  const way = useInstallWay();
  if (!q.data) return <Screen back={false} title="나">{<Loading />}</Screen>;
  const me = q.data;
  return (
    <Screen tab="me" back={false} title="나">
      <Pressable onPress={() => pushOnce('/settings/profile')} accessibilityRole="button" accessibilityLabel="프로필 수정" style={st.profile}>
        <Avatar user={me} size={48} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={st.name}>{me.name}</Text>
        </View>
        <Ionicons name="chevron-forward" size={14} color={theme.faint} />
      </Pressable>

      {/* 나의 일주일 */}
      <View style={{ gap: 10 }}>
        <Text style={st.section}>나의 일주일</Text>
        <View style={st.week}>
          {/* 12/26 이용자 의견 "비워 놓지 말고 하나면 왼쪽, 하루 지나면 밀면서": 올린 날만 최신부터 왼쪽으로 붙인다.
              오늘 칸(사진 또는 +)은 늘 맨 왼쪽, 남는 자리는 보이지 않는 칸으로 채워 칸 크기는 7칸 그대로 */}
          {packWeek(week.data).map((d) => {
            const today = d.date === week.data![week.data!.length - 1].date;
            const day = Number(d.date.slice(8));
            // 오늘 칸이 비어 있으면 작은 + : 누르면 사진 올리기(12/21)
            const addToday = today && !d.post;
            return (
              <Pressable
                key={d.date}
                disabled={!d.post && !addToday}
                onPress={() => (d.post ? pushOnce(`/post/${d.post.id}`) : openUploadSheet())}
                accessibilityLabel={addToday ? '오늘 사진 올리기' : `${day}일 ${d.count ? `${d.count}장` : '사진 없음'}`}
                style={{ flex: 1, gap: 5, alignItems: 'center' }}>
                <View style={[st.cell, today && { borderColor: theme.primaryText, borderWidth: 1.5 }, addToday && { alignItems: 'center', justifyContent: 'center' }]}>
                  {d.post && (d.post.text !== undefined ? <TextShot text={d.post.text} paper={d.post.paper} align={d.post.align} scale={0.22} lines={3} style={{ padding: 3 }} /> : <Image source={{ uri: d.post.photo }} style={StyleSheet.absoluteFill} contentFit="cover" />)}
                  {addToday && <Ionicons name="add" size={16} color={theme.primaryText} />}
                  {d.count > 1 && (
                    <View style={st.more}>
                      <Text style={st.moreText}>{d.count}</Text>
                    </View>
                  )}
                </View>
                <Text style={[st.day, today && { color: theme.primaryText, fontWeight: '700' }]}>{day}</Text>
              </Pressable>
            );
          })}
          {week.data && Array.from({ length: 7 - packWeek(week.data).length }, (_, k) => <View key={`gap${k}`} style={{ flex: 1 }} />)}
        </View>
      </View>

      <Group
        items={[
          { icon: 'person-outline', label: '프로필 수정', to: '/settings/profile' },
          { icon: 'notifications-outline', label: '알림 설정', to: '/settings/notifications' },
          { icon: 'remove-circle-outline', label: '차단한 사람', to: '/settings/blocked' },
          ...(way !== 'installed' && way !== 'none' ? [{ icon: 'add-circle-outline' as Icon, label: '홈 화면에 추가', onPress: () => openInstallGuide(way) }] : []),
          { icon: 'share-social-outline', label: 'roovi 알려주기', onPress: shareRoovi },
        ]}
      />
      <Group
        items={[
          { icon: 'hourglass-outline', label: '사진은 언제 사라지나요?', to: '/settings/about-7days' },
          { icon: 'chatbubble-ellipses-outline', label: '의견 보내기', to: '/settings/feedback' },
          { icon: 'document-text-outline', label: '이용약관·개인정보처리방침', to: '/settings/legal' },
        ]}
      />

      <View style={{ gap: 2, marginTop: 4 }}>
        <Pressable
          onPress={() =>
            confirmAsk(
              '로그아웃할까요?',
              undefined,
              () => {
                signOut();
                router.replace('/');
              },
              '로그아웃',
            )
          }
          accessibilityRole="button"
          style={st.plain}>
          <Text style={st.plainText}>로그아웃</Text>
        </Pressable>
        <Pressable onPress={() => pushOnce('/settings/delete-account')} accessibilityRole="button" style={st.plain}>
          <Text style={[st.plainText, { color: theme.danger }]}>계정 삭제</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

function Group({ items }: { items: { icon: Icon; label: string; to?: string; onPress?: () => void }[] }) {
  return (
    <View style={st.group}>
      {items.map((it, i) => (
        <Pressable key={it.label} onPress={() => (it.onPress ? it.onPress() : pushOnce(it.to as never))} accessibilityRole="button" style={({ pressed }) => [st.item, i > 0 && st.itemLine, pressed && { opacity: 0.6 }]}>
          <Ionicons name={it.icon} size={17} color={theme.text} />
          <Text style={st.itemText}>{it.label}</Text>
          <Ionicons name="chevron-forward" size={16} color={theme.faint} />
        </Pressable>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { color: theme.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  meta: { color: theme.sub, fontSize: 12 },
  section: { color: theme.sub, fontSize: 12, fontWeight: '700' },
  week: { flexDirection: 'row', gap: 5 },
  cell: { width: '100%', aspectRatio: 0.8, borderRadius: 7, backgroundColor: theme.fill, overflow: 'hidden' },
  more: { position: 'absolute', right: 3, bottom: 3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  moreText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  day: { color: theme.faint, fontSize: 10 },
  group: { borderRadius: 12, backgroundColor: theme.fill, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 13 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line },
  itemText: { flex: 1, color: theme.text, fontSize: 14 },
  plain: { height: 38, justifyContent: 'center', paddingHorizontal: 4 },
  plainText: { color: theme.text, fontSize: 14 },
});
