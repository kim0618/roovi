import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ComponentProps } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { Screen, theme } from '@/ui/kit';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** 알림 설정 (12/15): 둥근 묶음 하나에 선 아이콘 + 스위치 세 줄, 웹 안내는 묶음 아래 작은 글자 */
export default function NotificationSettings() {
  const [post, setPost] = useState(true);
  const [react, setReact] = useState(true);
  const [expiring, setExpiring] = useState(true);
  const rows: { icon: Icon; label: string; desc: string; value: boolean; set: (v: boolean) => void }[] = [
    { icon: 'images-outline', label: '새 사진', desc: '룸에 새 사진이 올라오면', value: post, set: setPost },
    { icon: 'heart-outline', label: '반응·댓글', desc: '내 사진에 반응이나 댓글이 달리면', value: react, set: setReact },
    { icon: 'hourglass-outline', label: '사라지기 하루 전', desc: '기록이 사라지기 전에 저장할 수 있게', value: expiring, set: setExpiring },
  ];
  return (
    <Screen title="알림 설정">
      <View style={st.group}>
        {rows.map((r, i) => (
          <View key={r.label} style={[st.row, i > 0 && st.line]}>
            <Ionicons name={r.icon} size={20} color={theme.text} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={st.label}>{r.label}</Text>
              <Text style={st.desc}>{r.desc}</Text>
            </View>
            <Switch value={r.value} onValueChange={r.set} trackColor={{ true: theme.primary, false: theme.line }} thumbColor="#fff" {...({ activeThumbColor: '#fff' } as object)} accessibilityLabel={r.label} />
          </View>
        ))}
      </View>
      <Text style={st.note}>웹에서는 홈 화면에 추가한 경우에만 알림을 받을 수 있어요. (아이폰은 iOS 16.4 이상)</Text>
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
