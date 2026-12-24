import { Text, View } from 'react-native';

import type { LegalDoc } from '@/lib/legal';
import { theme } from '@/ui/kit';

/**
 * 약관·방침 전문을 그린다. small이면 가입 동의 화면에서 항목 아래에 그대로 이어 펼치는 작은 글씨
 * (12/18 사용자: 따로 상자·스크롤 영역 만들지 말고 화면에 쭉)
 */
export function LegalText({ doc, small }: { doc: LegalDoc; small?: boolean }) {
  return (
    // 12/24 사용자 "약관·방침 내용도 다 작게": 화면 13 → 12, 가입 동의 12 → 11
    <View style={{ gap: 10 }}>
      {doc.map((sec) => (
        <View key={sec.h} style={{ gap: 3 }}>
          <Text style={{ color: theme.text, fontSize: small ? 11 : 12, lineHeight: small ? 16 : 18, fontWeight: '600' }}>{sec.h}</Text>
          {sec.p.map((line) => (
            <Text key={line} style={{ color: theme.sub, fontSize: small ? 11 : 12, lineHeight: small ? 16 : 18 }}>
              {line}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
