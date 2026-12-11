// 색표. 디자인 확인용으로 후보(A·B·C)와 밝은 화면/다크모드를 바꿔 볼 수 있다.
// 확정되면 후보 선택은 지우고 확정 색만 남긴다.
import { Platform } from 'react-native';

export type PaletteKey = 'A' | 'B' | 'C';
export type Mode = 'light' | 'dark';

/** 메인색: 밝은 화면 버튼, 다크모드 버튼, 다크모드 글자·링 */
export const CANDIDATES: Record<PaletteKey, { name: string; primary: string; primaryDark: string; textDark: string; soft: string; softDark: string }> = {
  A: { name: '딥 루비 #9D001B', primary: '#9D001B', primaryDark: '#B0102A', textDark: '#FF6B84', soft: '#FBE8EC', softDark: '#2A0C13' },
  B: { name: '루비 #B0102A', primary: '#B0102A', primaryDark: '#C8173A', textDark: '#FF5A73', soft: '#FBE7EB', softDark: '#2E0C15' },
  C: { name: '밝은 루비 #C8173A', primary: '#C8173A', primaryDark: '#D61F45', textDark: '#FF5A73', soft: '#FCE8EC', softDark: '#330D17' },
};

const BASE = {
  light: { bg: '#FFFFFF', outside: '#ECEBEE', text: '#16161A', sub: '#6B6870', faint: '#A09DA4', line: '#E7E5E9', fill: '#F4F3F5', danger: '#D9480F', warn: '#FBF1E6' },
  dark: { bg: '#111113', outside: '#060607', text: '#F2F1F3', sub: '#A9A6AD', faint: '#77747B', line: '#2C2A30', fill: '#1C1B1F', danger: '#FF7A45', warn: '#2A1C10' },
};

function read<T extends string>(key: string, ok: readonly T[], fallback: T): T {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return fallback;
  const v = localStorage.getItem(key) as T | null;
  return v && ok.includes(v) ? v : fallback;
}

export const current = {
  key: read<PaletteKey>('roovi.palette', ['A', 'B', 'C'], 'B'),
  // 12/11 기본 다크로 (비교용으로 /dev에서 밝은 화면도 아직 볼 수 있다)
  mode: read<Mode>('roovi.mode', ['light', 'dark'], 'dark'),
};

export function buildTheme() {
  const c = CANDIDATES[current.key];
  const b = BASE[current.mode];
  const dark = current.mode === 'dark';
  return {
    ...b,
    dark,
    /** 버튼·오늘 칸·배지 같은 칠하는 강조 */
    primary: dark ? c.primaryDark : c.primary,
    /** 바탕 위에 쓰는 강조 글자·테두리 링·하트 */
    primaryText: dark ? c.textDark : c.primary,
    /** 연한 강조 바탕 (안내 상자 등) */
    primarySoft: dark ? c.softDark : c.soft,
    onPrimary: '#FFFFFF',
    maxWidth: 480,
  };
}

/** 바꾸면 새로 고침해서 전체 화면에 다시 입힌다 (가짜 데이터는 처음으로 돌아간다) */
export function setDesign(next: { key?: PaletteKey; mode?: Mode }) {
  if (Platform.OS !== 'web') return;
  if (next.key) localStorage.setItem('roovi.palette', next.key);
  if (next.mode) localStorage.setItem('roovi.mode', next.mode);
  window.location.reload();
}
