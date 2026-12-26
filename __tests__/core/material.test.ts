import { describe, expect, it } from 'vitest';
import type { EditBroadcast } from '@/core/api';
import { fileClip, memeClip, sceneClip, type MediaFile } from '@/core/edit';
import { blockersIn, fitToFiles, materialOf } from '@/core/material';
import type { MemeCard } from '@/core/meme';
import type { Source } from '@/core/source';
import { board, scene as placed, text } from '../support/board';
import { MIN, SEC } from '../support/chat';

const source: Source = {
  path: '/영상/젤리컵.mp4',
  offsetMs: 10 * SEC,
  firstMs: 500,
  durationMs: 30 * MIN,
  width: 1920,
  height: 1080,
  fps: 60,
  status: 'linked',
};
const broadcast = (id: number, title: string, linked?: Partial<Source>): EditBroadcast => ({
  id,
  title,
  channel: '새벽곰',
  durationMs: 60 * MIN,
  scenes: [],
  ...(linked && { source: { ...source, ...linked } }),
});
const meme = { id: 7, name: '이걸', startMs: 5 * MIN, endMs: 5 * MIN + 3 * SEC } as MemeCard;
const from = {
  broadcasts: [
    broadcast(1, '젤리컵', {}),
    broadcast(2, '솔로랭크'),
    broadcast(3, '옮긴 방송', { status: 'missing' }),
  ],
  memes: [meme, { ...meme, id: 8, name: '없어진 짤', missing: true }],
  files: [
    { id: 1, kind: 'sound', name: '신남.mp3', durationMs: MIN, firstMs: 0 },
    { id: 2, kind: 'image', name: '표정.png', durationMs: 0, firstMs: 0 },
  ] as MediaFile[],
};
const scene = (broadcastId: number, startMin: number) =>
  sceneClip(broadcastId, { startMs: startMin * MIN, endMs: startMin * MIN + 5 * SEC });

describe('클립이 쓰는 영상', () => {
  it('장면은 연결한 파일에 있는 만큼 늘릴 수 있다', () => {
    expect(materialOf(scene(1, 3), from)).toEqual({
      name: '젤리컵',
      limits: { startMs: 0, endMs: 30 * MIN - 10 * SEC },
      path: '/영상/젤리컵.mp4',
      offsetMs: 10 * SEC,
      firstMs: 500,
    });
  });

  it('짤은 저장한 길이만큼 늘릴 수 있다', () => {
    const clip = memeClip(meme);
    expect(clip).toMatchObject({ kind: 'meme', memeId: 7, startMs: 0, endMs: 3 * SEC });
    expect(materialOf(clip, from)).toEqual({
      name: '이걸',
      limits: { startMs: 0, endMs: 3 * SEC },
      offsetMs: 0,
      firstMs: 0,
    });
  });

  it('가져온 파일은 그 길이만큼, 그림과 멈춘 화면은 얼마든지 늘릴 수 있다', () => {
    const lengths = from.files.map((f) => {
      const { limits } = materialOf(fileClip(f), from);
      return limits.endMs - limits.startMs;
    });
    expect(lengths[0]).toBe(MIN);
    expect(lengths[1]).toBeGreaterThan(10 * MIN);
    // 멈춘 화면은 시작과 끝이 길이일 뿐이라, 보여 줄 시각만 파일에 있으면 된다.
    const still = { ...scene(1, 3), startMs: 40 * MIN, endMs: 41 * MIN, still: 5 * MIN };
    expect(materialOf(still, from).problem).toBeUndefined();
  });

  it('재생할 수 없으면 이유를 안다', () => {
    const problemOf = (clip: Parameters<typeof materialOf>[0]) => materialOf(clip, from).problem;
    expect(problemOf(scene(2, 3))).toBe('unlinked');
    expect(problemOf(scene(3, 3))).toBe('moved');
    expect(problemOf(scene(1, 40))).toBe('outside');
    expect(problemOf(memeClip({ ...meme, id: 8 }))).toBe('lost');
  });
});

describe('뽑지 못하게 막는 것', () => {
  it('클립이 여럿이어도 방송이나 짤마다 한 번만 알려준다', () => {
    const clips = [scene(1, 3), scene(2, 3), scene(2, 5), memeClip({ ...meme, id: 8 })];
    expect(blockersIn(clips, from)).toEqual([
      { problem: 'unlinked', name: '솔로랭크', broadcastId: 2 },
      { problem: 'lost', name: '없어진 짤' },
    ]);
  });

  it('모두 뽑을 수 있으면 비어 있다', () => {
    expect(blockersIn([scene(1, 3), memeClip(meme)], from)).toEqual([]);
  });
});

describe('방송보다 짧은 파일', () => {
  const source = {
    status: 'linked',
    path: 'a',
    offsetMs: 0,
    firstMs: 0,
    durationMs: 9_000,
    width: 1,
    height: 1,
    fps: 60,
  };
  const from = {
    broadcasts: [{ id: 1, title: '', channel: '', durationMs: 10_000, scenes: [], source }],
    ...{ memes: [], files: [] },
  } as never;

  it('파일이 있는 데까지만 남기고, 뒤의 글자도 따라 당긴다', () => {
    const on = board({ clips: [placed(1, 5, 10), placed(2, 0, 3)], texts: [text(5, 6, 7)] });
    const fitted = fitToFiles(on, from);
    expect(fitted.clips[0]).toMatchObject({ endMs: 9_000 });
    expect(fitted.texts[0]).toMatchObject({ startMs: 5_000, endMs: 6_000 });
    expect(fitToFiles(fitted, from)).toBe(fitted);
  });
});
