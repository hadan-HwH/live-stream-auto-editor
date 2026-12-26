import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE, entranceAt, momentsOf, statesOf } from '@/core/text';
import { text } from '../support/board';

const lit = { ...DEFAULT_STYLE, highlight: '#ffff00' };

describe('글자', () => {
  it('말하는 낱말을 차례로 강조한다. 글을 고쳐 낱말 수가 달라지면 고르게 나눈다', () => {
    const block = text(1, 1, 3, { text: '이걸 이긴다고', beats: [100, 1_500], style: lit });
    expect(statesOf(block)).toEqual([
      { startMs: 1_000, endMs: 2_500, lit: 0 },
      { startMs: 2_500, endMs: 3_000, lit: 1 },
    ]);
    const changed = statesOf({ ...block, text: '이걸 또 이겨 와' });
    expect(changed.map((s) => s.startMs)).toEqual([1_000, 1_500, 2_000, 2_500]);
    expect(statesOf({ ...block, style: DEFAULT_STYLE })).toHaveLength(1);
  });

  it('나타날 때와 사라질 때만 모습이 달라진다', () => {
    const block = text(1, 0, 2, { style: { ...DEFAULT_STYLE, entrance: 'pop' } });
    expect(entranceAt(block, 0)).toMatchObject({ opacity: 0 });
    expect(entranceAt(block, 0).scale).toBeLessThan(1);
    expect(entranceAt(block, 1_000)).toEqual({ opacity: 1, scale: 1, dy: 0 });
    expect(entranceAt(block, 1_900).opacity).toBeCloseTo(0.5);
    expect(entranceAt(text(1, 0, 2), 0)).toEqual({ opacity: 1, scale: 1, dy: 0 });
  });

  it('그림이 바뀌는 순간마다 나눈다. 글자가 없는 동안과 편집본 밖은 뺀다', () => {
    const texts = [text(1, 1, 3), text(2, 2, 9)];
    expect(momentsOf(texts, 5_000)).toEqual([
      { startMs: 1_000, endMs: 2_000 },
      { startMs: 2_000, endMs: 3_000 },
      { startMs: 3_000, endMs: 5_000 },
    ]);
    const popping = text(1, 0, 2, { style: { ...DEFAULT_STYLE, entrance: 'fade' } });
    expect(momentsOf([popping], 5_000).length).toBeGreaterThan(10);
    // 글자와 함께 그릴 다른 것이 바뀔 때도 나눈다.
    const others = [
      { startMs: 0, endMs: 500 },
      { startMs: 1_500, endMs: 3_000 },
    ];
    expect(momentsOf([text(1, 1, 2)], 5_000, others)).toEqual([
      { startMs: 0, endMs: 500 },
      { startMs: 1_000, endMs: 1_500 },
      { startMs: 1_500, endMs: 2_000 },
      { startMs: 2_000, endMs: 3_000 },
    ]);
  });
});
