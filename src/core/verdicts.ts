import { isFromChat } from './candidates';
import type { Candidate, JudgedCandidate, Span } from './types';

/**
 * 새로 뽑은 후보에 예전 판단과 사람이 고친 시작과 끝을 옮긴다.
 * 예전 후보 하나는 새 후보 하나에만 옮기고, 옮길 곳이 없으면 그대로 뒤에 남긴다.
 * 말이나 목소리로 찾은 장면은 새로 뽑은 후보와 겹쳐도 다른 장면이라 옮기지 않는다.
 */
export function carryVerdicts(fresh: Candidate[], previous: JudgedCandidate[]): JudgedCandidate[] {
  const pairs = previous
    .filter(isFromChat)
    .flatMap((old) => fresh.filter((c) => overlaps(c, old)).map((c) => ({ old, c })))
    .sort((a, b) => peakGap(a.c, a.old) - peakGap(b.c, b.old));

  const carried = new Map<Candidate, JudgedCandidate>();
  const used = new Set<JudgedCandidate>();
  for (const { old, c } of pairs) {
    if (used.has(old) || carried.has(c)) continue;
    carried.set(c, old);
    used.add(old);
  }
  const next = fresh.map((c): JudgedCandidate => {
    const old = carried.get(c);
    return old ? { ...old, ...c } : { ...c, verdict: 'unseen' };
  });
  return [...next, ...previous.filter((old) => !used.has(old))];
}

export const overlaps = (a: Span, b: Span) => a.startMs < b.endMs && b.startMs < a.endMs;
const peakGap = (a: Candidate, b: Candidate) => Math.abs(a.peakMs - b.peakMs);
