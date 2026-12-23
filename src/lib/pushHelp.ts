import { isAndroid, type PushState } from '@/lib/push';

/**
 * 폰 알림을 켤 수 없을 때 이유와 푸는 방법 한 줄 (알림 설정 화면·룸 목록 카드가 같이 쓴다)
 * 12/23 갤럭시에서 폰 설정의 크롬 알림 자체가 꺼져 있으면 사이트 설정을 바꿔도 안 풀림 → 안드로이드는 폰 설정 길도 함께 적는다
 * (웹에서는 둘 중 어디서 막혔는지 알 수 없다)
 */
export function pushWhy(s: PushState): string | undefined {
  switch (s) {
    case 'install':
      return '아이폰은 사파리 공유 버튼에서 "홈 화면에 추가"를 하고, 홈 화면의 roovi로 열면 켤 수 있어요. (iOS 16.4 이상)';
    case 'inapp':
      return '카카오톡 안에서는 알림을 켤 수 없어요. 크롬(아이폰은 사파리)으로 열어 주세요.';
    case 'blocked':
      return `이 브라우저에서 roovi 알림이 차단돼 있어요. ${blockedHow()}`;
    case 'unsupported':
      return '이 브라우저는 알림을 받을 수 없어요.';
    default:
      return undefined;
  }
}

/** 차단을 푸는 길만(룸 목록 카드는 제목이 "알림이 꺼져 있어요"라 이유 문장 없이) */
export function blockedHow(): string {
  return isAndroid()
    ? '주소창 왼쪽 아이콘 → 권한 → 알림을 허용해 주세요. 그래도 안 되면 폰 설정 → 애플리케이션 → 브라우저 앱(Chrome 등) → 알림을 켜 주세요.'
    : '주소창 왼쪽 사이트 설정에서 알림을 허용해 주세요.';
}
