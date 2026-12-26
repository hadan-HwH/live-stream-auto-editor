import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CANVAS, CENTER } from '@/core/edit';
import { cellsOf } from '@/core/effect';
import { makeShort, type ShortJob } from '@/main/short-video';
import { effect } from '../support/board';
import { colorAt, makeImage, makeVideo, pictureAt, secondsShown, shapeOf } from '../support/video';

// 장면 위에 씌운 효과가 뽑은 영상에 정한 때, 정한 곳에만 들어가는지 본다.

let folder: string;
const at = (name: string) => join(folder, name);
const PORTRAIT = { seconds: 3, size: '180x320' };

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-effects-'));
  // 세로 줄무늬. 뽑으면 줄 하나가 24픽셀이다.
  makeVideo(at('줄무늬.mp4'), { ...PORTRAIT, brightness: '40+180*mod(floor(X/4),2)' });
  makeVideo(at('왼쪽이 어두움.mp4'), { ...PORTRAIT, brightness: '40+180*X/W' });
  makeVideo(at('회색.mp4'), { ...PORTRAIT, brightness: '126' });
  makeImage(at('파랑.png'), 'blue', '180x320');
  makeImage(at('빈 글자.png'), 'black@0', '400x200');
  makeImage(at('초록 글자.png'), 'lime', '400x200');
});
afterAll(() => rmSync(folder, { recursive: true }));

let made = 0;
/** 3초짜리 장면에 효과를 씌워 뽑는다. */
const make = async (name: string, effects: ShortJob['effects'], more: Partial<ShortJob> = {}) => {
  const out = at(`${++made}.mp4`);
  const clip = { path: at(name), startMs: 0, endMs: 3_000, framing: CENTER };
  await makeShort({ clips: [clip], canvas: CANVAS, effects, out, ...more });
  return out;
};
/** 화면 한가운데의 밝기 */
const grayAt = (file: string, frame: number) => pictureAt(file, frame, 3, 3)[1]![1]!;
/** 가로로 columns칸, 세로로 가운데 줄의 밝기 */
const across = (file: string, frame: number, columns: number) =>
  pictureAt(file, frame, columns, 9)[4]!;
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
/** 흐린 곳의 가장자리는 바깥을 섞지 않아서 덜 고르다. 그래서 가운데만 본다 */
const middle = (values: number[]) => values.slice(values.length / 5, (values.length * 4) / 5);
const isNear = (value: number, to: number, by = 4) => Math.abs(value - to) <= by;

describe('화면을 바꾸는 효과', () => {
  it('흐리게는 정한 때에만 걸리고, 정도가 크면 더 흐리다. 영상의 길이는 그대로다', async () => {
    const file = await make('줄무늬.mp4', [
      effect(1, 'blur', 1, 2, { amount: 0.3 }),
      effect(2, 'blur', 2, 3, { amount: 0.6 }),
    ]);
    const sharpness = [59, 60, 119, 120, 179].map((n) => spread(middle(across(file, n, 180))));
    expect(sharpness[0]).toBeGreaterThan(150);
    for (const weak of sharpness.slice(1, 3)) {
      expect(weak).toBeLessThan(130);
      expect(weak).toBeGreaterThan(70);
    }
    for (const strong of sharpness.slice(3)) expect(strong).toBeLessThan(12);
    expect(secondsShown(file)).toHaveLength(180);
  });

  it('일부에만 씌우면 그 네모 밖은 그대로다', async () => {
    const area = { x: 0.5, y: 0.25, width: 0.5, height: 0.5 };
    const file = await make('줄무늬.mp4', [effect(1, 'blur', 0, 3, { amount: 0.6, area })]);
    const rows = pictureAt(file, 30, 180, 8);
    expect(spread(rows[4]!.slice(0, 88))).toBeGreaterThan(150);
    expect(spread(middle(rows[4]!.slice(90)))).toBeLessThan(12);
    expect(spread(rows[0]!)).toBeGreaterThan(150);
    expect(spread(rows[7]!)).toBeGreaterThan(150);
  });

  it('모자이크는 화면을 고른 칸으로 나누고, 칸마다 한 가지 색이다', async () => {
    const mosaic = effect(1, 'mosaic', 1, 3, { amount: 0.5 });
    const file = await make('왼쪽이 어두움.mp4', [mosaic]);
    const jumps = (frame: number) => {
      const row = across(file, frame, 270);
      return row.filter((v, i) => i > 0 && Math.abs(v - row[i - 1]!) >= 4).length;
    };
    const { columns } = cellsOf(mosaic, { width: 1_080, height: 1_920 });
    expect(jumps(30)).toBe(0);
    // 압축 때문에 칸의 경계가 두 칸에 걸쳐 보이기도 한다.
    expect(jumps(90)).toBeGreaterThanOrEqual(columns - 1);
    expect(jumps(90)).toBeLessThanOrEqual(2 * columns);
  });

  it('흑백은 색을 정한 만큼 뺀다', async () => {
    const file = await make(
      '회색.mp4',
      [effect(1, 'mono', 1, 2), effect(2, 'mono', 2, 3, { amount: 0.5 })],
      {
        over: [
          {
            ...{ path: at('파랑.png'), still: 0, startMs: 0, endMs: 3_000, atMs: 0 },
            framing: CENTER,
          },
        ],
      },
    );
    const color = (frame: number) => colorAt(file, frame, 0.5, 0.5);
    expect(spread(color(30))).toBeGreaterThan(230);
    expect(spread(color(90))).toBeLessThan(6);
    expect(isNear(color(90)[0]!, 18, 6)).toBe(true);
    expect(isNear(spread(color(150)), spread(color(30)) / 2, 12)).toBe(true);
  });
});

