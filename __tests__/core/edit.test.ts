import { describe, expect, it } from 'vitest';
import {
  canTrimTo,
  CENTER,
  emptyBoard,
  layoutLike,
  gapAfter,
  hasScene,
  insertClips,
  isSameVideo,
  moveClip,
  reframe,
  removeClip,
  spreadFraming,
  splitClip,
  trimClip,
  type Clip,
  type NewClip,
} from '@/core/edit';
import { SEC } from '../support/chat';

const scene = (id: number, startS: number, endS: number, broadcastId = 1): Clip => ({
  id,
  kind: 'scene',
  broadcastId,
  startMs: startS * SEC,
  endMs: endS * SEC,
  framing: CENTER,
});
const meme = (id: number, memeId: number, endS: number): Clip => ({
  id,
  kind: 'meme',
  memeId,
  startMs: 0,
  endMs: endS * SEC,
  framing: CENTER,
});
const clips = [scene(1, 10, 20), meme(2, 7, 3), scene(3, 50, 90)];
const ids = (list: Clip[]) => list.map((c) => c.id);
const spans = (list: Clip[]) => list.map((c) => [c.startMs / SEC, c.endMs / SEC]);

describe('넣고 빼고 옮기기', () => {
  it('고른 자리에 끼우고, 편집본 안에서 겹치지 않는 번호를 매긴다', () => {
    const { id: _, ...added } = meme(0, 8, 2);
    const next = insertClips(clips, 1, [added, added]);
    expect(ids(next)).toEqual([1, 4, 5, 2, 3]);
    expect(next[1]).toEqual({ ...added, id: 4 });
    expect(ids(insertClips([], 0, [added]))).toEqual([1]);
  });

  it('클립을 다른 클립 사이로 옮긴다', () => {
    expect(ids(moveClip(clips, 1, 2))).toEqual([2, 1, 3]);
    expect(ids(moveClip(clips, 1, 3))).toEqual([2, 3, 1]);
    expect(ids(moveClip(clips, 3, 0))).toEqual([3, 1, 2]);
  });

  it('제자리에 놓으면 아무것도 바뀌지 않는다', () => {
    expect(moveClip(clips, 2, 1)).toBe(clips);
    expect(moveClip(clips, 2, 2)).toBe(clips);
  });

  it('클립을 뺀다', () => {
    expect(ids(removeClip(clips, 2))).toEqual([1, 3]);
    expect(removeClip(clips, 99)).toBe(clips);
  });

  it('새 클립은 보고 있는 클립 바로 뒤에 들어간다. 보는 것이 없으면 맨 뒤다', () => {
    expect(gapAfter(clips, 1)).toBe(1);
    expect(gapAfter(clips, 3)).toBe(3);
    expect(gapAfter(clips, undefined)).toBe(3);
    expect(gapAfter([], undefined)).toBe(0);
  });

  it('장면을 이미 넣었는지 안다. 조금이라도 겹치면 넣은 것이다', () => {
    const isIn = (broadcastId: number, startS: number, endS: number) =>
      hasScene(clips, broadcastId, { startMs: startS * SEC, endMs: endS * SEC });
    expect(isIn(1, 15, 40)).toBe(true);
    expect(isIn(1, 20, 50)).toBe(false);
    expect(isIn(2, 15, 40)).toBe(false);
    expect(isIn(1, 0, 3)).toBe(false);
  });
});

describe('나누기', () => {
  it('보고 있는 곳에서 둘로 나눈다. 나눈 시각은 뒤 클립에 들어간다', () => {
    const next = splitClip(clips, 3, 60 * SEC);
    expect(ids(next)).toEqual([1, 2, 3, 4]);
    expect(spans(next).slice(2)).toEqual([
      [50, 60],
      [60, 90],
    ]);
    expect(next[3]).toMatchObject({ kind: 'scene', broadcastId: 1, framing: CENTER });
  });

  it('한쪽이 0.2초보다 짧아지면 나누지 않는다', () => {
    expect(splitClip(clips, 3, 50 * SEC + 199)).toBe(clips);
    expect(splitClip(clips, 3, 90 * SEC - 199)).toBe(clips);
    expect(splitClip(clips, 3, 50 * SEC + 200)).toHaveLength(4);
  });
});

