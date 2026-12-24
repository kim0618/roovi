import * as ImagePicker from 'expo-image-picker';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { uploadLockReason } from '@/data/api';
import { notify } from '@/ui/kit';
import { clearCameraMark, findRescuedShot, markCameraStart } from '@/lib/cameraRescue';
import { pushOnce } from '@/lib/nav';

/**
 * 올리기 시작: + 를 누르면 아래에서 [촬영] [앨범에서 고르기] 선택창이 올라오고,
 * 고른 사진이 든 올리기 화면으로 바로 간다(사진 없는 올리기 화면은 없다).
 * 웹은 누른 그 순간에 파일 창을 열어야 하므로 선택 버튼 안에서 기다리지 않고 바로 연다.
 */

/**
 * anchor 'top' = 위쪽 제목 줄 버튼에서 열림(메뉴를 그 아래 오른쪽에), 'avatar' = 프로필 수정의 얼굴·룸 설정의 대표 사진 아래 가운데, 기본은 아래 탭 + 위 가운데
 * onRemove가 있으면 맨 아래에 "사진 지우기"(프로필 사진)
 */
/** 누른 버튼의 화면(창) 기준 위치: 메뉴를 그 바로 아래 오른쪽 끝 맞춤, align 'beside'면 그 칸 오른쪽 옆에 위 끝 맞춤(자리가 모자라면 아래 왼쪽), 'center'면 바로 아래 가운데 */
export type AnchorRect = { x: number; y: number; w: number; h: number; align?: 'beside' | 'center' };
/** onText: 새로 올릴 때만 "글 남기기" 줄(12/24). 사진 바꾸기·프로필·대표 사진 메뉴에는 없다 */
type Sheet = { open: boolean; title?: string; roomName?: string; anchor?: 'top' | 'avatar' | AnchorRect; onPick?: (uri: string) => void; onRemove?: () => void; onText?: () => void };
const sheet: { now: Sheet } = { now: { open: false } };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useUploadSheet(): Sheet {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sheet.now,
  );
}

export function closeUploadSheet() {
  sheet.now = { open: false };
  emit();
}

/** 고른 사진을 올리기 화면으로 넘기는 보관함(웹 사진 주소는 길어서 주소창에 싣지 않는다) */
const picks: Record<string, string> = {};
const seq = { n: 0 };

/** 고른 사진이 든 올리기 화면을 연다 */
function openUpload(uri: string, roomId?: string) {
  seq.n += 1;
  const key = String(seq.n);
  picks[key] = uri;
  pushOnce(`/upload?pick=${key}${roomId ? `&room=${roomId}` : ''}`);
}

/**
 * 안드로이드는 사진을 고르는 동안 메모리가 모자라면 앱이 내려갔다 다시 뜬다. 그러면 고른 사진이 앱 코드로 안 돌아오고
 * 안드로이드가 따로 들고 있으므로, 앱이 뜰 때 한 번 찾아서 올리기 화면으로 이어 준다(룸은 다시 고름)
 */
export async function resumePendingPick() {
  if (Platform.OS !== 'android') return;
  const r = await ImagePicker.getPendingResultAsync().catch(() => null);
  if (r && 'canceled' in r && !r.canceled && r.assets?.length) {
    clearCameraMark();
    openUpload(r.assets[0].uri);
    return;
  }
  // 시스템이 앱을 강제로 내린 경우는 위 결과가 없다 → 촬영 표시 뒤에 생긴 사진 파일을 찾는다
  const shot = findRescuedShot();
  if (shot) openUpload(shot);
}

export function pickedPhoto(key?: string): string | undefined {
  return key ? picks[key] : undefined;
}

