import { View } from 'react-native';

import { Screen, T } from '@/ui/kit';

/** 7일 보관 안내 */
export default function About7Days() {
  return (
    <Screen title="사진은 언제 사라지나요?">
      <T>roovi는 우리의 최근 7일을 함께 보는 곳이에요.</T>
      <View style={{ gap: 8 }}>
        <T sub>· 하루는 새벽 4시에 시작해요. 새벽 3시 59분에 올린 사진은 전날 기록이에요.</T>
        <T sub>· 오늘을 포함한 최근 7일 기록만 보여요.</T>
        <T sub>· 예: 12월 10일 기록은 12월 17일 새벽 4시에 사라져요.</T>
        <T sub>· 사라진 기록은 서버에서 지워지고 다시 볼 수 없어요.</T>
        <T sub>· 남기고 싶은 사진, STORY, 하루치 전체는 기간 안에 저장해 두세요.</T>
        <T sub>· 이미 다른 멤버가 저장한 사진은 그 사람의 기기에 남을 수 있어요.</T>
      </View>
    </Screen>
  );
}
