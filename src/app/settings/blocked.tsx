import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getBlocked, unblockUser, useQuery } from '@/data/api';
import { Avatar, Empty, ErrorBox, Screen, theme } from '@/ui/kit';

/** 차단한 사람 (12/15): 얼굴·이름 + 오른쪽 작은 [차단 해제] 알약 */
export default function Blocked() {
  const q = useQuery(getBlocked);
  return (
    <Screen title="차단한 사람">
      {q.error && <ErrorBox message={q.error} />}
      {q.data?.length === 0 && <Empty title="차단한 사람이 없어요" />}
      {q.data?.map((u) => (
        <View key={u.id} style={st.row}>
          <Avatar user={u} size={36} />
          <Text style={st.name}>{u.name}</Text>
          <Pressable onPress={() => unblockUser(u.id)} accessibilityRole="button" style={st.pill}>
            <Text style={st.pillText}>차단 해제</Text>
          </Pressable>
        </View>
      ))}
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, color: theme.text, fontSize: 15 },
  pill: { height: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.line, justifyContent: 'center' },
  pillText: { color: theme.text, fontSize: 13, fontWeight: '600' },
});
