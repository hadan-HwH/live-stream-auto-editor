import { describe, expect, it } from 'vitest';
import {
  areaBox,
  cellsOf,
  coverAt,
  EFFECTS,
  FIRST_AREA,
  movedArea,
  resizedArea,
  sigmaOf,
  sizedArea,
  type EffectKind,
} from '@/core/effect';
import { patternOf } from '@/core/pattern';
import { effect } from '../support/board';

const stage = { width: 1_080, height: 1_920 };

describe('효과의 정도', () => {
  it('흐린 정도는 정한 만큼 세지고, 화면이 작으면 그만큼 작아진다', () => {
    const at = (amount: number, size = stage) => sigmaOf(effect(1, 'blur', 0, 1, { amount }), size);
    expect(at(1)).toBe(60);
    expect(at(0.5)).toBeGreaterThan(at(0.25) * 2);
    expect(at(0.5, { width: 540, height: 960 })).toBeCloseTo(at(0.5) / 2);
  });

  it('모자이크는 미리보기와 뽑을 때의 칸 수가 같다', () => {
    const cells = (size: typeof stage, more = {}) =>
      cellsOf(effect(1, 'mosaic', 0, 1, { amount: 0.5, ...more }), size);
    expect(cells(stage)).toEqual(cells({ width: 406, height: 722 }));
    expect(cells(stage).columns).toBeGreaterThan(8);
    const area = { x: 0.1, y: 0.1, width: 0.2, height: 0.1 };
    expect(cells(stage, { area }).columns).toBeLessThan(6);
    expect(cells(stage, { amount: 0.1 }).columns).toBeGreaterThan(cells(stage).columns);
  });

  it('페이드아웃은 서서히 진해지고, 페이드인과 번쩍은 서서히 옅어진다', () => {
    const at = (kind: EffectKind, atMs: number, amount = 1) =>
      coverAt(effect(1, kind, 1, 3, { amount }), atMs);
    expect([1_000, 2_000, 2_900].map((ms) => at('fadeOut', ms))).toEqual([0, 0.5, 0.95]);
    expect([1_000, 2_000].map((ms) => at('fadeIn', ms))).toEqual([1, 0.5]);
    expect(at('flash', 1_500, 0.8)).toBeCloseTo(0.6);
    expect([1_000, 2_900].map((ms) => at('dim', ms, 0.4))).toEqual([0.4, 0.4]);
  });

  it('효과마다 이름과 처음 정도가 있다', () => {
    expect(new Set(EFFECTS.map((e) => e.label)).size).toBe(EFFECTS.length);
    for (const { amount } of EFFECTS) expect(amount > 0 && amount <= 1).toBe(true);
  });
});

describe('씌울 곳', () => {
  it('정하지 않으면 화면 전체다. 픽셀에 맞추고, 뽑을 때는 짝수에 맞춘다', () => {
    expect(areaBox(undefined, stage)).toEqual({ left: 0, top: 0, ...stage });
    const area = { x: 0.1012, y: 0.2, width: 0.3339, height: 0.1 };
    expect(areaBox(area, stage)).toEqual({ left: 109, top: 384, width: 361, height: 192 });
    expect(areaBox(area, stage, 2)).toEqual({ left: 110, top: 384, width: 360, height: 192 });
  });

  it('끌어도 화면 밖으로 나가지 않는다', () => {
    const area = { x: 0.6, y: 0.1, width: 0.3, height: 0.2 };
    expect(movedArea(area, 0.05, 0.1)).toEqual({ ...area, x: 0.65, y: 0.2 });
    expect(movedArea(area, 5, -5)).toEqual({ ...area, x: 0.7, y: 0 });
  });

  it('모서리를 끌면 맞은편은 그대로다. 너무 작아지지 않는다', () => {
    const area = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    expect(resizedArea(area, 'se', 0.1, 0.2)).toEqual({ ...area, width: 0.5, height: 0.6 });
    expect(resizedArea(area, 'nw', 0.1, 0.1)).toEqual({ x: 0.3, y: 0.3, width: 0.3, height: 0.3 });
    expect(resizedArea(area, 'ne', 9, -9)).toEqual({ x: 0.2, y: 0, width: 0.8, height: 0.6 });
    expect(resizedArea(area, 'sw', 9, -9)).toEqual({ x: 0.56, y: 0.2, width: 0.04, height: 0.04 });
  });

  it('막대로 크기를 바꾸면 가운데는 그대로다. 화면 밖으로 나가면 안으로 민다', () => {
    const area = { x: 0.2, y: 0.1, width: 0.4, height: 0.2 };
    expect(sizedArea(area, { width: 0.2 })).toEqual({ ...area, x: 0.3, width: 0.2 });
    expect(sizedArea(area, { height: 0.6 })).toEqual({ ...area, y: 0, height: 0.6 });
    expect(sizedArea(area, { width: 1, height: 0 })).toEqual({
      ...{ x: 0, y: 0.18, width: 1, height: 0.04 },
    });
  });

  it('처음 자리는 화면 안에 있다', () => {
    expect(movedArea(FIRST_AREA, 0, 0)).toEqual(FIRST_AREA);
  });
});

describe('무늬', () => {
  const size = { width: 90, height: 160 };
  const at = (kind: 'edges' | 'lines', turn: number) => {
    const picture = patternOf(kind, size, turn);
    return (x: number, y: number) => picture[(y * size.width + x) * 4 + 3]!;
  };

  it('가장자리 어둡게는 가운데가 비고 모서리로 갈수록 진하다', () => {
    const alpha = at('edges', 0);
    expect(alpha(45, 80)).toBe(0);
    expect(alpha(0, 0)).toBeGreaterThan(240);
    expect(alpha(0, 0)).toBeGreaterThan(alpha(0, 80));
    expect(alpha(0, 80)).toBeGreaterThan(0);
    // 네 모서리가 똑같다.
    expect(alpha(89, 159)).toBe(alpha(0, 0));
  });

  it('집중선은 가운데가 비고 가장자리에 줄이 있다. 차례마다 모양이 다르고, 다시 그려도 같다', () => {
    const alpha = at('lines', 0);
    expect(alpha(45, 80)).toBe(0);
    const edge = Array.from({ length: 160 }, (_, y) => alpha(0, y));
    expect(Math.max(...edge)).toBe(255);
    expect(Math.min(...edge)).toBe(0);
    expect(patternOf('lines', size, 0)).toEqual(patternOf('lines', size, 0));
    expect(patternOf('lines', size, 1)).not.toEqual(patternOf('lines', size, 0));
  });
});