describe('덮는 효과', () => {
  it('페이드아웃과 페이드인은 서서히 바뀌고, 정한 때가 지나면 돌아온다', async () => {
    const file = await make('회색.mp4', [
      effect(1, 'fadeOut', 0.5, 1.5),
      effect(2, 'fadeIn', 1.5, 2.5, { amount: 0.5 }),
    ]);
    const seen = [29, 30, 60, 89, 90, 120, 149, 150].map((n) => grayAt(file, n));
    // 검정은 16이다. 남은 만큼만 밝다.
    const left = [1, 1, 0.5, 1 / 60, 0.5, 0.75, 1, 1];
    seen.forEach((v, i) => expect([i, isNear(v, 16 + 110 * left[i]!), v]).toEqual([i, true, v]));
  });

  it('번쩍은 하얗게 시작해서 돌아오고, 어둡게는 내내 그만큼 어둡다', async () => {
    const file = await make('회색.mp4', [
      effect(1, 'flash', 0.5, 1),
      effect(2, 'dim', 1.5, 2.5, { amount: 0.4 }),
    ]);
    const seen = [29, 30, 45, 60, 89, 90, 120, 149, 150].map((n) => grayAt(file, n));
    const dark = 16 + 110 * 0.6;
    [126, 235, 180, 126, 126, dark, dark, dark, 126].forEach((to, i) =>
      expect([i, isNear(seen[i]!, to), seen[i]]).toEqual([i, true, seen[i]]),
    );
  });

  it('가장자리만 어두워지고 가운데는 그대로다', async () => {
    const file = await make('회색.mp4', [effect(1, 'edges', 0, 2)]);
    const rows = pictureAt(file, 60, 9, 16);
    expect(isNear(rows[8]![4]!, 126)).toBe(true);
    const corners = [rows[0]![0]!, rows[0]![8]!, rows[15]![0]!, rows[15]![8]!];
    for (const corner of corners) expect(corner).toBeLessThan(45);
    expect(grayAt(file, 130)).toBeGreaterThan(120);
    expect(isNear(pictureAt(file, 130, 9, 16)[0]![0]!, 126)).toBe(true);
  });

  it('집중선은 가장자리에 하얀 줄을 긋고, 줄의 모양이 바뀐다', async () => {
    const file = await make('회색.mp4', [effect(1, 'lines', 0, 3)]);
    const edge = (frame: number) => pictureAt(file, frame, 108, 192).map((row) => row[0]!);
    const [first, same, next, again] = [5, 10, 14, 40].map(edge);
    expect(isNear(grayAt(file, 5), 126)).toBe(true);
    expect(Math.max(...first!)).toBeGreaterThan(215);
    expect(Math.min(...first!)).toBeLessThan(135);
    // 0.2초마다 바뀌고, 세 번이면 처음 모양으로 돌아온다.
    const gap = (other: number[]) => spread(first!.map((v, i) => v - other[i]!));
    expect(gap(same!)).toBeLessThan(40);
    expect(gap(next!)).toBeGreaterThan(80);
    expect(gap(again!)).toBeLessThan(40);
  });
});

describe('놓은 때', () => {
  it('조각이 많아도 장면이 바뀌는 바로 그 화면부터 걸린다', async () => {
    const lengths = Array.from({ length: 40 }, (_, i) => 211 + ((i * 37) % 60));
    const clips = lengths.map((endMs) => ({
      ...{ path: at('회색.mp4'), startMs: 0, endMs, framing: CENTER },
    }));
    const startMs = lengths.slice(0, 35).reduce((sum, ms) => sum + ms, 0);
    const from = Math.round((startMs * 60) / 1_000);
    const [startS, endS] = [startMs / 1_000, startMs / 1_000 + 0.5];
    const file = await make('회색.mp4', [effect(1, 'dim', startS, endS)], { clips });
    expect(grayAt(file, from - 1)).toBeGreaterThan(120);
    expect(grayAt(file, from)).toBeLessThan(22);
    expect(grayAt(file, from + 29)).toBeLessThan(22);
    expect(grayAt(file, from + 30)).toBeGreaterThan(120);
  });

  it('4K로 뽑아도 가장 큰 칸과 가장 흐린 정도까지 된다', async () => {
    const effects = [effect(1, 'mosaic', 0, 0.2), effect(2, 'blur', 0.2, 0.4)];
    const clips = [{ path: at('왼쪽이 어두움.mp4'), startMs: 0, endMs: 500, framing: CENTER }];
    const file = await make('', effects, { clips, shortSide: 2_160 });
    expect(shapeOf(file)[0]).toBe('h264 2160 3840 60/1');
    const steps = new Set(across(file, 6, 9).map((v) => Math.round(v / 4)));
    expect(steps.size).toBe(9);
  });
});

