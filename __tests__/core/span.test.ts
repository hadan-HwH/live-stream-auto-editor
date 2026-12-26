import { describe, expect, it } from 'vitest';
import { ticksIn, viewAround, withEnd, withStart } from '@/core/span';
import { MIN, SEC } from '../support/chat';

const HOUR = 60 * MIN;
const scene = { startMs: 100 * SEC, endMs: 140 * SEC };

describe('장면의 시작과 끝 옮기기', () => {
  it('옮긴 시각은 정수 밀리초다', () => {
    expect(withStart(scene, 110_000.4, HOUR)).toEqual({ startMs: 110_000, endMs: 140_000 });
    expect(withEnd(scene, 150_000.6, HOUR)).toEqual({ startMs: 100_000, endMs: 150_001 });
  });

  it('시작이 끝을 넘어가면 끝을 0.5초 뒤로 밀어낸다', () => {
    expect(withStart(scene, 200 * SEC, HOUR)).toEqual({ startMs: 200_000, endMs: 200_500 });
  });

  it('끝이 시작보다 앞으로 오면 시작을 0.5초 앞으로 당긴다', () => {
    expect(withEnd(scene, 50 * SEC, HOUR)).toEqual({ startMs: 49_500, endMs: 50_000 });
  });

  it('방송 밖으로 나가지 않는다', () => {
    expect(withStart(scene, -5 * SEC, HOUR).startMs).toBe(0);
    expect(withEnd(scene, 2 * HOUR, HOUR).endMs).toBe(HOUR);
    expect(withStart(scene, 2 * HOUR, HOUR)).toEqual({ startMs: HOUR - 500, endMs: HOUR });
    expect(withEnd(scene, -5 * SEC, HOUR)).toEqual({ startMs: 0, endMs: 500 });
  });
});

describe('막대에 보여 줄 범위', () => {
  const candidate = scene;

  it('후보 앞뒤로 40초를 더 보여준다', () => {
    expect(viewAround(candidate, scene, HOUR)).toEqual({ startMs: 60_000, endMs: 180_000 });
  });

  it('장면이 그보다 길면 장면 앞뒤 10초까지 보여준다', () => {
    const long = { startMs: 20 * SEC, endMs: 300 * SEC };
    expect(viewAround(candidate, long, HOUR)).toEqual({ startMs: 10_000, endMs: 310_000 });
  });

  it('방송 밖은 보여주지 않는다', () => {
    const view = viewAround(candidate, { startMs: 0, endMs: 150 * SEC }, 155 * SEC);
    expect(view).toEqual({ startMs: 0, endMs: 155_000 });
  });
});

describe('막대의 눈금', () => {
  const ticks = (startSec: number, endSec: number) =>
    ticksIn({ startMs: startSec * SEC, endMs: endSec * SEC }).map((ms) => ms / SEC);

  it('10초, 30초처럼 읽기 쉬운 시각에 놓는다', () => {
    expect(ticks(1_143, 1_263)).toEqual([
      1_150, 1_160, 1_170, 1_180, 1_190, 1_200, 1_210, 1_220, 1_230, 1_240, 1_250, 1_260,
    ]);
    expect(ticks(0, 300)).toEqual([0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  });

  it('보이는 범위가 길어도 열세 개를 넘지 않는다', () => {
    for (const length of [10, 65, 121, 700, 5_000, 40_000]) {
      expect(ticks(7, 7 + length).length).toBeLessThanOrEqual(13);
      expect(ticks(7, 7 + length).length).toBeGreaterThan(2);
    }
  });
});
