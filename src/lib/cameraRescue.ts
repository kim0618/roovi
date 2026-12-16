import { Directory, File, Paths } from 'expo-file-system';

/**
 * 촬영 중 앱이 내려간 경우 찍은 사진 찾기(안드로이드).
 * 카메라 화면이 떠 있는 동안 메모리가 모자라면 시스템이 roovi를 강제로 내린다. 이때 expo-image-picker는
 * 결과를 이어받지 못하지만(화면이 정상으로 닫힐 때만 상태를 저장함) 카메라 앱은 찍은 사진을
 * 우리 임시 폴더(cache/ImagePicker)에 써 둔다. 그래서 촬영 시작 시각을 남겨 두고,
 * 앱이 다시 뜨면 그 뒤에 생긴 사진을 찾는다.
 */
const mark = () => new File(Paths.document, 'camera-pending.json');

export function markCameraStart() {
  try {
    mark().write(JSON.stringify({ t: Date.now() }));
  } catch {
    // 표시를 못 남겨도 촬영은 그대로 한다
  }
}

export function clearCameraMark() {
  try {
    const f = mark();
    if (f.exists) f.delete();
  } catch {
    // 지우기 실패는 다음 시작 때 다시 정리된다
  }
}

/** 촬영 표시가 남아 있으면 그 뒤에 생긴 사진 주소를 돌려주고 표시를 지운다 */
export function findRescuedShot(): string | undefined {
  try {
    const f = mark();
    if (!f.exists) return undefined;
    const t = Number(JSON.parse(f.textSync()).t) || 0;
    clearCameraMark();
    // 너무 오래된 표시(하루 넘음)는 무시
    if (!t || Date.now() - t > 24 * 60 * 60 * 1000) return undefined;
    const dir = new Directory(Paths.cache, 'ImagePicker');
    if (!dir.exists) return undefined;
    const shots = dir
      .list()
      .filter((x): x is File => x instanceof File)
      .map((x) => ({ x, info: x.info() }))
      .filter(({ x, info }) => /\.(jpe?g|png|heic|webp)$/i.test(x.name) && (info.size ?? 0) > 0 && (info.modificationTime ?? 0) >= t - 2000)
      .sort((a, b) => (b.info.modificationTime ?? 0) - (a.info.modificationTime ?? 0));
    return shots[0]?.x.uri;
  } catch {
    return undefined;
  }
}