describe('겹치는 순서', () => {
  it('얹은 화면까지 덮고, 글자는 덮지 않는다. 영상보다 긴 효과는 잘린다', async () => {
    const file = await make(
      '회색.mp4',
      [effect(1, 'dim', 2, 9), effect(2, 'blur', 5, 6), effect(3, 'lines', 4, 5)],
      {
        over: [
          {
            ...{ path: at('파랑.png'), still: 0, startMs: 0, endMs: 3_000, atMs: 0 },
            framing: { fit: 'whole', x: 0.5, zoom: 0.5 },
          },
        ],
        letters: {
          ...{ left: 0, top: 0, blank: at('빈 글자.png') },
          pictures: [{ path: at('초록 글자.png'), startMs: 0, endMs: 3_000 }],
        },
      },
    );
    expect(secondsShown(file)).toHaveLength(180);
    expect(colorAt(file, 100, 0.5, 0.5)[2]).toBeGreaterThan(200);
    expect(Math.max(...colorAt(file, 150, 0.5, 0.5))).toBeLessThan(12);
    expect(colorAt(file, 150, 0.05, 0.02)[1]).toBeGreaterThan(200);
  });

  it('얹은 화면을 그대로 두라고 하면 그 아래에만 씌운다', async () => {
    const framing = { fit: 'whole', x: 0.5, zoom: 0.5 } as const;
    const blue = { path: at('파랑.png'), still: 0, startMs: 0, endMs: 3_000, atMs: 0, framing };
    const file = await make(
      '회색.mp4',
      [
        effect(1, 'dim', 1, 2, { amount: 1, sparesOver: true }),
        effect(2, 'dim', 2, 3, { amount: 1 }),
      ],
      { over: [blue] },
    );
    const [picture, around] = [
      (frame: number) => colorAt(file, frame, 0.5, 0.5),
      (frame: number) => colorAt(file, frame, 0.05, 0.05),
    ];
    for (const frame of [59, 60, 119]) expect(picture(frame)[2]).toBeGreaterThan(200);
    expect(Math.max(...picture(120))).toBeLessThan(12);
    expect(Math.min(...around(59))).toBeGreaterThan(90);
    for (const frame of [60, 119, 120]) expect(Math.max(...around(frame))).toBeLessThan(12);
  });

  it('여러 효과를 함께 씌우면 모두 걸린다', async () => {
    const file = await make('줄무늬.mp4', [
      effect(1, 'fadeOut', 1, 3),
      effect(2, 'blur', 0.5, 3, { amount: 0.6 }),
      effect(3, 'mosaic', 2, 3, { amount: 0.2 }),
    ]);
    const seen = [45, 120].map((n) => across(file, n, 180));
    for (const row of seen) expect(spread(middle(row))).toBeLessThan(14);
    expect(isNear(grayAt(file, 45), 130, 6)).toBe(true);
    expect(isNear(grayAt(file, 120), 16 + (130 - 16) / 2, 6)).toBe(true);
  });
});

describe('얹은 화면', () => {
  const clip = { still: 0, startMs: 0, endMs: 2_000, framing: CENTER };
  /** 파랑의 밝기는 32다. 비치는 만큼 아래의 회색이 섞인다 */
  const isShown = (file: string, frame: number, alpha: number) => {
    const seen = grayAt(file, frame);
    expect([frame, isNear(seen, 126 - 94 * alpha, 5), seen]).toEqual([frame, true, seen]);
  };

  it('서서히 나타나고 사라진다', async () => {
    const slow = { appearMs: 1_000, vanishMs: 500, opacity: 0.8 };
    const over = [{ ...clip, path: at('파랑.png'), atMs: 500, ...slow }];
    const file = await make('회색.mp4', [], { over });
    const alphas = { 29: 0, 30: 0, 60: 0.4, 90: 0.8, 119: 0.8, 135: 0.4, 150: 0 };
    for (const [frame, alpha] of Object.entries(alphas)) isShown(file, Number(frame), alpha);
  });

  it('영상이 먼저 끝나면 사라지다가 만다. 미리 사라지지 않는다', async () => {
    const over = [{ ...clip, path: at('파랑.png'), atMs: 2_000, vanishMs: 1_500 }];
    const file = await make('회색.mp4', [], { over });
    isShown(file, 149, 1);
    isShown(file, 179, 1 - 29 / 90);
  });
});
