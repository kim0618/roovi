'use no memo';
// 위젯은 React 화면이 아니라 라이브러리가 함수로 불러 그림을 만든다: React Compiler 자동 메모(훅)를 끈다
import { FlexWidget, ImageWidget, OverlapWidget, TextWidget } from 'react-native-android-widget';

/**
 * 안드로이드 홈 화면 위젯 (12/16 시제품): 홈 화면 룸 카드를 작게 옮긴 것.
 * 사진이 꽉 차고 아래 그늘 위에 흰 글자(룸 이름·최근 한 줄), 새 사진이 있으면 오른쪽 위 루비 배지.
 * 누르면 그 룸이 열린다. 볼 사진이 없으면 앱 바탕색 위에 이름 글씨만.
 */
export type RoomWidgetData = {
  roomId: string;
  roomName: string;
  photo?: string;
  last?: string;
  unseen: number;
};

const BG = '#111113';
const RUBY = '#C8173A';

export function RoomWidget({ data, width, height }: { data: RoomWidgetData | null; width: number; height: number }) {
  if (!data) {
    return (
      <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: BG, borderRadius: 18, justifyContent: 'center', alignItems: 'center', padding: 12 }}>
        <TextWidget text="roovi" style={{ fontSize: 26, color: '#FFFFFF', fontFamily: 'Fraunces_600SemiBold_Italic' }} />
      </FlexWidget>
    );
  }
  const open = { clickAction: 'OPEN_URI', clickActionData: { uri: `roovi://room/${data.roomId}` } };
  return (
    <OverlapWidget {...open} style={{ height: 'match_parent', width: 'match_parent', backgroundColor: BG, borderRadius: 18 }}>
      {data.photo ? <ImageWidget image={data.photo as `https:${string}`} imageWidth={width} imageHeight={height} resizeMode="cover" radius={18} /> : <FlexWidget style={{ height: 'match_parent', width: 'match_parent' }} />}
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          justifyContent: 'flex-end',
          borderRadius: 18,
          // 홈 카드 아래 그늘과 같은 방향(위는 투명, 아래로 어둡게)
          backgroundGradient: { from: 'rgba(0, 0, 0, 0)', to: 'rgba(0, 0, 0, 0.72)', orientation: 'TOP_BOTTOM' },
          paddingHorizontal: 14,
          paddingBottom: 12,
        }}>
        <TextWidget text={data.roomName} maxLines={1} truncate="END" style={{ fontSize: 18, color: '#FFFFFF', fontWeight: '700' }} />
        {data.last ? <TextWidget text={data.last} maxLines={1} truncate="END" style={{ fontSize: 13, color: 'rgba(255, 255, 255, 0.88)', marginTop: 2 }} /> : null}
      </FlexWidget>
      {data.unseen > 0 ? (
        <FlexWidget style={{ height: 'match_parent', width: 'match_parent', alignItems: 'flex-end', padding: 10 }}>
          <FlexWidget style={{ backgroundColor: RUBY, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 }}>
            <TextWidget text={`새 사진 ${data.unseen}`} style={{ fontSize: 12, color: '#FFFFFF', fontWeight: '700' }} />
          </FlexWidget>
        </FlexWidget>
      ) : null}
    </OverlapWidget>
  );
}
