import type { StoryCanvasEntry } from '@/ui/StoryCanvas';

// 웹은 캔버스로 그린다(save.tsx saveStoryImage). 앱 전용 storyShot.tsx를 웹 번들에서 빼기 위한 빈 짝
export async function captureStory(_entries: StoryCanvasEntry[], _roomName: string, _date: string): Promise<string | null> {
  return null;
}
export function StoryShotHost() {
  return null;
}
