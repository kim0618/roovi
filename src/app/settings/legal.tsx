import { BETA_VIEW, PRIVACY, TERMS } from '@/lib/legal';
import { Screen, SectionTitle, T } from '@/ui/kit';
import { LegalText } from '@/ui/LegalText';

/** 이용약관·개인정보처리방침 전문(원본 docs/10-legal-draft.md 초안, src/lib/legal.ts) */
export default function Legal() {
  return (
    <Screen title="약관·방침">
      <SectionTitle>이용약관</SectionTitle>
      <LegalText doc={TERMS} />
      <SectionTitle>개인정보처리방침</SectionTitle>
      <LegalText doc={PRIVACY} />
      <T sub small>{BETA_VIEW}</T>
    </Screen>
  );
}
