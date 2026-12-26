import { language, t } from './language';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const two = (n: number) => String(n).padStart(2, '0');

/** 방송 안의 시각. 예: 4:53:30 */
export function formatTime(ms: number): string {
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const seconds = Math.floor((ms % MINUTE) / SECOND);
  return `${hours}:${two(minutes)}:${two(seconds)}`;
}

/** 편집본 안의 시각. 예: 1:05, 0.1초까지 쓰면 1:05.3 */
export function formatClock(ms: number, isExact = false): string {
  const clock = `${Math.floor(ms / MINUTE)}:${two(Math.floor((ms % MINUTE) / SECOND))}`;
  return isExact ? `${clock}.${Math.floor((ms % SECOND) / 100)}` : clock;
}

/** 방송 길이. 예: 9시간 2분 */
export function formatLength(ms: number): string {
  const total = Math.round(ms / MINUTE);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return (
    [hours && t('{0}시간', hours), minutes && t('{0}분', minutes)].filter(Boolean).join(' ') ||
    t('0분')
  );
}

const DATE = new Intl.DateTimeFormat(language() === 'en' ? 'en-US' : 'ko-KR', {
  dateStyle: 'long',
  timeZone: 'Asia/Seoul',
});

/** 방송한 날. 한국 날짜로 쓴다. 예: 2024년 12월 23일 */
export function formatDate(iso: string): string {
  return DATE.format(new Date(iso));
}

const DAY = 24 * HOUR;
const SEOUL = 9 * HOUR;

/** 며칠 전인지. 한국 날짜로 센다. 예: 21일 전 */
export function formatAgo(iso: string, now: number): string {
  const dayOf = (ms: number) => Math.floor((ms + SEOUL) / DAY);
  const days = dayOf(now) - dayOf(Date.parse(iso));
  if (days <= 0) return t('오늘');
  if (days === 1) return t('어제');
  if (days < 60) return t('{0}일 전', days);
  return days < 730 ? t('{0}달 전', Math.floor(days / 30)) : t('{0}년 전', Math.floor(days / 365));
}

/** 장면을 고칠 때 쓰는, 0.1초까지 적은 시각. 예: 4:53:10.3 */
export function formatExactTime(ms: number): string {
  const size = Math.abs(ms);
  return `${ms < 0 ? '-' : ''}${formatTime(size)}.${Math.floor((size % SECOND) / 100)}`;
}

/** 장면 길이. 예: 1분 5.2초 */
export function formatSceneLength(ms: number): string {
  const tenths = Math.round(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = (tenths % 600) / 10;
  return (
    [minutes && t('{0}분', minutes), seconds && t('{0}초', seconds)].filter(Boolean).join(' ') ||
    t('0초')
  );
}

/** 사람이 쓴 시각을 읽는다. 0:03:05, 3:05.5, 185를 모두 받고, 시각이 아니면 null이다. */
export function parseTime(text: string): number | null {
  const [, sign, front, last] = /^(-?)((?:\d+:){0,2})(\d+(?:\.\d+)?)$/.exec(text.trim()) ?? [];
  if (front === undefined) return null;
  const seconds = Number(last);
  const [minutes = 0, hours = 0] = front.split(':').filter(Boolean).map(Number).reverse();
  if ((front && seconds >= 60) || (hours && minutes >= 60)) return null;
  const ms = Math.round(hours * HOUR + minutes * MINUTE + seconds * SECOND);
  return sign ? 0 - ms : ms;
}
