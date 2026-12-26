import { countBoth, MIN_SHARE, STEP_MS, strengthOf, usualOf } from './people';
import type { Language } from './language';
import { reactionsIn } from './reactions';
import { widthOf } from './spoken';
import { SWEAR } from './swear';
import { lettersOf } from './transcript';
import type { ChatMessage, ChatReason, Reason, Span } from './types';

// 기준값은 모두 임시다.
/** 여럿이라고 볼 사람 수. 튀는 정도도 이만큼은 되어야 한다 */
const MIN_PEOPLE = 3;
/** 이 너비(한글 30자)보다 긴 글은 통째로 세지 않고 낱말만 센다 */
const MAX_PHRASE = 30;
/** 낱말을 친 사람 가운데 이만큼이 글을 통째로 따라 쳤으면, 낱말은 따로 적지 않는다 */
const COPIED_SHARE = 2 / 3;

const EMOTE = /\{:[^:\s]+:\}/g;
const SKIP = /^[!@]|https?:/;
/** 말에 붙은 ㅋㅋ와 ㅠㅠ. "ㅇㅋ"나 "ㅎㅇㅌ"처럼 말의 일부인 것은 남긴다 */
const LAUGH = /[ㅋㅎㅠㅜ]{2,}|(?<=[가-힣])[ㅋㅎㅠㅜ](?![가-힣])/g;
/** 한 글자씩 띄어 쓴 말: "대 상 현" */
const SPELLED = /^\S(?:\s+\S)+$/u;
const EDGE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
/** 모음만 이어 써서 늘인 부분: "하ㅏㅏ위ㅣㅣ" */
const STRETCHED = /(?<=[가-힣])[ㅏ-ㅣ]+/g;

/** 늘여 쓴 것을 줄이고 대문자와 소문자를 맞춘다. */
const keyOf = (word: string) =>
  word
    .toLowerCase()
    .replace(STRETCHED, '')
    .replace(/(.)\1+/gu, '$1');

/** 어느 글에나 드는 영어 낱말. 공개된 영어 방송의 채팅에서 가장 많은 사람이 쓴 말에서 골랐다 */
const PLAIN = new Set(
  keyOf(
    'a an the this that these those here there i you u he she it we they me him her us them my your ur his its our their ' +
      'is are was were be been being am im do does did done have has had will would can could should ' +
      "i'm i've i'll you're he's she's it's we're they're that's what's don't dont can't cant didn't isn't thats " +
      'and or but if so then than as of to in on at for from with by about out up down off over into ' +
      'not no yes yeah just like get got go going gonna want need know think see say said make take come look ' +
      'what when where why who how which all some any one more much very too also still now back again even only ' +
      'good really right well oh hi hey hello yo chat stream',
  ).split(' '),
);

/** 유행어: 그 방송에서 여럿이 한꺼번에 친 말. 정해 둔 반응은 빼고 찾는다 */
export interface SharedWord {
  word: string;
  /** 튄 칸마다, 그때부터 20초 동안 이 말을 친 사람 수와 평소라면 쳤을 사람 수 */
  peaks: { step: number; people: number; usual: number }[];
}

/** 채팅에 적힌 말 하나 */
interface Said {
  /** 같은 말인지 볼 때 쓰는 글. "크아아악"과 "크아ㅏㅏ악"은 같다 */
  key: string;
  shown: string;
  count: number;
  /** 어느 글에나 드는 말. 따로 세지 않고, 통째로 따라 친 글에만 남긴다 */
  isPlain?: boolean;
}

