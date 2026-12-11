import { useState } from 'react';

import { Notice, Screen, ToggleRow } from '@/ui/kit';

/** 알림 설정 */
export default function NotificationSettings() {
  const [post, setPost] = useState(true);
  const [react, setReact] = useState(true);
  const [expiring, setExpiring] = useState(true);
  return (
    <Screen title="알림 설정">
      <Notice>웹에서는 홈 화면에 추가한 경우에만 알림을 받을 수 있어요. (아이폰은 iOS 16.4 이상)</Notice>
      <ToggleRow label="새 사진" desc="룸에 새 사진이 올라오면" value={post} onChange={setPost} />
      <ToggleRow label="반응·댓글" desc="내 사진에 반응이나 댓글이 달리면" value={react} onChange={setReact} />
      <ToggleRow label="사라지기 하루 전" desc="기록이 사라지기 전에 저장할 수 있게" value={expiring} onChange={setExpiring} />
    </Screen>
  );
}
