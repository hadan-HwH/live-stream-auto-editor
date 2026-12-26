import { t, type Language } from './language';
import type { Reason } from './types';

export type ReactionKind = 'laugh' | 'wow' | 'what' | 'pity' | 'emote';

export interface Reaction {
  kind: ReactionKind;
  /** 화면에 쓰는 이름 */
  label: string;
  /** 무슨 뜻인지. 이모티콘은 감정을 나누지 않아서 비어 있다 */
  meaning: string;
  /** 방송에서 쓰는 말마다 찾는 글자 */
  patterns: Record<Language, RegExp>;
}

const EMOTES = /^\s*(\{:[^:]+:\}\s*)+$/;

// 찾는 글자는 임시다.
export const REACTIONS: readonly Reaction[] = [
  {
    kind: 'laugh',
    label: t('ㅋㅋ'),
    meaning: t('웃김'),
    patterns: {
      ko: /ㅋ{2,}|^z{2,}$/,
      en: /ㅋ{2,}|\bl+(o+l+)+\b|\blm+f*a+o+\b|\brofl|\b[ha]*haha[ha]*\b|\bx+d+\b|\bkek|\bicant\b|\{:(face_with_tears_of_joy|rolling_on_the_floor_laughing|skull):\}/i,
    },
  },
  {
    kind: 'wow',
    label: t('캬/ㄷㄷ'),
    meaning: t('감탄'),
    patterns: {
      ko: /ㄷ{2,}|^와+|^캬+|미쳤|ㅁㅊ|^헉+|^헐|레전드|나이[스쓰]|^나이[사쨔짜]|^오+우*$|^ㅅ{2,}$|ㅗㅜㅑ|^굿+[~!.]*$/,
      en: /ㄷ{2,}|^w+\b|\bwo+w+\b|\bwo+a+h+\b|^woo+\b|\bomf?g+\b|\bholy+\b|\bno way+\b|\blet['’]?s go(o+\b|\W*$)|\blfg+\b|\bpo+g|\bsheesh|\binsane\b|\bclutch\b|^(ni+ce+|da+mn+|dang)\W*$/i,
    },
  },
  {
    kind: 'what',
    label: t('??'),
    meaning: t('황당'),
    patterns: {
      ko: /[?？]{2,}|^[?？]$|뭐임|뭐야|^(음|어|엥|오|엉)[?？]/,
      en: /[?？]{2,}|^[?？]$|\bwtf+\b|\bwhat the (hell|heck|f)|^(wha+t+|wut|hu+h+|bru+h+|excuse me)\W*$/i,
    },
  },
  {
    kind: 'pity',
    label: t('ㄲㅂ'),
    meaning: t('아쉬움'),
    patterns: {
      ko: /^아+[.ㅏ]*$|ㅠ{2,}|ㅜ{2,}|까비|ㄲㅂ|아이고/,
      en: /ㅠ{2,}|^(f+|l+)$|^l\s|\brip+\b|\boo+[fp]+s?\b|\bnt\b|\bunlucky\b|\byikes\b|\buh oh+\b|\boh no+\b|^(noo+|ouch+|aw+)\W*$/i,
    },
  },
  { kind: 'emote', label: t('이모티콘'), meaning: '', patterns: { ko: EMOTES, en: EMOTES } },
];

/** 채팅 하나에 들어 있는 반응. 여러 반응에 걸리면 모두 돌려준다. */
export function reactionsIn(text: string, language: Language = 'ko'): ReactionKind[] {
  return REACTIONS.filter((r) => r.patterns[language].test(text)).map((r) => r.kind);
}

/** 왜 뽑혔는지: "채팅 84명", "ㅋㅋ 56명", "‘참지마’ 55명", "목소리 9dB 크게" */
export function reasonText(reason: Reason): string {
  if (reason.reaction === 'voice') return t('목소리 {0}dB 크게', reason.louderDb);
  if (reason.reaction === 'word') return t('‘{0}’ {1}명', reason.word!, reason.people);
  const label = REACTIONS.find((r) => r.kind === reason.reaction)?.label ?? t('채팅');
  return t('{0} {1}명', label, reason.people);
}

/** 좁은 자리에 적을 이유. 장면을 떠올리기 쉬운 유행어부터 적고, 채팅 전체는 다른 이유가 없을 때만 적는다. */
export function shortReasons(reasons: Reason[]): string {
  const words = reasons.filter((r) => r.reaction === 'word');
  const others = reasons.filter((r) => r.reaction !== 'word' && r.reaction !== 'all');
  const why = [...words, ...others];
  return (why.length > 0 ? why : reasons).map(reasonText).join(' · ');
}
