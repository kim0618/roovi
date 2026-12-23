import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { savePushSubscription } from '@/data/api';
import { installWay } from '@/lib/install';
import { enablePush, neverAsked, pushState, type PushState } from '@/lib/push';
import { blockedHow } from '@/lib/pushHelp';
import { openInstallGuide } from '@/ui/InstallGuide';
import { notify, theme } from '@/ui/kit';

/**
 * 룸 목록 맨 위 "새 사진이 올라오면 알려 드릴까요?" 한 줄 (12/23, 웹)
 * 전엔 ME → 알림 설정에 들어가야만 물어서 새로 온 사람은 대부분 알림 없이 썼다.
 * - 브라우저는 누른 순간에만 허용 창을 띄워 준다 → 우리 카드의 [켜기]가 그 누름
 * - 아직 한 번도 안 물은 사람만(허용해 놓고 설정에서 끈 사람은 조르지 않음)
 * - 막혀 있으면 푸는 방법 한 줄, 아이폰 사파리는 홈 화면 추가 안내로
 * - [나중에]·닫기는 며칠 동안 안 보임. 처음 온 날은 홈 화면 추가 창이 먼저라 다음 방문부터
 */
type Kind = 'ask' | 'blocked' | 'install';
const KEY = 'roovi-push-ask';
const DAY = 24 * 3600 * 1000;

function hiddenUntil(): number {
  try {
    return Number(localStorage.getItem(KEY) ?? 0);
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}
function hideFor(days: number) {
  try {
    localStorage.setItem(KEY, String(Date.now() + days * DAY));
  } catch {
    /* 저장소를 못 쓰면 다음에 또 보인다 */
  }
}

function kindOf(s: PushState): Kind | undefined {
  if (s === 'off') return neverAsked() ? 'ask' : undefined;
  if (s === 'blocked') return 'blocked';
  if (s === 'install' && installWay() === 'ios') return 'install';
  return undefined;
}

export function PushAsk({ ready }: { ready: boolean }) {
  const [kind, setKind] = useState<Kind>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !ready || Date.now() < hiddenUntil()) return;
    let alive = true;
    void pushState().then((s) => alive && setKind(kindOf(s)));
    return () => {
      alive = false;
    };
  }, [ready]);

  if (!kind) return null;

  const later = (days: number) => {
    hideFor(days);
    setKind(undefined);
  };
  const turnOn = async () => {
    setBusy(true);
    try {
      const s = await enablePush(savePushSubscription);
      if (s === 'on') {
        notify('알림을 켰어요');
        setKind(undefined);
      } else if (s === 'blocked') setKind('blocked');
      else later(3); // 창을 그냥 닫은 경우: 사흘 뒤 다시
    } catch {
      notify('알림을 켜지 못했어요. 잠시 뒤 다시 해 주세요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={st.card}>
      <Ionicons name={kind === 'blocked' ? 'notifications-off-outline' : 'notifications-outline'} size={20} color={theme.text} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={st.title}>{kind === 'blocked' ? '알림이 꺼져 있어요' : '새 사진이 올라오면 알려 드릴까요?'}</Text>
        {kind === 'blocked' && <Text style={st.desc}>{blockedHow()}</Text>}
        {kind === 'install' && <Text style={st.desc}>아이폰은 홈 화면에 추가한 roovi에서 알림을 받을 수 있어요.</Text>}
        {kind !== 'blocked' && (
          <View style={st.actions}>
            <Pressable
              onPress={kind === 'ask' ? turnOn : () => openInstallGuide('ios')}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [st.on, (pressed || busy) && { opacity: 0.6 }]}>
              <Text style={st.onText}>{kind === 'ask' ? '켜기' : '방법 보기'}</Text>
            </Pressable>
            <Pressable onPress={() => later(7)} hitSlop={8} accessibilityRole="button" style={({ pressed }) => [st.later, pressed && { opacity: 0.6 }]}>
              <Text style={st.laterText}>나중에</Text>
            </Pressable>
          </View>
        )}
      </View>
      {kind === 'blocked' && (
        <Pressable onPress={() => later(30)} hitSlop={10} accessibilityRole="button" accessibilityLabel="닫기" style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <Ionicons name="close" size={20} color={theme.sub} />
        </Pressable>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 14, backgroundColor: theme.fill },
  title: { color: theme.text, fontSize: 15, fontWeight: '600' },
  desc: { color: theme.sub, fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 7 },
  on: { backgroundColor: theme.primary, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 7 },
  onText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  later: { paddingVertical: 7 },
  laterText: { color: theme.sub, fontSize: 14 },
});
