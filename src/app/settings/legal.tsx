import { Notice, Screen, SectionTitle, T } from '@/ui/kit';

/** 이용약관·개인정보처리방침 (문안은 출시 전에 작성) */
export default function Legal() {
  return (
    <Screen title="약관·방침">
      <Notice>실제 문안은 베타 초대 전에 작성해요. 아래는 꼭 들어갈 항목이에요.</Notice>
      <SectionTitle>이용약관</SectionTitle>
      <T sub small>서비스 내용, 7일 보관과 삭제, 금지 행위, 신고·차단·이용 제한, 계정 삭제, 책임 범위</T>
      <SectionTitle>개인정보처리방침</SectionTitle>
      <T sub small>수집 항목(소셜 로그인 이메일·이름·프로필 사진), 보관 기간(사진 7일), 백업 보관 기간, 신고 증거 보존 예외, 위치 정보 제거, 처리 위탁(Supabase, Cloudflare), 삭제 요청 방법</T>
    </Screen>
  );
}