/** everyone은 칸마다 채팅을 친 사람 수다(PeopleGraph의 all). */
export function sharedWords(
  messages: ChatMessage[],
  everyone: number[],
  language: Language = 'ko',
): SharedWord[] {
  const said = new Map<string, Said | null>();
  const uses = new Map<string, { steps: number[]; users: number[] }>();
  const use = ({ key }: Said, step: number, userNo: number) => {
    const found = uses.get(key);
    if (found) {
      found.steps.push(step);
      found.users.push(userNo);
    } else uses.set(key, { steps: [step], users: [userNo] });
  };

  for (const { kind, atMs, text, userNo } of messages) {
    const step = Math.floor(atMs / STEP_MS);
    if (kind !== 'chat' || step < 0 || step >= everyone.length) continue;
    const bare = text.replace(EMOTE, ' ').replace(LAUGH, '').trim();
    const words = (SPELLED.test(bare) ? [bare.replace(/\s+/g, '')] : bare.split(/\s+/)).flatMap(
      (word) => remember(said, word, () => read(word, language)) ?? [],
    );
    const telling = words.filter((word) => !word.isPlain);
    for (const word of telling) use(word, step, userNo);
    if (words.length < 2 || telling.length === 0 || widthOf(text) > MAX_PHRASE) continue;
    const shown = words.map((word) => word.shown).join(' ');
    const phrase = remember(said, shown, () => ({
      key: words.map((word) => word.key).join(' '),
      shown,
      count: 0,
    }));
    if (phrase) use(phrase, step, userNo);
  }

  const total = everyone.reduce((sum, people) => sum + people, 0);
  // 영어는 the나 you처럼 어느 글에나 드는 말이 많아서, 채팅이 몰리면 그런 말도 함께 몰린다.
  // 그래서 그때 채팅을 친 사람 수에 견주어도 많을 때만 유행어로 본다.
  const calm = usualOf(everyone);
  const usual = language === 'en' ? calm.map((n, step) => Math.max(n, everyone[step]!)) : calm;
  const found = new Map<string, SharedWord['peaks']>();
  for (const [key, { steps, users }] of uses) {
    if (steps.length < MIN_PEOPLE) continue;
    const people = peopleAt(steps, users);
    // 방송 내내 채팅 친 사람 가운데 이 말을 친 비율. 평소라면 이만큼 친다.
    const share = people.reduce((sum, [, count]) => sum + count, 0) / total;
    const peaks = people
      .map(([step, count]) => ({ step, people: count, usual: share * usual[step]! }))
      .filter(
        (peak) =>
          peak.people >= Math.max(MIN_PEOPLE, everyone[peak.step]! * MIN_SHARE) &&
          strengthOf(peak.people, peak.usual) >= MIN_PEOPLE,
      );
    if (peaks.length > 0) found.set(key, peaks);
  }
  const shown = commonest(said, found);
  const copied = copiedWords(found);
  return [...found].flatMap(([key, all]) => {
    const peaks = all.filter(({ step, people }) => !(copied.get(`${key} ${step}`)! >= people));
    return peaks.length > 0 ? { word: shown.get(key)!.shown, peaks } : [];
  });
}

/** 다른 방송의 말과 같은 말인지 볼 때 쓰는 글. 띄어쓰기와 문장 부호도 가리지 않는다. */
export const wordKey = (text: string) => keyOf(lettersOf(text));

/** 유행어는 적힌 시각부터 20초 동안 센 것이고, 채팅은 말보다 늦게 올라온다 */
const COUNTED_MS = 20_000;
const LATE_MS = 20_000;
/** 그 구간에서 쏟아진 유행어. 후보 하나에 튄 곳이 여럿이면 다른 때에 쏟아진 것은 뺀다. */
export const wordsAround = (reasons: Reason[], { startMs, endMs }: Span): ChatReason[] =>
  reasons.filter(
    (r): r is ChatReason =>
      r.reaction === 'word' && r.atMs < endMs + LATE_MS && startMs < r.atMs + COUNTED_MS,
  );

/** 낱말 하나를 읽는다. 따로 세는 반응이거나 보여주지 않을 말이면 null이다. */
function read(word: string, language: Language): Said | null {
  if (SKIP.test(word) || SWEAR.test(word) || reactionsIn(word, language).length > 0) return null;
  const shown = word.replace(EDGE, '').replace(/(.)\1{3,}/gu, '$1$1$1');
  const key = keyOf(shown);
  const isPlain = language === 'en' && PLAIN.has(key.replaceAll('’', "'"));
  return /^\d*$/.test(key) ? null : { key, shown, count: 0, isPlain };
}

/** 한 번 읽은 말은 다시 읽지 않는다. 채팅에는 같은 말이 아주 많이 나온다. */
function remember(said: Map<string, Said | null>, text: string, make: () => Said | null) {
  let known = said.get(text);
  if (known === undefined) said.set(text, (known = make()));
  if (known) known.count++;
  return known;
}

/** 칸마다, 그때부터 20초 동안 친 사람 수 */
function peopleAt(steps: number[], users: number[]): [step: number, people: number][] {
  const at = new Map<number, Set<number>>();
  steps.forEach((step, i) => {
    const here = at.get(step);
    if (here) here.add(users[i]!);
    else at.set(step, new Set([users[i]!]));
  });
  const starts = new Set([...at.keys()].flatMap((step) => (step > 0 ? [step - 1, step] : [step])));
  return [...starts].map((step) => [step, countBoth(at.get(step), at.get(step + 1))]);
}

/** 통째로 따라 친 글에 든 낱말과 칸마다, 몇 명까지가 그 글을 친 것인지 */
function copiedWords(found: Map<string, SharedWord['peaks']>): Map<string, number> {
  const copied = new Map<string, number>();
  for (const [phrase, peaks] of found) {
    if (!phrase.includes(' ')) continue;
    for (const { step, people } of peaks) {
      for (const word of phrase.split(' ')) {
        const known = copied.get(`${word} ${step}`) ?? 0;
        copied.set(`${word} ${step}`, Math.max(known, people / COPIED_SHARE));
      }
    }
  }
  return copied;
}

/** 같은 말을 여러 모양으로 썼으면 가장 많이 쓴 모양을 고른다. */
function commonest(said: Map<string, Said | null>, keys: Map<string, unknown>) {
  const best = new Map<string, Said>();
  for (const word of said.values()) {
    if (word && keys.has(word.key) && word.count > (best.get(word.key)?.count ?? 0)) {
      best.set(word.key, word);
    }
  }
  return best;
}
