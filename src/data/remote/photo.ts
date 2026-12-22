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

/** 프로필 사진: 가운데 정사각형으로 잘라 512px JPEG, 150KB 아래가 될 때까지 화질을 낮춘다(다시 저장하면 위치 정보도 빠진다) */
const AVATAR_MAX = 150 * 1024;
/** 가운데 정사각형으로 잘라 줄이고, 크기 한도 안에 들 때까지 압축을 낮춘다 */
async function squareJpeg(uri: string, maxSide: number, maxBytes: number): Promise<Blob> {
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  const side = Math.min(ref.width, ref.height);
  const crop = { originX: Math.floor((ref.width - side) / 2), originY: Math.floor((ref.height - side) / 2), width: side, height: side };
  for (const compress of [0.82, 0.7, 0.58]) {
    const img = await ImageManipulator.manipulate(uri).crop(crop).resize({ width: Math.min(maxSide, side), height: Math.min(maxSide, side) }).renderAsync();
    const out = await img.saveAsync({ compress, format: SaveFormat.JPEG });
    const body = await (await fetch(out.uri)).blob();
    if (body.size <= maxBytes) return body;
  }
  throw new Error('bad_size');
}

export const prepareAvatar = (uri: string) => squareJpeg(uri, 512, AVATAR_MAX);
/** 룸 대표 사진(12/22): 홈 카드·초대 카드에 크게 나오므로 1080, 400KB(Worker COVER_BYTES) */
export const prepareCover = (uri: string) => squareJpeg(uri, 1080, 409600);
