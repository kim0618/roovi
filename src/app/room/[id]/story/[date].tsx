import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { getStory, meId, setStoryPick, useQuery, type StoryEntry } from '@/data/api';
import { formatExpiry, shortLabel, weekdayOf } from '@/lib/day';
import { Btn, Choice, ErrorBox, Loading, Notice, notify, Photo, Screen, T, theme } from '@/ui/kit';

/** STORY: 참여한 멤버마다 대표 사진 1장(최대 10장)을 모은 하루 공동 기록 */
export default function Story() {
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  const q = useQuery(() => getStory(id, date), [id, date]);
  const [ratio, setRatio] = useState<'1:1' | '4:5'>('4:5');
  const [editing, setEditing] = useState<string>();

  if (q.loading) return <Screen title="STORY">{<Loading />}</Screen>;
  if (q.error || !q.data) return <Screen title="STORY">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  const s = q.data;
  const editingEntry = s.entries.find((e) => e.user.id === editing);

  return (
    <Screen
      title={`STORY · ${shortLabel(date)}`}
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="하루치 전체 저장" kind="secondary" style={{ flex: 1 }} onPress={() => notify('이날 사진 전체를 ZIP으로 저장해요. (기능 구현 단계에서 연결)')} />
          <Btn label="STORY 저장" style={{ flex: 1 }} onPress={() => notify('STORY 한 장을 기기에 저장해요. (기능 구현 단계에서 연결)')} />
        </View>
      }>
      {s.joinedMidway && <Notice>들어온 뒤의 사진으로 만들었어요.</Notice>}

      <StoryCanvas entries={s.entries} roomName={s.room.name} date={date} ratio={ratio === '1:1' ? 1 : 4 / 5} />

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T small faint>
          {formatExpiry(s.expiresAt)}까지 저장할 수 있어요
        </T>
        <Choice
          options={[
            { label: '4:5', value: '4:5' },
            { label: '1:1', value: '1:1' },
          ]}
          value={ratio}
          onChange={setRatio}
        />
      </View>

      <T small sub bold>
        대표 사진 바꾸기
      </T>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        {s.entries.map((e) => (
          <Pressable
            key={e.user.id}
            disabled={e.choices.length < 2}
            onPress={() => setEditing(editing === e.user.id ? undefined : e.user.id)}
            style={{ width: 64, gap: 4, alignItems: 'center', opacity: e.choices.length < 2 ? 0.55 : 1 }}>
            <View style={{ width: 64, borderRadius: 10, borderWidth: 2, borderColor: editing === e.user.id ? theme.primaryText : 'transparent', overflow: 'hidden' }}>
              <Photo uri={e.pick.photo} ratio={1} radius={8} />
            </View>
            <T small numberOfLines={1}>
              {e.user.id === meId() ? '나' : e.user.name}
              {e.choices.length > 1 ? ` (${e.choices.length})` : ''}
            </T>
          </Pressable>
        ))}
      </View>

      {editingEntry && (
        <View style={{ gap: 8 }}>
          <T small sub>
            {editingEntry.user.name}님이 이날 올린 {editingEntry.choices.length}장 중 하나를 골라요
          </T>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {editingEntry.choices.map((c) => (
              <Pressable key={c.id} onPress={() => setStoryPick(id, date, editingEntry.user.id, c.id)} style={{ width: 88 }}>
                <View style={{ borderRadius: 10, borderWidth: 2, borderColor: c.id === editingEntry.pick.id ? theme.primaryText : 'transparent', overflow: 'hidden' }}>
                  <Photo uri={c.photo} ratio={1} radius={8} />
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <T small faint>
        사진을 2장 이상 올린 사람만 바꿀 수 있어요. 대표 사진은 내 STORY에만 적용돼요. 다른 멤버의 STORY는 바뀌지 않아요.
      </T>
    </Screen>
  );
}

/** STORY 결과물 미리보기. 실제 저장 이미지는 기기에서 이 배치대로 합성한다 */
function StoryCanvas({ entries, roomName, date, ratio }: { entries: StoryEntry[]; roomName: string; date: string; ratio: number }) {
  const n = entries.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const GAP = 6;
  const LABEL = 16;
  // 카드 비율(4:5, 1:1)이 바뀌어도 사진 칸이 넘치지 않게, 실제 남은 영역에 맞춰 칸 크기를 정한다
  const [area, setArea] = useState({ w: 0, h: 0 });
  const cell = Math.max(0, Math.min((area.w - GAP * (cols - 1)) / cols, (area.h - rows * LABEL - GAP * (rows - 1)) / rows));
  return (
    <View style={{ width: '100%', aspectRatio: ratio, backgroundColor: theme.primary, borderRadius: 16, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T bold style={{ color: '#fff' }}>
          {roomName}
        </T>
        <T small style={{ color: '#fff' }}>
          {shortLabel(date)} ({weekdayOf(date)})
        </T>
      </View>
      <View
        onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', gap: GAP, overflow: 'hidden' }}>
        {cell > 0 && entries.map((e) => (
          <View key={e.user.id} style={{ width: cell, height: cell + LABEL }}>
            <Photo uri={e.pick.photo} ratio={1} radius={8} />
            <T small style={{ color: '#fff', fontSize: 11 }} numberOfLines={1}>
              {e.user.id === meId() ? '나' : e.user.name}
            </T>
          </View>
        ))}
      </View>
      <T small style={{ color: '#fff', opacity: 0.6, textAlign: 'right' }}>
        roovi
      </T>
    </View>
  );
}
