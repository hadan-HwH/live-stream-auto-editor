import { describe, expect, it } from 'vitest';
import { CENTER, type Clip } from '@/core/edit';
import {
  editMsOf,
  filmstrip,
  gapAt,
  headAfter,
  headAt,
  lanesOf,
  layOut,
  nextHead,
  pixelsPerSecond,
  playFrom,
  snap,
  totalMs,
} from '@/core/timeline';
import { SEC } from '../support/chat';

const clip = (id: number, startS: number, endS: number): Clip => ({
  id,
  kind: 'scene',
  broadcastId: 1,
  startMs: startS * SEC,
  endMs: endS * SEC,
  framing: CENTER,
});
/** 편집본에서 0~10초, 10~13초, 13~53초를 차지한다 */
const clips = [clip(1, 100, 110), clip(2, 0, 3), clip(3, 50, 90)];

describe('클립을 차례로 놓기', () => {
  it('앞 클립이 끝나는 곳에서 다음 클립이 시작한다', () => {
    expect(layOut(clips).map(({ fromMs, toMs }) => [fromMs, toMs])).toEqual([
      [0, 10_000],
      [10_000, 13_000],
      [13_000, 53_000],
    ]);
    expect(totalMs(clips)).toBe(53_000);
    expect(totalMs([])).toBe(0);
  });
});

describe('빠르기', () => {
  const fast = [{ ...clips[0]!, speed: 2 }, clips[1]!, { ...clips[2]!, speed: 0.5 }];

  it('두 배 빠르면 타임라인에서 절반을, 절반으로 느리면 두 배를 차지한다', () => {
    expect(layOut(fast).map(({ fromMs, toMs }) => [fromMs, toMs])).toEqual([
      [0, 5_000],
      [5_000, 8_000],
      [8_000, 88_000],
    ]);
    expect(totalMs(fast)).toBe(88_000);
  });

  it('재생 위치도 빠르기에 맞춰 바뀐다', () => {
    expect(headAt(fast, 4_000)).toEqual({ clipId: 1, atMs: 108_000 });
    expect(editMsOf(fast, { clipId: 1, atMs: 108_000 })).toBe(4_000);
    expect(headAt(fast, 10_000)).toEqual({ clipId: 3, atMs: 51_000 });
  });
});

describe('여러 줄로 놓기', () => {
  it('겹치는 것만 위로 올린다', () => {
    const spans = [
      [0, 5],
      [3, 8],
      [5, 6],
      [4, 9],
    ].map(([startMs, endMs]) => ({ startMs: startMs!, endMs: endMs! }));
    expect(lanesOf(spans)).toEqual([0, 1, 0, 2]);
  });
});

describe('자석', () => {
  it('가까운 곳에 붙고, 멀면 그대로 둔다. 시작과 끝 가운데 더 가까운 쪽이 붙는다', () => {
    const points = [0, 10_000, 13_000];
    expect(snap([9_900], points, 200)).toEqual({ byMs: 100, atMs: 10_000 });
    expect(snap([9_700], points, 200)).toEqual({ byMs: 0, atMs: null });
    expect(snap([8_000, 13_050], points, 200)).toEqual({ byMs: -50, atMs: 13_000 });
  });
});

describe('재생 위치', () => {
  it('편집본의 시각과 클립의 시각을 서로 바꾼다', () => {
    expect(headAt(clips, 12_000)).toEqual({ clipId: 2, atMs: 2_000 });
    expect(editMsOf(clips, { clipId: 2, atMs: 2_000 })).toBe(12_000);
  });

  it('클립이 바뀌는 시각은 뒤 클립에 속한다', () => {
    expect(headAt(clips, 10_000)).toEqual({ clipId: 2, atMs: 0 });
  });

  it('편집본 밖의 시각은 양쪽 끝으로 본다', () => {
    expect(headAt(clips, -5)).toEqual({ clipId: 1, atMs: 100_000 });
    expect(headAt(clips, 99_000)).toEqual({ clipId: 3, atMs: 90_000 });
    expect(headAt([], 0)).toBeNull();
  });
});

describe('이어서 재생하기', () => {
  it('클립이 끝나면 다음 클립의 처음으로 간다', () => {
    expect(nextHead(clips, 1)).toEqual({ clipId: 2, atMs: 0 });
    expect(nextHead(clips, 3)).toBeNull();
  });

  it('보던 곳부터 재생한다. 클립의 끝에 서 있으면 다음 클립부터다', () => {
    const middle = { clipId: 1, atMs: 105_000 };
    expect(playFrom(clips, middle)).toBe(middle);
    expect(playFrom(clips, { clipId: 1, atMs: 110_000 })).toEqual({ clipId: 2, atMs: 0 });
  });

  it('편집본이 끝난 곳에서 재생하면 처음부터 다시 본다', () => {
    expect(playFrom(clips, { clipId: 3, atMs: 90_000 })).toEqual({ clipId: 1, atMs: 100_000 });
    expect(playFrom([], null)).toBeNull();
  });
});

