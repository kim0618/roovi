import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { uploadLockReason } from '@/data/api';
import { notify } from '@/ui/kit';

/**
 * 올리기 시작: + 를 누르면 아래에서 [촬영] [앨범에서 고르기] 선택창이 올라오고,
 * 고른 사진이 든 올리기 화면으로 바로 간다(사진 없는 올리기 화면은 없다).
 * 웹은 누른 그 순간에 파일 창을 열어야 하므로 선택 버튼 안에서 기다리지 않고 바로 연다.
 */

/** anchor 'top' = 위쪽 제목 줄 버튼에서 열림(메뉴를 그 아래 오른쪽에), 기본은 아래 탭 + 위 가운데 */
type Sheet = { open: boolean; title?: string; roomName?: string; anchor?: 'top'; onPick?: (uri: string) => void };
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

export function pickedPhoto(key?: string): string | undefined {
  return key ? picks[key] : undefined;
}

/** 선택창을 연다. onPick이 없으면 고른 사진으로 올리기 화면을 연다(roomId가 있으면 그 룸을 미리 골라 둠) */
export function openUploadSheet(opts: { roomId?: string; roomName?: string; title?: string; anchor?: 'top'; onPick?: (uri: string) => void } = {}) {
  const reason = uploadLockReason();
  if (reason) {
    notify(reason);
    return;
  }
  const onPick =
    opts.onPick ??
    ((uri: string) => {
      seq.n += 1;
      const key = String(seq.n);
      picks[key] = uri;
      router.push(`/upload?pick=${key}${opts.roomId ? `&room=${opts.roomId}` : ''}`);
    });
  sheet.now = { open: true, title: opts.title ?? '사진 올리기', roomName: opts.roomName, anchor: opts.anchor, onPick };
  emit();
}

export async function choosePhoto(camera: boolean, dismiss?: (after?: () => void) => void) {
  const onPick = sheet.now.onPick;
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };
  // 웹은 누른 그 자리에서 파일 창을 열어야 하므로 먼저 열고, 메뉴는 그다음 닫는다.
  // 메뉴를 닫는 뒤로 기록 되돌리기가 끝나기 전에 올리기 화면으로 가면 그 이동이 취소되므로 닫힘을 기다린다
  const pending = camera ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts);
  if (dismiss) await new Promise<void>((done) => dismiss(done));
  else closeUploadSheet();
  const res = await pending;
  if (!res.canceled && onPick) onPick(res.assets[0].uri);
}
