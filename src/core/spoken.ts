import type { Language } from './language';
import type { ChatMessage } from './types';

// 방송에서 쓰는 말. 앱 화면의 말(language.ts)과 따로 정한다. 기준값은 임시다.

const EMOTE = /\{:[^:]+:\}/g;
const KOREAN = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const LATIN = /[a-z]/i;
/** 글자가 든 채팅 가운데 한글이 이만큼도 안 되면 영어 방송으로 본다 */
const MIN_KOREAN = 0.2;
/** 채팅이 이보다 적으면 알 수 없어서 한국어로 둔다 */
const MIN_CHATS = 20;

/** 채팅을 보고 방송에서 쓰는 말을 고른다. */
export function spokenIn(messages: ChatMessage[]): Language {
  let korean = 0;
  let latin = 0;
  for (const { kind, text } of messages) {
    if (kind !== 'chat') continue;
    const typed = text.replace(EMOTE, '');
    if (KOREAN.test(typed)) korean++;
    else if (LATIN.test(typed)) latin++;
  }
  const all = korean + latin;
  return all >= MIN_CHATS && korean / all < MIN_KOREAN ? 'en' : 'ko';
}

/** 글의 너비. 한글 한 글자가 1이고, 영어 글자와 숫자, 부호는 그 절반쯤이다. 띄어쓰기는 1로 센다 */
export const widthOf = (text: string) => text.length - (text.match(/[!-~]/g)?.length ?? 0) / 2;
