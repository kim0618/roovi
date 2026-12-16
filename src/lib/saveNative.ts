import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

/**
 * 앱(네이티브) 저장: 사진첩에 바로 넣는다. 웹은 save.tsx의 내려받기·공유 창·ZIP.
 * 여러 장도 한 장씩 사진첩에(휴대폰 웹과 같은 규칙: 휴대폰은 ZIP을 안 만든다).
 * 이름은 웹과 같은 roovi-룸-날짜-이름.jpg
 */
export type NativeSaveResult = 'saved' | 'denied' | 'fail';

const dir = () => {
  const d = new Directory(Paths.cache, 'roovi-save');
  d.create({ idempotent: true, intermediates: true });
  return d;
};

/** 한 장을 저장용 이름의 파일로: 인터넷 주소면 받고, 기기 안 파일이면 이름만 붙여 복사 */
async function toLocal(src: string, name: string) {
  const out = new File(dir(), `${name}.jpg`);
  if (out.exists) out.delete();
  if (/^https?:/i.test(src)) return File.downloadFileAsync(src, out, { idempotent: true });
  await new File(src).copy(out);
  return out;
}

export async function saveToLibrary(files: { src: string; name: string }[]): Promise<NativeSaveResult> {
  if (!files.length) return 'fail';
  const perm = await requestPermissionsAsync(true).catch(() => null);
  if (!perm?.granted) return 'denied';
  try {
    for (const f of files) {
      const local = await toLocal(f.src, f.name);
      await Asset.create(local.uri);
      local.delete();
    }
    return 'saved';
  } catch {
    return 'fail';
  }
}
