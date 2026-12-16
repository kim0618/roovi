// 웹은 사진첩에 직접 넣을 수 없다: 저장은 save.tsx의 내려받기·공유 창·ZIP. (앱 전용 saveNative.ts를 웹 번들에서 빼기 위한 빈 짝)
export type NativeSaveResult = 'saved' | 'denied' | 'fail';
export async function saveToLibrary(_files: { src: string; name: string }[]): Promise<NativeSaveResult> {
  return 'fail';
}