describe('편집한 뒤의 재생 위치', () => {
  const head = { clipId: 2, atMs: 2_000 };

  it('다른 클립을 옮기거나 빼도 보던 곳이 그대로다', () => {
    expect(headAfter(clips, [clips[1]!, clips[0]!], head)).toEqual(head);
  });

  it('보던 곳이 잘려 나갔으면 남은 끝으로 간다', () => {
    const cut = [clips[0]!, { ...clips[1]!, endMs: 1_500 }, clips[2]!];
    expect(headAfter(clips, cut, head)).toEqual({ clipId: 2, atMs: 1_500 });
  });

  it('보던 클립을 빼면 그 자리에 온 클립의 처음으로 간다', () => {
    expect(headAfter(clips, [clips[0]!, clips[2]!], head)).toEqual({ clipId: 3, atMs: 50_000 });
  });

  it('마지막 클립을 빼면 그 앞 클립의 끝으로 간다', () => {
    const last = { clipId: 3, atMs: 60_000 };
    expect(headAfter(clips, clips.slice(0, 2), last)).toEqual({ clipId: 2, atMs: 3_000 });
  });

  it('비어 있던 편집본에 넣으면 처음부터 본다. 모두 빼면 볼 곳이 없다', () => {
    expect(headAfter([], clips, null)).toEqual({ clipId: 1, atMs: 100_000 });
    expect(headAfter(clips, [], head)).toBeNull();
  });
});

describe('끌어다 놓을 자리', () => {
  it('클립 가운데를 넘으면 그 뒤에 끼운다', () => {
    expect([0, 4_999, 5_001, 11_600, 40_000].map((ms) => gapAt(clips, ms))).toEqual([
      0, 0, 1, 2, 3,
    ]);
    expect(gapAt([], 0)).toBe(0);
  });
});

describe('타임라인 크기', () => {
  it('편집본이 화면에 들어가고, 오른쪽에 클립을 늘릴 자리가 남는다', () => {
    expect(pixelsPerSecond(60_000, 1_200)).toBeCloseTo(18);
  });

  it('짧은 편집본을 너무 크게 늘리거나, 긴 편집본을 잡을 수 없게 줄이지 않는다', () => {
    expect(pixelsPerSecond(1_000, 1_200)).toBe(100);
    expect(pixelsPerSecond(3_600_000, 1_200)).toBe(8);
    expect(pixelsPerSecond(0, 1_200)).toBe(100);
  });
});

describe('클립에 이어 붙이는 그림', () => {
  /** 1초에 20픽셀 */
  const film = (startMs: number, endMs: number, headMs = startMs) =>
    filmstrip({ startMs, endMs }, 0.02, headMs);

  it('클립을 빈틈없이 덮고, 첫 그림은 클립의 첫 장면이다', () => {
    expect(film(10_500, 18_000)).toEqual([
      { startMs: 8_000, endMs: 12_000, atMs: 10_500 },
      { startMs: 12_000, endMs: 16_000, atMs: 12_000 },
      { startMs: 16_000, endMs: 20_000, atMs: 16_000 },
    ]);
  });

  it('클립을 잘라도 이미 꺼낸 그림을 그대로 쓴다', () => {
    const before = film(10_500, 30_000).map((p) => p.atMs);
    const after = film(13_000, 25_000).map((p) => p.atMs);
    expect(after.filter((ms) => !before.includes(ms))).toEqual([13_000]);
  });

  it('손잡이를 끄는 동안에는 그림을 새로 꺼내지 않는다', () => {
    expect(film(10_900, 18_000, 10_500).map((p) => p.atMs)).toEqual([10_500, 12_000, 16_000]);
    expect(film(7_000, 18_000, 10_500).map((p) => p.atMs)).toEqual([4_000, 10_500, 12_000, 16_000]);
  });

  it('어떤 크기에서도 그림 하나가 너무 좁거나 넓지 않다', () => {
    for (let perSecond = 8; perSecond <= 100; perSecond++) {
      const [picture] = filmstrip({ startMs: 0, endMs: 60_000 }, perSecond / 1_000, 0);
      const width = ((picture!.endMs - picture!.startMs) * perSecond) / 1_000;
      expect(width).toBeGreaterThanOrEqual(40);
      expect(width).toBeLessThanOrEqual(82);
    }
  });
});
