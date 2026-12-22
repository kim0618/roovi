import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type InstallWay, promptInstall } from '@/lib/install';
import { closeSheet, showSheet } from '@/lib/overlay';
import { Btn, notify, theme } from '@/ui/kit';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** 홈 화면에 추가 안내 창 (12/21). 룸 목록에서 처음 한 번, ME 탭 "홈 화면에 추가"에서 언제든 */
export function openInstallGuide(way: InstallWay) {
  if (way === 'installed' || way === 'none') return;
  showSheet(<InstallGuide way={way} />);
}

function InstallGuide({ way }: { way: Exclude<InstallWay, 'installed' | 'none'> }) {
  const steps: [Icon, string][] =
    way === 'ios'
      ? [
          ['share-outline', '사파리 아래쪽 공유 버튼을 누르고'],
          ['add-circle-outline', '"홈 화면에 추가"를 눌러 주세요'],
        ]
      : [
          ['ellipsis-vertical', '브라우저 오른쪽 위 메뉴를 누르고'],
          ['add-circle-outline', '"홈 화면에 추가" 또는 "앱 설치"를 눌러 주세요'],
        ];
  return (
    <View style={st.wrap}>
      <Text style={st.title}>홈 화면에 추가</Text>
      <Text style={st.desc}>앱처럼 바로 열리고, 새 사진 알림을 받을 수 있어요.</Text>
      {way === 'prompt' ? (
        <Btn
          label="추가하기"
          onPress={() => {
            closeSheet();
            void promptInstall().then((ok) => ok && notify('홈 화면에 추가했어요'));
          }}
        />
      ) : (
        <View style={st.group}>
          {steps.map(([icon, text], i) => (
            <View key={icon} style={[st.step, i > 0 && st.stepLine]}>
              <Ionicons name={icon} size={19} color={theme.text} />
              <Text style={st.stepText}>{text}</Text>
            </View>
          ))}
        </View>
      )}
      <Btn label={way === 'prompt' ? '나중에' : '확인'} kind="text" onPress={closeSheet} />
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingBottom: 6, gap: 14 },
  title: { color: theme.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  desc: { color: theme.sub, fontSize: 14, textAlign: 'center', marginTop: -6 },
  group: { borderRadius: 14, backgroundColor: theme.fill, overflow: 'hidden' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 10 },
  stepLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line },
  stepText: { flex: 1, color: theme.text, fontSize: 15 },
});
