import { describe, expect, it } from 'vitest';
import { FILTERS, matrixOf, type Tone } from '@/core/tone';

/** 색 하나(0~1)를 바꾼 값 */
const paint = (tone: Tone, [r, g, b]: [number, number, number]) => {
  const m = matrixOf(tone)!;
  return [0, 4, 8].map(
    (at) => Math.round((m[at]! * r + m[at + 1]! * g + m[at + 2]! * b + m[at + 3]!) * 1_000) / 1_000,
  );
};

describe('색 보정', () => {
  it('손대지 않았으면 계산할 것이 없다', () => {
    expect(matrixOf(undefined)).toBeNull();
    expect(matrixOf({})).toBeNull();
    expect(matrixOf({ brightness: 0, contrast: 0 })).toBeNull();
    expect(matrixOf({ filter: 'mono', amount: 0 })).toBeNull();
  });

  it('밝기, 대비, 채도, 색온도를 바꾼다', () => {
    expect(paint({ brightness: 1 }, [0.4, 0.4, 0.4])[0]).toBeGreaterThan(0.4);
    // 대비를 올려도 가운데 회색은 그대로다.
    expect(paint({ contrast: 1 }, [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
    expect(paint({ contrast: 1 }, [0.6, 0.6, 0.6])[0]).toBeGreaterThan(0.6);
    const [r, g, b] = paint({ saturation: -1 }, [0.9, 0.2, 0.1]);
    expect(r).toBeCloseTo(g!, 3);
    expect(g).toBeCloseTo(b!, 3);
    const warm = paint({ warmth: 1 }, [0.5, 0.5, 0.5]);
    expect(warm[0]).toBeGreaterThan(warm[2]!);
  });

  it('필터는 세기만큼만 섞인다', () => {
    const red: [number, number, number] = [1, 0, 0];
    const all = paint({ filter: 'mono' }, red);
    const half = paint({ filter: 'mono', amount: 0.5 }, red);
    expect(all[0]).toBeCloseTo(all[1]!, 3);
    expect(half[0]).toBeCloseTo((1 + all[0]!) / 2, 2);
    expect(half[1]).toBeCloseTo(all[1]! / 2, 2);
  });

  it('필터마다 이름이 있고 모두 색을 바꾼다', () => {
    for (const { name, label } of FILTERS) {
      expect(label).toBeTruthy();
      expect(matrixOf({ filter: name })).not.toBeNull();
    }
  });
});
