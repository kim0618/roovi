// 웹은 촬영 중 앱이 내려가는 경우가 없다(앱 전용 cameraRescue.ts의 빈 짝)
export function markCameraStart() {}
export function clearCameraMark() {}
export function findRescuedShot(): string | undefined {
  return undefined;
}
