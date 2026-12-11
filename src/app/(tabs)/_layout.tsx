import { router } from 'expo-router';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useUnreadCount } from '@/data/api';
import { theme } from '@/ui/kit';

/** 하단 탭: 룸 / + / 알림 / 나 */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList style={[st.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <TabTrigger name="rooms" href="/rooms" asChild>
          <TabButton label="룸" />
        </TabTrigger>
        <Pressable style={st.item} onPress={() => router.push('/upload')} accessibilityLabel="사진 올리기">
          <View style={st.plus}>
            <Text style={st.plusText}>＋</Text>
          </View>
        </Pressable>
        <TabTrigger name="notifications" href="/notifications" asChild>
          <TabButton label="알림" badge={unread} />
        </TabTrigger>
        <TabTrigger name="me" href="/me" asChild>
          <TabButton label="나" />
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}

type Props = TabTriggerSlotProps & { label: string; badge?: number };

function TabButton({ label, badge, isFocused, ...rest }: Props) {
  return (
    <Pressable {...(rest as PressableProps)} style={st.item}>
      <View>
        <Text style={[st.label, isFocused && st.labelOn]}>{label}</Text>
        {!!badge && (
          <View style={st.badge}>
            <Text style={st.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line, backgroundColor: theme.bg, paddingTop: 8 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 44 },
  label: { fontSize: 14, color: theme.faint, fontWeight: '500' },
  labelOn: { color: theme.text, fontWeight: '700' },
  plus: { width: 44, height: 36, borderRadius: 12, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' },
  plusText: { color: '#fff', fontSize: 20, fontWeight: '600', marginTop: -2 },
  badge: { position: 'absolute', top: -9, right: -22, backgroundColor: theme.primary, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
