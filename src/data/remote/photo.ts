import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/**
 * 올리기 전 사진 손질(04-security 6절 "기기에서 제거"): 다시 저장하면 위치 정보(EXIF)가 빠진다.
 * 긴 쪽 1440px에서 시작해 300KB 아래가 될 때까지 화질·크기를 낮춘다. Worker가 크기·형식·위치 정보를 다시 확인한다.
 */
const MAX_BYTES = 300 * 1024;
const STEPS: [number, number][] = [
  [1440, 0.82],
  [1440, 0.72],
  [1280, 0.7],
  [1080, 0.68],
  [960, 0.6],
];

export async function preparePhoto(uri: string): Promise<{ body: Blob; type: string }> {
  for (const [side, compress] of STEPS) {
    const ref = await ImageManipulator.manipulate(uri).renderAsync();
    const wide = ref.width >= ref.height;
    const scaled = Math.max(ref.width, ref.height) > side ? await ImageManipulator.manipulate(uri).resize(wide ? { width: side } : { height: side }).renderAsync() : ref;
    const out = await scaled.saveAsync({ compress, format: SaveFormat.JPEG });
    const body = await (await fetch(out.uri)).blob();
    if (body.size <= MAX_BYTES) return { body, type: 'image/jpeg' };
  }
  throw new Error('bad_size');
}
