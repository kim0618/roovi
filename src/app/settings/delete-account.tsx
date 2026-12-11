import { router } from 'expo-router';
import { useState } from 'react';

import { Btn, confirmAsk, Notice, Screen, T, ToggleRow } from '@/ui/kit';

/** 계정 삭제 (웹 경로로도 들어올 수 있어야 함: 스토어 요구) */
export default function DeleteAccount() {
  const [ok, setOk] = useState(false);
  return (
    <Screen
      title="계정 삭제"
      footer={
        <Btn
          label="계정 삭제"
          kind="danger"
          disabled={!ok}
          onPress={() => confirmAsk('정말 삭제할까요? 되돌릴 수 없어요.', () => router.replace('/'), '삭제')}
        />
      }>
      <T>계정을 삭제하면</T>
      <T sub>· 내가 올린 사진, 댓글, 반응이 모든 룸에서 지워져요</T>
      <T sub>· 내가 방장인 룸은 다른 멤버에게 넘어가고, 혼자 있는 룸은 삭제돼요</T>
      <T sub>· 이미 다른 멤버가 저장한 사진은 그 사람의 기기에 남을 수 있어요</T>
      <Notice>남기고 싶은 사진은 삭제 전에 저장해 주세요.</Notice>
      <ToggleRow label="위 내용을 확인했어요" value={ok} onChange={setOk} />
    </Screen>
  );
}
