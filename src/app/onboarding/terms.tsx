import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Btn, T, ToggleRow, Screen } from '@/ui/kit';

/** 처음 가입할 때 약관 동의와 나이 확인 (로그인 다음) */
export default function Terms() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [age, setAge] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [notice7, setNotice7] = useState(false);
  const all = age && terms && privacy && notice7;

  return (
    <Screen title="시작하기 전에" footer={<Btn label="동의하고 계속" disabled={!all} onPress={() => router.push({ pathname: '/onboarding/profile', params: next ? { next } : {} })} />}>
      <View>
        <ToggleRow label="만 14세 이상이에요" value={age} onChange={setAge} />
        <ToggleRow label="이용약관 동의 (필수)" value={terms} onChange={setTerms} />
        <ToggleRow label="개인정보처리방침 동의 (필수)" value={privacy} onChange={setPrivacy} />
        <ToggleRow
          label="사진은 7일 뒤 사라져요 (필수)"
          desc="오늘 포함 최근 7일만 보이고, 그 뒤에는 서버에서 지워져요. 남기고 싶은 사진은 기간 안에 저장해 주세요."
          value={notice7}
          onChange={setNotice7}
        />
      </View>
      <Btn label="약관 전문 보기" kind="text" onPress={() => router.push('/settings/legal')} />
      {!age && (
        <T small sub>
          만 14세 미만은 가입할 수 없어요.
        </T>
      )}
    </Screen>
  );
}
