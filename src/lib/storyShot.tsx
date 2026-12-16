import { useRef, useSyncExternalStore, type ComponentRef } from 'react';
import { PixelRatio, Platform, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { StoryCanvas, type StoryCanvasEntry } from '@/ui/StoryCanvas';

/**
 * 앱(네이티브)에서 STORY 이미지(1080×1920) 만들기.
 * 웹은 캔버스로 그리지만(save.tsx saveStoryImage), 앱은 화면에 보이는 StoryCanvas를 보이지 않게 한 장 그려 그대로 찍는다.
 * 그래서 모양이 STORY 화면과 늘 같다. 루트 레이아웃에 <StoryShotHost />가 한 번 있어야 한다.
 */
type Job = { entries: StoryCanvasEntry[]; roomName: string; date: string; done: (uri: string | null) => void };
const state: { job: Job | null } = { job: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const PX_W = 1080;

export function captureStory(entries: StoryCanvasEntry[], roomName: string, date: string): Promise<string | null> {
  if (state.job) return Promise.resolve(null); // 한 번에 하나만
  return new Promise((resolve) => {
    // 사진이 끝내 안 뜨면 15초 뒤 포기
    const timer = setTimeout(() => finish(null), 15000);
    const finish = (uri: string | null) => {
      clearTimeout(timer);
      state.job = null;
      emit();
      resolve(uri);
    };
    state.job = { entries, roomName, date, done: finish };
    emit();
  });
}

export function StoryShotHost() {
  const job = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state.job,
  );
  const ref = useRef<ComponentRef<typeof View>>(null);
  if (Platform.OS === 'web' || !job) return null;
  // 기기 화소로 딱 1080이 되게 그린다(작게 그려 늘리면 사진이 흐려짐)
  const w = PX_W / PixelRatio.get();
  const shoot = async () => {
    try {
      const uri = await captureRef(ref, { format: 'jpg', quality: 0.92, result: 'tmpfile', width: PX_W, height: Math.round((PX_W * 16) / 9) });
      job.done(uri);
    } catch {
      job.done(null);
    }
  };
  return (
    // 화면 안, 모든 화면 뒤에 깐다(_layout에서 Stack보다 먼저): 화면은 불투명해서 눈엔 안 보이고, 화면 밖이 아니라서
    // 아이폰·안드로이드 모두 확실히 그려진다(아이폰은 화면 밖 뷰를 찍으면 비어 나올 수 있음)
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width: w }}>
      <View ref={ref} collapsable={false} style={{ width: w }}>
        <StoryCanvas entries={job.entries} roomName={job.roomName} date={job.date} bare onReady={shoot} />
      </View>
    </View>
  );
}
