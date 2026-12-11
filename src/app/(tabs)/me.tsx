import { router } from 'expo-router';
import { View } from 'react-native';

import { getMe, signOut, useQuery } from '@/data/api';
import { Avatar, Loading, Row, Screen, SectionTitle, T } from '@/ui/kit';

/** 내 정보 */
export default function Me() {
  const q = useQuery(getMe);
  if (!q.data) return <Screen back={false} title="나">{<Loading />}</Screen>;
  const me = q.data;
  return (
    <Screen back={false} title="나">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar user={me} size={64} />
        <View style={{ gap: 2 }}>
          <T bold style={{ fontSize: 18 }}>
            {me.name}
          </T>
          <T small sub>
            참여 중인 룸 {me.roomCount}/10 · 만든 룸 {me.ownedCount}/5
          </T>
        </View>
      </View>

      <SectionTitle>계정</SectionTitle>
      <View>
        <Row label="프로필 수정" onPress={() => router.push('/settings/profile')} />
        <Row label="차단한 사람" onPress={() => router.push('/settings/blocked')} />
        <Row label="알림 설정" onPress={() => router.push('/settings/notifications')} />
      </View>

      <SectionTitle>안내</SectionTitle>
      <View>
        <Row label="사진은 언제 사라지나요?" onPress={() => router.push('/settings/about-7days')} />
        <Row label="이용약관·개인정보처리방침" onPress={() => router.push('/settings/legal')} />
      </View>

      <SectionTitle>기타</SectionTitle>
      <View>
        <Row label="로그아웃" onPress={() => { signOut(); router.replace('/'); }} />
        <Row label="계정 삭제" danger onPress={() => router.push('/settings/delete-account')} />
        <Row label="관리자 화면 (운영자만)" onPress={() => router.push('/admin')} />
      </View>
    </Screen>
  );
}
