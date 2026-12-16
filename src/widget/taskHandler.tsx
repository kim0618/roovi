'use no memo';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { loadRoomWidgetData } from './data';
import { RoomWidget } from './RoomWidget';

export const ROOM_WIDGET = 'RoomToday';

/** 안드로이드가 위젯을 그려 달라고 할 때(추가·주기 갱신·크기 변경) 앱이 꺼져 있어도 불린다 */
export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetInfo.widgetName !== ROOM_WIDGET) return;
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return;
  const data = await loadRoomWidgetData();
  renderWidget(<RoomWidget data={data} width={widgetInfo.width} height={widgetInfo.height} />);
}
