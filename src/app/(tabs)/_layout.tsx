import Ionicons from '@expo/vector-icons/Ionicons';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { type ComponentProps, useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { savePushSubscription, useUnreadCount, useUploadLock } from '@/data/api';
import { syncPush } from '@/lib/push';
import { theme, webSafeBottom } from '@/ui/kit';
import { openUploadSheet } from '@/lib/startUpload';
import { emitTabTop } from '@/ui/pull';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** 하단 탭 5칸: ROOMS / STORY / + / ALERTS / ME (12/14, 가운데 +가 정확히 가운데 오게 5칸) */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();
  const locked = !!useUploadLock();
  // 이 기기에서 폰 알림을 켜 둔 적이 있으면 로그인한 계정으로 다시 맞춘다(12/18 웹 푸시)
  useEffect(() => {
    void syncPush(savePushSubscription);
  }, []);
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      {/* 12/26 아이폰: 웹은 홈 바 높이를 브라우저가 직접(env) 계산해 띄운다. JS로 잰 값이 0이면 탭이 홈 바에 겹쳐 잘 안 눌렸다 */}
      <TabList style={[st.bar, { paddingBottom: Platform.OS === 'web' ? webSafeBottom(6) : Math.max(insets.bottom, 6) }]}>
        <TabTrigger name="rooms" href="/rooms" asChild>
          <TabButton tab="rooms" label="ROOMS" a11y="룸" icon="albums" />
        </TabTrigger>
        <TabTrigger name="stories" href="/stories" asChild>
          <TabButton tab="stories" label="STORY" a11y="STORY" icon="layers" />
        </TabTrigger>
        <Pressable style={st.item} onPress={() => openUploadSheet()} accessibilityLabel="사진 올리기">
          <View style={[st.plus, locked && { opacity: 0.4 }]}>
            <Ionicons name="add" size={26} color="#fff" />
          </View>
        </Pressable>
        <TabTrigger name="notifications" href="/notifications" asChild>
          <TabButton tab="notifications" label="ALERTS" a11y="알림" icon="notifications" badge={unread} />
        </TabTrigger>
        <TabTrigger name="me" href="/me" asChild>
          <TabButton tab="me" label="ME" a11y="나" icon="person-circle" />
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}

// 탭 글자는 영어 대문자로 통일(12/14 사용자 결정, STORY와 맞춤). 화면 낭독용 이름은 한국어 그대로
type Props = TabTriggerSlotProps & { tab: string; label: string; a11y: string; icon: IconName; badge?: number };

/** 선택된 탭은 채운 아이콘 + 흰 글자, 나머지는 테두리 아이콘 + 흐린 글자 */
function TabButton({ tab, label, a11y, icon, badge, isFocused, ...rest }: Props) {
  const color = isFocused ? theme.text : theme.faint;
  const p = rest as PressableProps;
  return (
    // 이미 보고 있는 탭을 다시 누르면 맨 위로
    <Pressable {...p} onPress={(e) => (isFocused ? emitTabTop(tab) : p.onPress?.(e))} style={st.item} accessibilityLabel={a11y}>
      <View>
        <Ionicons name={(isFocused ? icon : `${icon}-outline`) as IconName} size={24} color={color} />
        {!!badge && (
          <View style={st.badge}>
            <Text style={st.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={[st.label, { color }, isFocused && st.labelOn]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line, backgroundColor: theme.bg, paddingTop: 6 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 48, gap: 2 },
  label: { fontSize: 9.5, fontWeight: '600', letterSpacing: 0.6 },
  labelOn: { fontWeight: '700' },
  plus: { width: 46, height: 34, borderRadius: 12, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, right: -11, backgroundColor: theme.primary, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: theme.bg },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
