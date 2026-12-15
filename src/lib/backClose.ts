import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * 메뉴·확인창·내용 창이 열려 있을 때 휴대폰 "뒤로"를 누르면 화면을 넘기지 말고 그 창만 닫는다 (12/15, 안드로이드 에뮬에서 확인)
 * - 웹: 열 때 같은 주소로 기록을 하나 쌓고(라우터가 쓰는 state를 그대로 복사해 라우터는 바뀐 게 없다고 봄), 뒤로 = 그 기록이 빠지면서 닫힘
 * - 앱: 하드웨어 뒤로 키를 가로챈다
 *
 * 돌려주는 dismiss(after)로 닫아야 한다: 쌓은 기록을 먼저 되돌리고, 그게 끝난(popstate) 뒤에 after를 실행한다.
 * 그냥 닫고 바로 화면을 옮기면, 뒤늦게 도는 되돌리기가 방금 옮긴 화면을 취소한다(느린 폰에서 신고 화면이 안 열리던 문제)
 */
export function useBackToClose(open: boolean, close: () => void) {
  const layer = useRef<{ mark?: string; after?: () => void; popped: boolean }>({ popped: false });

  useEffect(() => {
    if (!open) return;
    if (Platform.OS !== 'web') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => sub.remove();
    }
    const l = layer.current;
    const mark = `layer${Date.now()}${Math.random()}`;
    l.mark = mark;
    l.popped = false;
    window.history.pushState({ ...(window.history.state ?? {}), rooviLayer: mark }, '', window.location.href);
    const onPop = () => {
      l.popped = true;
      close();
      const after = l.after;
      l.after = undefined;
      if (after) setTimeout(after, 0);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // dismiss를 안 거치고 닫혔으면(가게 상태가 직접 닫힘) 쌓아 둔 기록만 되돌린다
      if (!l.popped && window.history.state?.rooviLayer === mark) window.history.back();
      l.mark = undefined;
    };
  }, [open, close]);

  return useCallback(
    (after?: () => void) => {
      const l = layer.current;
      if (Platform.OS === 'web' && l.mark && window.history.state?.rooviLayer === l.mark) {
        l.after = after;
        window.history.back(); // → popstate → close() → after()
        return;
      }
      close();
      after?.();
    },
    [close],
  );
}
