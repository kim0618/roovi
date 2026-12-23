import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { now } from '@/data/api';
import { addDays, dayNumber, shortLabel, visibleDates } from '@/lib/day';
import { Screen, theme } from '@/ui/kit';

type Icon = ComponentProps<typeof Ionicons>['name'];

const POINTS: { icon: Icon; text: string }[] = [
  { icon: 'moon-outline', text: '하루는 새벽 4시에 시작해요. 새벽 3시 59분에 올린 사진은 전날 기록이에요.' },
  { icon: 'trash-outline', text: '사라진 기록은 서버에서 지워지고 다시 볼 수 없어요.' },
  { icon: 'download-outline', text: '남기고 싶은 사진, STORY, 하루치 전체는 기간 안에 저장해 두세요.' },
  { icon: 'people-outline', text: '다른 멤버가 이미 저장한 사진은 그 사람의 기기에 남을 수 있어요.' },
];

/**
 * 7일 안내 (12/15): 말로 늘어놓지 않고 7칸 띠 하나로 먼저 보여 준다
 * - 오늘까지 일곱 칸(12/22 고정 예시 10~16일 → 실제 오늘 기준), 맨 왼쪽(가장 오래된 날)은 루비 "M/D 새벽 4시에 사라져요", 맨 오른쪽은 오늘
 * - 그 아래 선 아이콘 + 한 줄씩 4개
 */
export default function About7Days() {
  const days = [...visibleDates(now())].reverse();
  const oldest = days[0];
  return (
    <Screen title="사진은 언제 사라지나요?">
      <Text style={st.lead}>오늘을 포함한 최근 7일만 보여요</Text>
      <View style={{ gap: 8 }}>
        <View style={st.strip}>
          {days.map((d, i) => (
            <View key={d} style={[st.cell, i === 0 && st.cellOld, i === days.length - 1 && st.cellToday]}>
              <Text style={[st.cellText, i === 0 && { color: theme.primaryText }, i === days.length - 1 && { color: theme.text, fontWeight: '800' }]}>{dayNumber(d)}</Text>
            </View>
          ))}
        </View>
        <View style={st.legend}>
          <Text style={[st.legendText, { color: theme.primaryText }]}>{`${shortLabel(oldest)} 기록은 ${shortLabel(addDays(oldest, 7))} 새벽 4시에 사라져요`}</Text>
          <Text style={st.legendText}>오늘</Text>
        </View>
      </View>
      <View style={{ gap: 16, marginTop: 8 }}>
        {POINTS.map((p) => (
          <View key={p.icon} style={st.point}>
            <Ionicons name={p.icon} size={20} color={theme.sub} />
            <Text style={st.pointText}>{p.text}</Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  lead: { color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 8 },
  strip: { flexDirection: 'row', gap: 5 },
  cell: { flex: 1, aspectRatio: 0.8, borderRadius: 7, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
  cellOld: { backgroundColor: theme.primarySoft, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.primaryText },
  cellToday: { borderWidth: 1.5, borderColor: theme.text },
  cellText: { color: theme.sub, fontSize: 14, fontWeight: '600' },
  legend: { flexDirection: 'row', justifyContent: 'space-between' },
  legendText: { color: theme.sub, fontSize: 12 },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  pointText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 21 },
});
