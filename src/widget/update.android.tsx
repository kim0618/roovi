'use no memo';
import { requestWidgetUpdate } from 'react-native-android-widget';

import { loadRoomWidgetData } from './data';
import { RoomWidget } from './RoomWidget';
import { ROOM_WIDGET } from './taskHandler';

/** 앱에서 룸 목록이 바뀌면 홈 화면 위젯도 다시 그린다(위젯을 안 놓았으면 아무 일 없음) */
export async function refreshRoomWidget() {
  const data = await loadRoomWidgetData();
  await requestWidgetUpdate({
    widgetName: ROOM_WIDGET,
    renderWidget: (info) => <RoomWidget data={data} width={info.width} height={info.height} />,
  }).catch(() => {});
}
