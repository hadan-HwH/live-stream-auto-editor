import type { Language } from './language';
import { REACTIONS, reactionsIn, type ReactionKind } from './reactions';
import type { ChatMessage } from './types';

// 기준값은 모두 임시다.
/** 사람을 세는 간격. 묶음 하나는 칸 두 개, 20초를 덮는다 */
export const STEP_MS = 10_000;
/** 그때 채팅을 친 사람 가운데 이만큼은 해야 반응이나 유행어로 본다. 더 적으면 우연히 겹친 것일 수 있다 */
export const MIN_SHARE = 0.1;
const USUAL_STEPS = (10 * 60_000) / STEP_MS;

/** 그래프의 줄. all은 무슨 말을 했든 채팅을 친 사람 모두다 */
export type Row = 'all' | ReactionKind;
export const ROWS: readonly Row[] = ['all', ...REACTIONS.map((r) => r.kind)];

/** 반응 그래프. i번째 값은 i × stepMs부터 20초 동안 채팅을 친 서로 다른 사람 수다. */
export interface PeopleGraph {
  stepMs: number;
  people: Record<Row, number[]>;
}

export function countPeople(
  messages: ChatMessage[],
  durationMs: number,
  language: Language = 'ko',
): PeopleGraph {
  const steps = Math.ceil(durationMs / STEP_MS);
  const users = byRow(() => Array.from({ length: steps }, () => new Set<number>()));
  for (const { kind, atMs, text, userNo } of messages) {
    if (kind !== 'chat' || atMs < 0 || atMs >= durationMs) continue;
    const step = Math.floor(atMs / STEP_MS);
    users.all[step]!.add(userNo);
    for (const reaction of reactionsIn(text, language)) users[reaction][step]!.add(userNo);
  }
  return {
    stepMs: STEP_MS,
    people: byRow((row) => users[row].map((now, i) => countBoth(now, users[row][i + 1]))),
  };
}

/** 이어진 두 칸에 있는 사람 수. 두 칸에 모두 있어도 한 번만 센다 */
export const countBoth = (now?: Set<number>, next?: Set<number>): number =>
  now && next ? now.size + next.difference(now).size : ((now ?? next)?.size ?? 0);

/** 칸마다 평소의 사람 수: 앞뒤 10분의 중앙값 */
export function usualOf(people: number[]): number[] {
  const all = Uint32Array.from(people);
  return people.map((_, step) => {
    const around = all.slice(Math.max(0, step - USUAL_STEPS), step + USUAL_STEPS + 1).sort();
    const mid = around.length >> 1;
    return around.length % 2 ? around[mid]! : (around[mid - 1]! + around[mid]!) / 2;
  });
}

/** 평소보다 얼마나 튀었는지. 평소에 많이 칠수록 우연히 늘어나는 폭도 커서 그만큼 더 늘어야 한다. */
export const strengthOf = (people: number, usual: number): number =>
  (people - usual) / Math.sqrt(usual + 1);

function byRow<T>(make: (row: Row) => T): Record<Row, T> {
  return Object.fromEntries(ROWS.map((row) => [row, make(row)])) as Record<Row, T>;
}
