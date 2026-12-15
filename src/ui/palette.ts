// 색표 (12/14 확정: 메인 컬러 루비 B안, 기본 다크).
// 밝은 화면은 지우지 않고 남겨 둔다. 디자인은 다크 먼저, 밝은 화면은 나중에 맞춘다 (/dev에서 전환).
import { Platform } from 'react-native';

export type Mode = 'light' | 'dark';

/** 메인 컬러 루비: 밝은 화면 버튼, 다크 버튼, 다크 강조 글자·링, 연한 강조 바탕 */
const RUBY = { primary: '#B0102A', primaryDark: '#C8173A', textDark: '#FF5A73', soft: '#FBE7EB', softDark: '#2E0C15' };

const BASE = {
  light: { bg: '#FFFFFF', outside: '#ECEBEE', text: '#16161A', sub: '#6B6870', faint: '#A09DA4', line: '#E7E5E9', fill: '#F4F3F5', danger: '#D9480F', warn: '#FBF1E6' },
  dark: { bg: '#111113', outside: '#060607', text: '#F2F1F3', sub: '#A9A6AD', faint: '#77747B', line: '#2C2A30', fill: '#1C1B1F', danger: '#FF7A45', warn: '#2A1C10' },
};

// 저장 이름을 roovi.mode2로 바꿈(12/14): 다크 확정 전에 밝은 화면을 골라 둔 브라우저도 다크로 시작하게
function read<T extends string>(key: string, ok: readonly T[], fallback: T): T {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return fallback;
  const v = localStorage.getItem(key) as T | null;
  return v && ok.includes(v) ? v : fallback;
}

export const current = {
  mode: read<Mode>('roovi.mode2', ['light', 'dark'], 'dark'),
};

// 웹: 브라우저 스크롤 막대·입력칸 기본색도 모드에 맞춘다 (다크에서 흰 스크롤 막대가 튀지 않게)
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.style.colorScheme = current.mode;
  // 일부 브라우저·미리보기 창은 colorScheme만으로 안 바뀌어서 막대 색을 직접 준다
  const css = document.createElement('style');
  css.textContent = `* { scrollbar-color: ${BASE[current.mode].line} transparent; scrollbar-width: thin; }`;
  document.head.appendChild(css);
}

export function buildTheme() {
  const c = RUBY;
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
export function setDesign(next: { mode?: Mode }) {
  if (Platform.OS !== 'web') return;
  if (next.mode) localStorage.setItem('roovi.mode2', next.mode);
  window.location.reload();
}
