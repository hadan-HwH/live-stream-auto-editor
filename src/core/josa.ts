import { language } from './language';
import { lettersOf } from './transcript';

const FIRST = 0xac00;
const LAST = 0xd7a3;
const FINALS = 28;
const RIEUL = 8;

/** 앞말의 마지막 글자에 받침이 있는지 보고 조사를 고른다. 예: josa('삼초만', '이', '가') */
export function josa(word: string, closed: string, open: string): string {
  // 영어 문장에는 조사가 없다.
  if (language() === 'en') return '';
  const code = lettersOf(word).at(-1)?.charCodeAt(0) ?? 0;
  if (code < FIRST || code > LAST) return `${closed}(${open})`;
  const final = (code - FIRST) % FINALS;
  return final === 0 || (final === RIEUL && closed === '으로') ? open : closed;
}