describe('자르기', () => {
  const limits = { startMs: 0, endMs: 3_600 * SEC };

  it('시작과 끝을 늘리거나 줄인다', () => {
    expect(spans(trimClip(clips, 1, 'start', 5 * SEC, limits))[0]).toEqual([5, 20]);
    expect(spans(trimClip(clips, 1, 'end', 25 * SEC, limits))[0]).toEqual([10, 25]);
  });

  it('시각은 정수 밀리초다', () => {
    expect(trimClip(clips, 1, 'start', 5_000.6, limits)[0]?.startMs).toBe(5_001);
  });

  it('반대쪽 끝을 넘지 못하고 0.2초를 남긴다', () => {
    expect(trimClip(clips, 1, 'start', 30 * SEC, limits)[0]?.startMs).toBe(19_800);
    expect(trimClip(clips, 1, 'end', 0, limits)[0]?.endMs).toBe(10_200);
  });

  it('보고 있는 곳을 시작이나 끝으로 삼는다. 이미 그곳이거나 0.2초도 남지 않으면 안 된다', () => {
    const can = (edge: 'start' | 'end') =>
      [10_000, 10_199, 10_200, 15_000, 19_800, 19_801, 20_000].map((ms) =>
        canTrimTo(clips[0]!, edge, ms),
      );
    expect(can('start')).toEqual([false, true, true, true, true, false, false]);
    expect(can('end')).toEqual([false, false, true, true, true, true, false]);
  });

  it('쓸 수 있는 영상 밖으로 나가지 못한다', () => {
    expect(trimClip(clips, 2, 'end', 10 * SEC, { startMs: 0, endMs: 3_000 })).toBe(clips);
    expect(trimClip(clips, 1, 'start', -5 * SEC, limits)[0]?.startMs).toBe(0);
  });
});

describe('세로 화면', () => {
  const left = { fit: 'fill', x: 0 } as const;

  it('클립 하나의 세로 화면을 바꾼다', () => {
    const next = reframe(clips, 1, left);
    expect(next.map((c) => c.framing)).toEqual([left, CENTER, CENTER]);
    expect(reframe(next, 1, { ...left })).toBe(next);
  });

  it('같은 방송에서 온 장면에만 똑같이 맞춘다', () => {
    const mixed = [...reframe(clips, 1, left), scene(4, 0, 5, 2)];
    expect(spreadFraming(mixed, 1).map((c) => c.framing.x)).toEqual([0, 0.5, 0, 0.5]);
  });

  it('새로 넣는 장면은 같은 방송의 마지막 장면과 똑같이 맞춘다', () => {
    const { id: _, ...added } = scene(0, 0, 5) as Clip & { kind: 'scene' };
    const like = (list: Clip[], clip: NewClip) => layoutLike(list, clip).framing;
    expect(like(reframe(clips, 3, left), added)).toEqual(left);
    expect(like(reframe(clips, 3, left), { ...added, broadcastId: 2 })).toEqual(CENTER);
    expect(like([], added)).toEqual(CENTER);
  });
});

describe('뽑은 뒤에 고쳤는지', () => {
  const isSame = (a: Clip[], b: Clip[]) => isSameVideo(emptyBoard(a), emptyBoard(b));

  it('번호만 다르면 같은 영상이다', () => {
    const renumbered = clips.map((c) => ({ ...c, id: c.id + 10 }));
    expect(isSame(clips, renumbered)).toBe(true);
    expect(isSame([], [])).toBe(true);
  });

  it('순서, 길이, 남길 곳, 넣은 것이 하나라도 다르면 다른 영상이다', () => {
    const limits = { startMs: 0, endMs: 100 * SEC };
    const changed = [
      moveClip(clips, 1, 2),
      trimClip(clips, 1, 'end', 19 * SEC, limits),
      reframe(clips, 1, { fit: 'fill', x: 0.2 }),
      removeClip(clips, 3),
      insertClips(clips, 3, [meme(0, 7, 3)]),
      clips.with(1, meme(2, 8, 3)),
      clips.with(0, scene(1, 10, 20, 2)),
    ];
    expect(changed.map((other) => isSame(clips, other))).toEqual(changed.map(() => false));
  });
});
