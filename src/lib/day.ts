// 하루 기준: 한국 시간 새벽 4시부터 다음 날 새벽 4시 직전까지.
// 열람 범위: 오늘 포함 최근 7일. 만료: 기록일 + 7일의 새벽 4시.
// 실제 시각은 모두 UTC 밀리초(number)로 다룬다.

const KST_OFFSET = 9 * 60 * 60 * 1000;
const CUTOFF_HOUR = 4;
const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const VISIBLE_DAYS = 7;

/** 'YYYY-MM-DD' 형식의 기록일 */
export type RecordDate = string;

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function parts(date: RecordDate) {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d };
}

export function recordDateOf(ts: number): RecordDate {
  const shifted = new Date(ts + KST_OFFSET - CUTOFF_HOUR * HOUR);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** 기록일이 시작되는 시각 (그날 새벽 4시 KST) */
export function dayStartOf(date: RecordDate): number {
  const { y, m, d } = parts(date);
  return Date.UTC(y, m - 1, d, CUTOFF_HOUR) - KST_OFFSET;
}

/** 열람 만료 시각 (기록일 + 7일의 새벽 4시 KST) */
export function expiresAtOf(date: RecordDate): number {
  return dayStartOf(date) + VISIBLE_DAYS * DAY;
}

export function addDays(date: RecordDate, n: number): RecordDate {
  return recordDateOf(dayStartOf(date) + n * DAY + HOUR);
}

/** 오늘부터 과거로 7일 (오늘이 첫 번째) */
export function visibleDates(now: number): RecordDate[] {
  const today = recordDateOf(now);
  return Array.from({ length: VISIBLE_DAYS }, (_, i) => addDays(today, -i));
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function weekdayOf(date: RecordDate) {
  const { y, m, d } = parts(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function shortLabel(date: RecordDate) {
  const { m, d } = parts(date);
  return `${m}/${d}`;
}

export function dayNumber(date: RecordDate) {
  return parts(date).d;
}

/** 피드 날짜 머리: 오늘 / 어제 / 12/14 (월) */
export function dayTitle(date: RecordDate, now: number) {
  const today = recordDateOf(now);
  if (date === today) return '오늘';
  if (date === addDays(today, -1)) return '어제';
  return `${shortLabel(date)} (${weekdayOf(date)})`;
}

function kstParts(ts: number) {
  const k = new Date(ts + KST_OFFSET);
  return { m: k.getUTCMonth() + 1, d: k.getUTCDate(), h: k.getUTCHours(), min: k.getUTCMinutes() };
}

/** "12월 23일 새벽 4시" */
/** 사라지는 시각 "12/23 새벽 4시" (12/22 날짜 표기를 M/D 하나로 통일) */
export function formatExpiry(ts: number) {
  const { m, d } = kstParts(ts);
  return `${m}/${d} 새벽 4시`;
}

/** "오후 9:30" */
export function formatTime(ts: number) {
  const { h, min } = kstParts(ts);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${pad(min)}`;
}

/** "3분 전", "2시간 전", "12/14" */
export function formatAgo(ts: number, now: number) {
  const diff = now - ts;
  if (diff < 60000) return '방금';
  if (diff < HOUR) return `${Math.max(1, Math.floor(diff / 60000))}분 전`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}시간 전`;
  const { m, d } = kstParts(ts);
  return `${m}/${d}`;
}

/** 만료까지 남은 시간이 하루 이하인지 */
export function isLastDay(date: RecordDate, now: number) {
  return expiresAtOf(date) - now <= DAY;
}

/** 한국 시각으로 지정한 시각 만들기 (가짜 데이터용) */
export function kst(y: number, m: number, d: number, h: number, min = 0) {
  return Date.UTC(y, m - 1, d, h, min) - KST_OFFSET;
}
