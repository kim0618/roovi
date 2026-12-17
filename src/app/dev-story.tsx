import { Redirect } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Choice, Screen, T } from '@/ui/kit';
import { StoryCanvas } from '@/ui/StoryCanvas';

/** 개발용: STORY 이미지를 사람 수 1~10명, 9:16으로 바꿔 보는 화면 */
const NAMES = ['나', '소라', '지민', '현우', '서연', '엄마', '아빠', '준호', '하늘', '민지'];

/** 운영 빌드에서는 주소로 직접 들어와도 첫 화면으로 돌려보낸다(공개 웹에 개발용 화면을 두지 않음) */
export default function DevStoryRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <DevStory />;
}

function DevStory() {
  const [n, setN] = useState(4);
  const entries = NAMES.slice(0, n).map((name, i) => ({ id: String(i), name, photo: `https://picsum.photos/seed/roovi-p${i + 8}/600/750` }));
  return (
    <Screen title="STORY 미리보기 (개발용)">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Choice options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => ({ label: `${v}`, value: v }))} value={n} onChange={setN} />
      </View>
      <T small faint>
        사람 수 {n}명
      </T>
      <View style={{ width: '100%', maxWidth: 340, alignSelf: 'center' }}>
        <StoryCanvas entries={entries} roomName="대학 동기" date="2026-12-15" ratio={9 / 16} preview />
      </View>
    </Screen>
  );
}
