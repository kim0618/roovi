import { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { escapeInApp, inAppBrowser } from '@/lib/inApp';
import { Btn, notify, theme, Wordmark } from '@/ui/kit';

/**
 * 앱 안 브라우저(카톡 등)로 열리면 기본 브라우저로 넘기고, 이 화면을 대신 보여 준다 (12/21).
 * 카톡은 바로 사파리·기본 브라우저가 열리고, 넘기지 못하는 곳(아이폰의 인스타 등)은 메뉴에서 여는 방법을 안내한다
 */
export function InAppGate() {
  const kind = Platform.OS === 'web' ? inAppBrowser() : false;
  useEffect(() => {
    if (kind) escapeInApp();
  }, [kind]);
  if (!kind) return null;
  const how =
    kind === 'kakao'
      ? '카카오톡 안에서는 로그인과 알림이 되지 않아요.'
      : kind === 'ios'
        ? '앱 안 브라우저에서는 로그인과 알림이 되지 않아요. 오른쪽 위 메뉴에서 "Safari로 열기"를 눌러 주세요.'
        : '앱 안 브라우저에서는 로그인과 알림이 되지 않아요.';
  return (
    <View style={st.cover}>
      <View style={st.body}>
        <Wordmark size={40} />
        <Text style={st.title}>브라우저에서 열어 주세요</Text>
        <Text style={st.desc}>{how}</Text>
      </View>
      <View style={st.foot}>
        {kind !== 'ios' && <Btn label="브라우저로 열기" onPress={() => escapeInApp()} />}
        <Btn
          label="링크 복사"
          kind={kind === 'ios' ? 'primary' : 'text'}
          onPress={() => {
            void navigator.clipboard?.writeText(window.location.href).then(
              () => notify('링크를 복사했어요. 브라우저 주소창에 붙여 넣어 주세요'),
              () => notify('복사하지 못했어요'),
            );
          }}
        />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: theme.bg, paddingHorizontal: 24, paddingBottom: 28 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  title: { color: theme.text, fontSize: 20, fontWeight: '800', marginTop: 8 },
  desc: { color: theme.sub, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  foot: { gap: 4 },
});
