import { describe, expect, it } from 'vitest';
import type { Candidate, JudgedCandidate } from '@/core/types';
import { carryVerdicts } from '@/core/verdicts';
import { SEC } from '../support/chat';

const at = (peak: number, start = peak - 20, end = peak + 20): Candidate => ({
  startMs: start * SEC,
  endMs: end * SEC,
  peakMs: peak * SEC,
  reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: peak * SEC }],
});
const judged = (c: Candidate, verdict: JudgedCandidate['verdict'], id: number) => ({
  ...c,
  verdict,
  id,
});

describe('carryVerdicts', () => {
  it('판단한 적 없는 후보는 아직 안 본 것으로 둔다', () => {
    expect(carryVerdicts([at(100)], [])).toEqual([{ ...at(100), verdict: 'unseen' }]);
  });

  it('시간이 겹치는 후보의 판단을 이어받는다', () => {
    const before = [judged(at(100), 'picked', 1), judged(at(500), 'dropped', 2)];
    expect(carryVerdicts([at(510), at(100)], before)).toEqual([
      { ...at(510), verdict: 'dropped', id: 2 },
      { ...at(100), verdict: 'picked', id: 1 },
    ]);
  });

  it('사람이 고친 시작과 끝, 저장한 짤의 수도 이어받는다', () => {
    const old = { ...judged(at(100), 'picked', 1), scene: at(98, 95, 99), memeCount: 2 };
    expect(carryVerdicts([at(110)], [old])).toEqual([
      { ...at(110), verdict: 'picked', id: 1, scene: old.scene, memeCount: 2 },
    ]);
  });

  it('겹치는 후보가 둘이면 튄 시각이 가까운 하나만 이어받는다', () => {
    const wide = at(100, 80, 180);
    const next = at(170, 90, 190);
    expect(carryVerdicts([next, wide], [judged(wide, 'picked', 1)])).toEqual([
      { ...next, verdict: 'unseen' },
      { ...wide, verdict: 'picked', id: 1 },
    ]);
  });

  it('새로 뽑히지 않아도 판단한 후보는 뒤에 남긴다', () => {
    const before = [judged(at(100), 'picked', 1), judged(at(105, 60, 130), 'dropped', 2)];
    expect(carryVerdicts([at(900), at(100)], before)).toEqual([
      { ...at(900), verdict: 'unseen' },
      { ...at(100), verdict: 'picked', id: 1 },
      before[1],
    ]);
  });

  it('말로 찾은 장면은 새로 뽑은 후보와 겹쳐도 합치지 않고 뒤에 남긴다', () => {
    const speech = { ...judged(at(105), 'picked', 1), reasons: [] };
    expect(carryVerdicts([at(100)], [speech])).toEqual([{ ...at(100), verdict: 'unseen' }, speech]);
  });

  it('목소리로 찾은 장면도 채팅에서 뽑은 후보와 합치지 않고 뒤에 남긴다', () => {
    const reasons = [{ reaction: 'voice' as const, louderDb: 9, atMs: 105 * SEC }];
    const voice = { ...judged(at(105), 'picked', 1), reasons };
    expect(carryVerdicts([at(100)], [voice])).toEqual([{ ...at(100), verdict: 'unseen' }, voice]);
  });

  it('바로 붙어 있기만 한 구간은 겹친 것이 아니다', () => {
    const old = judged(at(100, 80, 120), 'picked', 1);
    expect(carryVerdicts([at(140, 120, 160)], [old])).toEqual([
      { ...at(140, 120, 160), verdict: 'unseen' },
      old,
    ]);
  });
});
