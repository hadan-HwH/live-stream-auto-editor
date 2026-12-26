import { describe, expect, it } from 'vitest';
import { highestPerColumn } from '@/core/graph';

describe('highestPerColumn', () => {
  it('좁은 화면에 줄여 그려도 튄 곳이 사라지지 않게 가장 큰 값을 남긴다', () => {
    expect(highestPerColumn([0, 1, 9, 0, 0, 2, 0, 3], 4)).toEqual([1, 9, 2, 3]);
  });

  it('값보다 화면이 넓으면 같은 값을 이어 쓴다', () => {
    expect(highestPerColumn([1, 5], 4)).toEqual([1, 1, 5, 5]);
  });

  it('나누어떨어지지 않아도 빠뜨리는 값이 없다', () => {
    const values = Array.from({ length: 100 }, (_, i) => (i === 66 ? 7 : 0));
    expect(Math.max(...highestPerColumn(values, 33))).toBe(7);
  });

  it('값이 없으면 0으로 채운다', () => {
    expect(highestPerColumn([], 3)).toEqual([0, 0, 0]);
  });
});
