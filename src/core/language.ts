import { EN } from './en';
import { EN_MEMES } from './en-memes';

// 화면에 쓰는 말. 한국어 문구를 그대로 열쇠로 쓰고, 다른 말은 사전에서 찾는다.

export const LANGUAGES = [
  ['ko', '한국어'],
  ['en', 'English'],
] as const;
export type Language = (typeof LANGUAGES)[number][0];

let current: Language = 'ko';
export const language = () => current;

/** 화면을 켤 때 한 번만 정한다. 다른 파일이 문구를 읽기 전이어야 한다 */
export const setLanguage = (next: Language) => void (current = next);

type Value = string | number;

/**
 * 문구를 그 말로 바꾼다. `{0}`에는 값이 들어간다. 영어에서 값이 1인지에 따라 달라지는
 * 낱말은 `{0|clip|clips}`처럼 적는다. 사전에 없으면 한국어로 보여준다.
 */
export function translate(to: Language, text: string, ...values: Value[]): string {
  const found = to === 'en' ? (EN[text] ?? EN_MEMES[text] ?? text) : text;
  return found.replace(/\{(\d)(?:\|([^|}]*)\|([^}]*))?\}/g, (whole, no, one, many) => {
    const value = values[Number(no)];
    if (value === undefined) return whole;
    if (many === undefined) return String(value);
    return String(value) === '1' ? one : many;
  });
}

export const t = (text: string, ...values: Value[]) => translate(current, text, ...values);
