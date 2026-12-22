import { Text, View } from 'react-native';

import type { LegalDoc } from '@/lib/legal';
import { theme } from '@/ui/kit';

/**
 * 약관·방침 전문을 그린다. small이면 가입 동의 화면에서 항목 아래에 그대로 이어 펼치는 작은 글씨
 * (12/18 사용자: 따로 상자·스크롤 영역 만들지 말고 화면에 쭉)
 */
export function LegalText({ doc, small }: { doc: LegalDoc; small?: boolean }) {
  return (
    <View style={{ gap: 12 }}>
      {doc.map((sec) => (
        <View key={sec.h} style={{ gap: 4 }}>
          <Text style={{ color: theme.text, fontSize: small ? 12 : 13, lineHeight: small ? 18 : 20, fontWeight: '600' }}>{sec.h}</Text>
          {sec.p.map((line) => (
            <Text key={line} style={{ color: theme.sub, fontSize: small ? 12 : 13, lineHeight: small ? 18 : 20 }}>
              {line}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
