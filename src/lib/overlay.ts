import { useSyncExternalStore, type ReactNode } from 'react';

/**
 * 앱 안 알림 (12/15, 브라우저 기본 알림창 대신. 큰 SNS처럼)
 * - toast: 화면 아래에 잠깐 떴다 사라지는 띠 ("링크를 복사했어요")
 * - confirm: 아래에서 올라오는 확인창 (문구 + [실행] [취소])
 * - sheet: 아래에서 올라오는 내용 창 (반응한 사람 목록 등)
 * 시험 스크립트는 window.__rooviDialogs로 문구를 읽고, window.__rooviAutoConfirm이 켜져 있으면 확인창을 바로 통과한다
 */

export type Confirm = { message: string; yesLabel: string; onYes: () => void };
type State = { toast?: { id: number; message: string }; confirm?: Confirm; sheet?: ReactNode };

const box: { now: State } = { now: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  box.now = { ...box.now, ...patch };
  listeners.forEach((l) => l());
};

export function useOverlay(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => box.now,
  );
}

type TestHooks = { __rooviDialogs?: string[]; __rooviAutoConfirm?: boolean };
const hooks = (): TestHooks => (typeof window !== 'undefined' ? (window as unknown as TestHooks) : {});

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string) {
  hooks().__rooviDialogs?.push(message);
  seq += 1;
  const id = seq;
  set({ toast: { id, message } });
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    if (box.now.toast?.id === id) set({ toast: undefined });
  }, 2400);
}

export function showConfirm(c: Confirm) {
  hooks().__rooviDialogs?.push(c.message);
  if (hooks().__rooviAutoConfirm) {
    c.onYes();
    return;
  }
  set({ confirm: c });
}

export function closeConfirm() {
  set({ confirm: undefined });
}

export function showSheet(node: ReactNode) {
  set({ sheet: node });
}

export function closeSheet() {
  set({ sheet: undefined });
}
