import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ComponentProps } from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { getNotifyPrefs, removePushSubscription, savePushSubscription, setNotifyPrefs, type NotifyPrefs } from '@/data/api';
import { disablePush, enablePush, pushState, syncPush, type PushState } from '@/lib/push';
import { notify, Screen, theme } from '@/ui/kit';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** 켤 수 없을 때만 이유 한 줄 */
const WHY: Partial<Record<PushState, string>> = {
  install: '아이폰은 사파리 공유 버튼에서 "홈 화면에 추가"를 하고, 홈 화면의 roovi로 열면 켤 수 있어요. (iOS 16.4 이상)',
  inapp: '카카오톡 안에서는 알림을 켤 수 없어요. 크롬(아이폰은 사파리)으로 열어 주세요.',
  blocked: '이 브라우저에서 roovi 알림이 차단돼 있어요. 주소창 왼쪽 사이트 설정에서 알림을 허용해 주세요.',
  unsupported: '이 브라우저는 알림을 받을 수 없어요.',
};

/**
 * 알림 설정 (12/15 모양, 12/18 웹 푸시): 맨 위 "폰 알림"(이 기기로 받기), 아래 종류별 스위치 세 줄(서버에 저장)
 */
export default function NotificationSettings() {
  const [push, setPush] = useState<PushState>();
  // 구독은 몇 초 걸린다: 그동안 누른 쪽으로 먼저 움직여 두고, 실패하면 실제 상태로 돌아간다
  const [busy, setBusy] = useState<boolean>();
  const [prefs, setPrefs] = useState<NotifyPrefs>();
  const web = Platform.OS === 'web';

  useEffect(() => {
    void pushState().then((s) => {
      setPush(s);
      if (s === 'on') void syncPush(savePushSubscription);
    });
    void getNotifyPrefs().then(setPrefs).catch(() => setPrefs({ new_post: true, reaction: true, expiring: true }));
  }, []);

  const togglePush = async (v: boolean) => {
    setBusy(v);
    try {
      setPush(v ? await enablePush(savePushSubscription) : await disablePush(removePushSubscription));
    } catch {
      setPush(await pushState());
    } finally {
      setBusy(undefined);
    }
  };
  const setPref = (k: keyof NotifyPrefs) => (v: boolean) => {
    if (!prefs) return;
    const next = { ...prefs, [k]: v };
    setPrefs(next);
    setNotifyPrefs(next).catch((e: unknown) => {
      setPrefs(prefs);
      notify(e instanceof Error ? e.message : '저장하지 못했어요');
    });
  };

  const rows: { icon: Icon; label: string; desc: string; k: keyof NotifyPrefs }[] = [
    { icon: 'images-outline', label: '새 사진', desc: '룸에 새 사진이 올라오면', k: 'new_post' },
    { icon: 'heart-outline', label: '반응·댓글', desc: '내 사진에 반응이나 댓글이 달리면', k: 'reaction' },
    { icon: 'hourglass-outline', label: '사라지기 하루 전', desc: '기록이 사라지기 전에 저장할 수 있게', k: 'expiring' },
  ];
  const canPush = push === 'on' || push === 'off';
  return (
    <Screen title="알림 설정">
      {web && (
        <View style={{ gap: 8 }}>
          <View style={st.group}>
            <View style={st.row}>
              <Ionicons name="phone-portrait-outline" size={20} color={theme.text} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>폰 알림</Text>
                <Text style={st.desc}>이 기기로 알림 받기</Text>
              </View>
              <Switch
                value={busy ?? push === 'on'}
                disabled={!canPush || busy !== undefined}
                onValueChange={togglePush}
                trackColor={{ true: theme.primary, false: theme.line }}
                thumbColor="#fff"
                {...({ activeThumbColor: '#fff' } as object)}
                accessibilityLabel="폰 알림"
              />
            </View>
          </View>
          {push && WHY[push] && <Text style={st.note}>{WHY[push]}</Text>}
        </View>
      )}
      <View style={st.group}>
        {rows.map((r, i) => (
          <View key={r.k} style={[st.row, i > 0 && st.line]}>
            <Ionicons name={r.icon} size={20} color={theme.text} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={st.label}>{r.label}</Text>
              <Text style={st.desc}>{r.desc}</Text>
            </View>
            <Switch
              value={prefs?.[r.k] ?? true}
              disabled={!prefs}
              onValueChange={setPref(r.k)}
              trackColor={{ true: theme.primary, false: theme.line }}
              thumbColor="#fff"
              {...({ activeThumbColor: '#fff' } as object)}
              accessibilityLabel={r.label}
            />
          </View>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  group: { borderRadius: 14, backgroundColor: theme.fill, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line },
  label: { color: theme.text, fontSize: 15 },
  desc: { color: theme.sub, fontSize: 12 },
  note: { color: theme.faint, fontSize: 12, lineHeight: 18, paddingHorizontal: 4 },
});
