import { MIN_SHARE, ROWS, STEP_MS, strengthOf, usualOf, type PeopleGraph } from './people';
import type { Candidate, ChatReason } from './types';
import type { SharedWord } from './words';

// 기준값은 모두 임시다.
const WINDOW_MS = 20_000;
const LEAD_MS = 20_000;
const MERGE_STEPS = 60_000 / STEP_MS;
const HOUR = 60 * 60_000;
/** 후보가 이보다 적으면 기준을 낮춘다. 짧은 방송에서는 이만큼까지 보여준다 */
const ENOUGH = 30;
const PER_HOUR = 5;
/** 사람 수와 튀는 정도가 모두 이만큼은 되어야 후보다. 후보가 ENOUGH개보다 적으면 다음 값으로 낮춘다 */
const BARS = [6, 5, 4, 3];
/** 후보 하나에 적는 유행어의 수 */
const MAX_WORDS = 2;

/** 튄 곳 하나 */
type Peak = Omit<ChatReason, 'atMs'> & { step: number };

/** 채팅이 튄 곳을 후보로 뽑는다. 평소보다 많이 친 사람 수가 큰 순서다. */
export function findCandidates(
  { people }: PeopleGraph,
  words: SharedWord[],
  durationMs: number,
): Candidate[] {
  const lines: Peak[][] = [
    ...ROWS.map((reaction) => {
      const usual = usualOf(people[reaction]);
      return people[reaction].map((count, step) => ({
        reaction,
        step,
        people: count,
        usual: usual[step]!,
      }));
    }),
    ...words.map(({ word, peaks }) =>
      peaks.map((peak) => ({ reaction: 'word' as const, word, ...peak })),
    ),
  ];
  // 그때 채팅을 친 사람이 많으면, 몇 명쯤은 우연히 같은 반응을 한다.
  const clear = lines.map((peaks) =>
    topsOf(peaks)
      .filter((p) => p.people >= people.all[p.step]! * MIN_SHARE && isOver(p, BARS.at(-1)!))
      .sort(byRise),
  );
  let groups: Peak[][] = [];
  for (const bar of BARS) {
    groups = groupNear(clear.flatMap((peaks) => pickPeaks(peaks, bar)));
    if (groups.length >= ENOUGH) break;
  }
  const limit = Math.max(ENOUGH, Math.round((durationMs / HOUR) * PER_HOUR));
  return groups.slice(0, limit).map((group) => toCandidate(group, durationMs));
}

type Reasons = Pick<Candidate, 'reasons'>;

/** 반응이 아니라 방송인의 말로 찾은 장면인지. 그런 장면은 반응한 이유가 비어 있다. */
export const isFromSpeech = ({ reasons }: Reasons) => reasons.length === 0;

/** 방송인이 평소보다 크게 말해서 찾은 장면인지 */
export const isFromVoice = ({ reasons }: Reasons) => reasons.some((r) => r.reaction === 'voice');

/** 채팅에서 튄 반응만 */
export const chatReasons = ({ reasons }: Reasons) =>
  reasons.filter((r): r is ChatReason => r.reaction !== 'voice');

/** 채팅에서 뽑은 후보인지 */
export const isFromChat = (candidate: Reasons) => chatReasons(candidate).length > 0;

/** 기준을 낮춰서 뽑았으면 가장 적게 반응한 후보의 사람 수. 낮추지 않았으면 null */
export function fewPeople(candidates: Candidate[]): number | null {
  const people = candidates
    .filter(isFromChat)
    .map((c) => Math.max(...chatReasons(c).map((r) => r.people)));
  const fewest = Math.min(...people);
  return fewest < BARS[0]! ? fewest : null;
}

const isOver = ({ people, usual }: Peak, bar: number) =>
  people >= bar && strengthOf(people, usual) >= bar;
const rise = ({ people, usual }: Peak) => people - usual;
const byRise = (a: Peak, b: Peak) => rise(b) - rise(a) || b.step - a.step;
const isNear = (a: Peak, b: Peak) => Math.abs(a.step - b.step) <= MERGE_STEPS;

/** 앞뒤 칸보다 높은 곳만 남긴다. 한 번 튄 것은 겹쳐 세는 이웃 칸에도, 줄어드는 동안에도 잡힌다. */
function topsOf(peaks: Peak[]): Peak[] {
  const rises = new Map(peaks.map((p) => [p.step, rise(p)]));
  return peaks.filter(
    (p) => rise(p) >= (rises.get(p.step - 1) ?? 0) && rise(p) > (rises.get(p.step + 1) ?? 0),
  );
}

/** 기준을 넘는 곳만 남긴다. 가까이 붙어 있으면 센 쪽만 남긴다. */
function pickPeaks(peaks: Peak[], bar: number): Peak[] {
  return peaks
    .filter((p) => isOver(p, bar))
    .reduce<Peak[]>((kept, p) => (kept.some((k) => isNear(k, p)) ? kept : [...kept, p]), []);
}

/** 종류가 달라도 가까이 있으면 한 장면으로 묶는다. */
function groupNear(peaks: Peak[]): Peak[][] {
  const groups: Peak[][] = [];
  for (const peak of peaks.sort(byRise)) {
    const group = groups.find(([strongest]) => isNear(strongest!, peak));
    if (group) group.push(peak);
    else groups.push([peak]);
  }
  return groups;
}

/** 묶음에서 이유로 적을 것만 남긴다. 가장 많이 친 것에 비해 아주 적으면 다른 일로 친 채팅이다. */
function tellingOf(group: Peak[]): Peak[] {
  const most = Math.max(...group.map((p) => p.people));
  const telling = group.filter((p) => p.people >= most * MIN_SHARE);
  const words = tellingWords(telling.filter((p) => p.word));
  // 반응은 종류마다 가장 센 것 하나씩 적는다.
  return telling.filter((peak, i) =>
    peak.word ? words.includes(peak) : telling.findIndex((p) => p.reaction === peak.reaction) === i,
  );
}

/** 유행어는 서로 겹치지 않게 고른다. "어" 같은 한 글자는 뜻을 알기 어려워 나중에 고른다. */
function tellingWords(peaks: Peak[]): Peak[] {
  const isShort = ({ word }: Peak) => word!.length === 1;
  const kept: Peak[] = [];
  for (const peak of peaks.toSorted((a, b) => Number(isShort(a)) - Number(isShort(b)))) {
    const overlaps = kept.some((k) => k.word!.includes(peak.word!) || peak.word!.includes(k.word!));
    if (kept.length < MAX_WORDS && !overlaps) kept.push(peak);
  }
  return kept;
}

function toCandidate(group: Peak[], durationMs: number): Candidate {
  const reasons = tellingOf(group).map(({ step, usual, ...reason }) => ({
    ...reason,
    usual: Math.round(usual),
    atMs: step * STEP_MS,
  }));
  const times = reasons.map((r) => r.atMs);
  return {
    startMs: Math.max(0, Math.min(...times) - LEAD_MS),
    endMs: Math.min(durationMs, Math.max(...times) + WINDOW_MS),
    peakMs: times[0]!,
    reasons,
  };
}
