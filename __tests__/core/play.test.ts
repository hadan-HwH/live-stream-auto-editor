import { describe, expect, it } from 'vitest';
import { alphaAt, comingUp, followTo, playingAt, warmUp } from '@/core/play';
import { at, board, scene } from '../support/board';

const look = (on: ReturnType<typeof board>, ms: number) =>
  playingAt(on, ms).map((p) => [p.layer, p.key, p.atMs, p.gain]);

describe('그 시각에 틀 것', () => {
  it('이어진 화면, 얹은 화면, 소리를 함께 튼다', () => {
    const on = board({
      clips: [scene(1, 10, 12), scene(2, 50, 54, { speed: 2 })],
      over: [at(scene(3, 0, 5), 2)],
      sounds: [at(scene(4, 0, 5, { volume: 0.5 }), 3)],
    });
    expect(look(on, 1_000)).toEqual([['main', 1, 11_000, 1]]);
    expect(look(on, 3_000)).toEqual([
      ['main', 2, 52_000, 1],
      ['over', 3, 1_000, 1],
      ['sounds', 4, 0, 0.5],
    ]);
    // 편집본의 끝에서는 마지막 화면을 보여준다. 얹은 것은 편집본보다 길 수 없다.
    expect(look(on, 4_000)[0]).toEqual(['main', 2, 53_999, 1]);
    expect(playingAt(board({}), 0)).toEqual([]);
  });

  it('나눈 클립은 한 재생기로 이어서 튼다. 전환을 넣으면 두 재생기가 필요하다', () => {
    const cut = [scene(1, 10, 12), scene(2, 12, 14)];
    expect(look(board({ clips: cut }), 3_000)).toEqual([['main', 1, 13_000, 1]]);
    const [first, second] = cut;
    const blended = { ...second!, transition: { kind: 'fade', ms: 500 } as const };
    const on = board({ clips: [first!, blended] });
    // 앞 클립의 소리는 바로 끊기고 화면만 이어진다.
    expect(look(on, 2_200)).toEqual([
      ['tail', 1, 12_200, 0],
      ['main', 2, 12_200, 1],
    ]);
    expect(look(on, 2_500)).toHaveLength(1);
  });

  it('소리가 커지고 작아진다. 앱이 소리를 못 내는 빠르기면 조용하다', () => {
    const on = board({ clips: [scene(1, 0, 4, { fadeInMs: 1_000, fadeOutMs: 2_000 })] });
    expect(playingAt(on, 500)[0]!.gain).toBeCloseTo(0.5);
    expect(playingAt(on, 3_000)[0]!.gain).toBeCloseTo(0.5);
    expect(playingAt(board({ clips: [scene(1, 0, 40, { speed: 8 })] }), 0)[0]!.gain).toBe(0);
  });

  it('얹은 화면이 서서히 나타나고 사라진다. 비치게 한 것이면 그만큼까지만 진해진다', () => {
    const at = (more: object, ...times: number[]) =>
      times.map((ms) => alphaAt(scene(1, 0, 4, more), ms));
    const slow = { appearMs: 1_000, vanishMs: 2_000 };
    expect(at(slow, 0, 500, 1_000, 2_000, 3_000, 4_000)).toEqual([0, 0.5, 1, 1, 0.5, 0]);
    expect(at({ ...slow, opacity: 0.8 }, 500, 1_500)).toEqual([0.4, 0.8]);
    expect(at({ ...slow, speed: 2 }, 1_000)).toEqual([0.5]);
    expect(at({}, 0, 4_000)).toEqual([1, 1]);
  });

  it('덮은 곳에서는 원래 소리 대신 같은 크기의 삐 소리가 난다', () => {
    const covered = { volume: 0.5, speed: 2, bleeps: [{ startMs: 4_000, endMs: 6_000 }] };
    const on = board({ clips: [scene(1, 0, 10, covered)] });
    const heard = (ms: number) => playingAt(on, ms).map(({ gain, bleep }) => [gain, bleep]);
    expect([1_900, 2_000, 2_900, 3_000].flatMap(heard)).toEqual([
      [0.5, 0],
      [0, 0.5],
      [0, 0.5],
      [0.5, 0],
    ]);
  });

  it('곧 나올 것을 미리 알려준다', () => {
    const on = board({
      clips: [scene(1, 0, 2), scene(2, 2, 4), scene(3, 90, 92)],
      sounds: [at(scene(4, 5, 9), 1)],
    });
    expect(comingUp(on, 0, 1_500).map((p) => [p.key, p.atMs])).toEqual([[4, 5_000]]);
    expect(comingUp(on, 3_000, 1_500).map((p) => [p.key, p.atMs])).toEqual([[3, 90_000]]);
    // 아직 시작하지 않았으니 지난 시간은 0보다 작고, 소리는 나지 않는다.
    expect(comingUp(on, 0, 1_500)[0]).toMatchObject({ passedMs: -1_000, gain: 0 });
  });

  it('곧 나올 것은 조금 앞에서 기다리다가 먼저 돌아서, 시작하는 순간 딱 맞는다', () => {
    const [soon] = comingUp(board({ clips: [scene(1, 0, 2), scene(2, 30, 32)] }), 1_000, 1_500);
    const at = (passedMs: number, more = {}) =>
      warmUp({ ...soon!, passedMs }, { rate: 1, lagMs: 50, headMs: 30_000, ...more });
    // 0.2초 앞에서 기다린다. 틀고 나서 움직이기까지 걸리는 0.05초를 더해 0.25초 전에 튼다.
    expect(at(-1_000)).toEqual({ atMs: 29_800, isDue: false });
    expect(at(-251).isDue).toBe(false);
    expect(at(-250)).toEqual({ atMs: 29_800, isDue: true });
    // 두 배로 빨리 보면 편집본의 시간이 두 배로 간다.
    expect(at(-500, { rate: 2 })).toEqual({ atMs: 29_600, isDue: true });
    expect(at(-501, { rate: 2 }).isDue).toBe(false);
    // 원본의 맨 앞이면 있는 만큼만 앞에서 기다린다.
    expect(at(-130, { headMs: 80 })).toEqual({ atMs: 29_920, isDue: true });
    expect(at(-131, { headMs: 80 }).isDue).toBe(false);
  });

  it('빠르게 한 클립은 그만큼 더 앞에서 기다린다', () => {
    const clips = [scene(1, 0, 2), scene(2, 30, 34, { speed: 2 })];
    const [soon] = comingUp(board({ clips }), 1_900, 1_500);
    const { atMs, isDue } = warmUp(soon!, { rate: 1, lagMs: 50, headMs: 30_000 });
    expect([atMs, isDue]).toEqual([29_600, true]);
  });
});

it('고친 뒤에도 보던 장면을 본다', () => {
  const before = [scene(1, 0, 2), scene(2, 10, 12), scene(3, 20, 22)];
  expect(followTo(before, before.slice(1), 3_000)).toBe(1_000);
  // 보던 것을 뺐으면 그 자리에 온 클립의 처음이다.
  expect(followTo(before, [before[0]!, before[2]!], 3_000)).toBe(2_000);
  expect(followTo([], before, 0)).toBe(0);
});