/** 선택창을 연다. onPick이 없으면 고른 사진으로 올리기 화면을 연다(roomId가 있으면 그 룸을 미리 골라 둠) */
export function openUploadSheet(opts: { roomId?: string; roomName?: string; title?: string; anchor?: 'top' | AnchorRect; onPick?: (uri: string) => void } = {}) {
  const reason = uploadLockReason();
  if (reason) {
    notify(reason);
    return;
  }
  const onPick = opts.onPick ?? ((uri: string) => openUpload(uri, opts.roomId));
  // 웹: 누른 칸에 브라우저 포커스 테두리(흰 줄)가 메뉴 옆으로 남지 않게 포커스를 뗀다(메뉴가 대신 앞에 뜸)
  if (Platform.OS === 'web' && typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.();
  const onText = opts.onPick ? undefined : () => pushOnce(`/upload?text=1${opts.roomId ? `&room=${opts.roomId}` : ''}`);
  sheet.now = { open: true, title: opts.title ?? '사진 올리기', roomName: opts.roomName, anchor: opts.anchor, onPick, onText };
  emit();
}

/** 프로필 사진 고르기: 하루 장수·룸 유무와 무관하게 연다 */
export function openAvatarSheet(onPick: (uri: string) => void, onRemove?: () => void, title = '프로필 사진', at?: { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null) {
  if (Platform.OS === 'web' && typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.();
  const show = (anchor: Sheet['anchor']) => {
    sheet.now = { open: true, title, anchor, onPick, onRemove };
    emit();
  };
  // 누른 사진 바로 아래 가운데에 띄운다(사진·카메라 표시를 가리지 않게). 잴 수 없으면 예전 고정 자리
  if (at?.measureInWindow) at.measureInWindow((x, y, w, h) => show({ x, y, w, h, align: 'center' }));
  else show('avatar');
}

const PICK_OPTS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };

export async function choosePhoto(camera: boolean, dismiss?: (after?: () => void) => void) {
  const onPick = sheet.now.onPick;
  const opts = PICK_OPTS;
  // 앱은 카메라 권한을 먼저 받아야 촬영 창이 열린다(웹은 누른 순간 파일 창을 열어야 해서 여기서 기다리면 안 됨)
  if (camera && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      if (dismiss) dismiss();
      else closeUploadSheet();
      notify('카메라 권한을 켜 주세요');
      return;
    }
  }
  // 웹은 누른 그 자리에서 파일 창을 열어야 하므로 먼저 열고, 메뉴는 그다음 닫는다.
  // 메뉴를 닫는 뒤로 기록 되돌리기가 끝나기 전에 올리기 화면으로 가면 그 이동이 취소되므로 닫힘을 기다린다
  if (camera && Platform.OS === 'android') markCameraStart();
  const pending = camera ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts);
  if (dismiss) await new Promise<void>((done) => dismiss(done));
  else closeUploadSheet();
  const res = await pending.finally(() => camera && clearCameraMark());
  if (res.canceled || !onPick) return;
  const uri = await keepPicked(res.assets[0].uri);
  if (uri) onPick(uri);
  else notify('사진을 읽지 못했어요. 다시 골라 주세요');
}

/**
 * 12/23 갤럭시 실기기: 사진 선택 창이 준 웹 사진 주소(blob)는 파일을 잠깐 읽을 권한만 들고 있어서,
 * 한 줄을 쓰는 동안 권한이 끝나면 [올리기] 때 "Failed to load the image"로 실패했다(화면엔 이미 그려 둔 그림이 남아 있어 멀쩡해 보임).
 * 고른 순간 내용을 메모리로 복사해 새 주소를 만든다. 앱(네이티브)은 파일 경로라 그대로
 */
async function keepPicked(uri: string): Promise<string | null> {
  if (Platform.OS !== 'web' || !uri.startsWith('blob:')) return uri;
  try {
    const src = await (await fetch(uri)).blob();
    const copy = new Blob([await src.arrayBuffer()], { type: src.type || 'image/jpeg' });
    URL.revokeObjectURL(uri);
    return URL.createObjectURL(copy);
  } catch {
    return null;
  }
}
