import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { reportPost } from '@/data/api';
import { Btn, Choice, Field, goBack, notify, Screen, T } from '@/ui/kit';

const REASONS = ['불쾌하거나 선정적인 사진', '괴롭힘·따돌림', '나를 허락 없이 찍은 사진', '폭력·위험한 내용', '기타'];

/** 신고 */
export default function Report() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState('');
  return (
    <Screen
      title="신고"
      footer={
        <Btn
          label="신고하기"
          onPress={async () => {
            await reportPost(postId, reason === '기타' ? detail || '기타' : reason);
            notify('신고가 접수됐어요. 확인 후 조치할게요.');
            goBack(`/post/${postId}`);
          }}
        />
      }>
      <T sub>신고된 사진은 운영자가 확인해요. 운영자는 신고된 사진만 볼 수 있어요.</T>
      <View style={{ gap: 8 }}>
        <Choice options={REASONS.map((r) => ({ label: r, value: r }))} value={reason} onChange={setReason} />
      </View>
      {reason === '기타' && <Field value={detail} onChange={setDetail} placeholder="내용을 적어 주세요" maxLength={200} multiline />}
    </Screen>
  );
}
