import { describe, expect, it } from 'vitest';
import {
  covers,
  holds,
  isSameLength,
  offsetFor,
  reachOf,
  spanInFile,
  toFileMs,
  toReplayMs,
} from '@/core/source';
import { MIN, SEC } from '../support/chat';

const file = { offsetMs: 0, durationMs: 60 * MIN };

describe('영상 파일의 시각', () => {
  it('다시보기가 시작하는 순간이 파일의 어디인지만큼 어긋난다', () => {
    const early = { ...file, offsetMs: 3 * MIN };
    expect(toFileMs(early, 10 * MIN)).toBe(13 * MIN);
    expect(toReplayMs(early, 13 * MIN)).toBe(10 * MIN);
  });

  it('그 시각이 파일에 있는지 안다', () => {
    const late = { offsetMs: -3 * MIN, durationMs: 10 * MIN };
    const inFile = (atMs: number) => covers(late, atMs);
    expect([2.9, 3, 12.9, 13].map((minute) => inFile(minute * MIN))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('장면이 파일 안에 모두 있는지 안다', () => {
    const late = { offsetMs: -3 * MIN, durationMs: 10 * MIN };
    expect(holds(late, { startMs: 3 * MIN, endMs: 13 * MIN })).toBe(true);
    expect(holds(late, { startMs: 2 * MIN, endMs: 4 * MIN })).toBe(false);
    expect(holds(late, { startMs: 12 * MIN, endMs: 14 * MIN })).toBe(false);
  });

  it('파일이 방송보다 조금 짧아도 맨 끝 장면을 쓸 수 있다', () => {
    const last = { startMs: 59 * MIN, endMs: 60 * MIN };
    expect(holds({ offsetMs: 0, durationMs: 60 * MIN - 1 * SEC }, last)).toBe(true);
    expect(holds({ offsetMs: 0, durationMs: 60 * MIN - 4 * SEC }, last)).toBe(false);
  });

  it('장면이 파일의 어디인지 안다. 파일이 조금 일찍 끝나면 있는 데까지다', () => {
    const early = { offsetMs: 3 * MIN, durationMs: 60 * MIN };
    const inFile = (startMs: number, endMs: number) => spanInFile(early, { startMs, endMs });
    expect(inFile(1 * MIN, 2 * MIN)).toEqual({ startMs: 4 * MIN, endMs: 5 * MIN });
    expect(inFile(56 * MIN, 57 * MIN + 2 * SEC)).toEqual({ startMs: 59 * MIN, endMs: 60 * MIN });
  });

  it('방송에서 파일로 쓸 수 있는 범위를 안다. 파일이 없으면 방송 전체다', () => {
    expect(reachOf(60 * MIN, undefined)).toEqual({ startMs: 0, endMs: 60 * MIN });
    expect(reachOf(60 * MIN, { offsetMs: -3 * MIN, durationMs: 10 * MIN })).toEqual({
      startMs: 3 * MIN,
      endMs: 13 * MIN,
    });
    expect(reachOf(60 * MIN, { offsetMs: 3 * MIN, durationMs: 90 * MIN })).toEqual({
      startMs: 0,
      endMs: 60 * MIN,
    });
  });

  it('옮긴 파일을 다시 연결하면 맞춰 둔 시작을 그대로 쓴다', () => {
    const moved = { offsetMs: 5_500, durationMs: 60 * MIN };
    expect(offsetFor(60 * MIN + 100, moved)).toBe(5_500);
    expect(offsetFor(30 * MIN, moved)).toBe(0);
    expect(offsetFor(60 * MIN, undefined)).toBe(0);
  });

  it('방송과 길이가 3초 안으로 같으면 다시보기를 그대로 받은 파일로 본다', () => {
    expect(isSameLength(file, 60 * MIN + 3 * SEC)).toBe(true);
    expect(isSameLength(file, 60 * MIN - 4 * SEC)).toBe(false);
  });
});
