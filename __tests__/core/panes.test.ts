import { describe, expect, it } from 'vitest';
import { freeze, liftClip } from '@/core/board';
import { layoutLike, spreadFraming, type Clip, type NewClip } from '@/core/edit';
import {
  aim,
  camSizeOf,
  paneBox,
  resizeCam,
  seenFrom,
  slidPane,
  splitOf,
  splitPanes,
  type Pane,
  type Split,
} from '@/core/panes';
import { board, scene } from '../support/board';

const stage = { width: 1_080, height: 1_920 };
const wide = { width: 1_920, height: 1_080 };
const split = (kind: Split, from?: Pane[]) => splitPanes(kind, wide, stage, from);
const rounded = (box: object) =>
  Object.values(box).map((value) => Math.round(value as number) + 0) as number[];
const [GAME, CAM] = [0, 1];

describe('게임과 캠을 나눠 놓기', () => {
  it('캠을 위에 두면 위 35%가 캠이고 나머지가 게임이다. 빈틈이 없다', () => {
    const panes = split('camTop');
    expect(panes.map((p) => rounded(paneBox(p, wide, stage).seen))).toEqual([
      [0, 672, 1_080, 1_248],
      [0, 0, 1_080, 672],
    ]);
    expect(split('camBottom').map((p) => rounded(paneBox(p, wide, stage).seen))).toEqual([
      [0, 0, 1_080, 1_248],
      [0, 1_248, 1_080, 672],
    ]);
  });

  it('캠을 작게 두면 게임이 화면을 다 채우고 캠이 그 위에 뜬다', () => {
    const [game, cam] = split('camCorner').map((p) => paneBox(p, wide, stage).seen);
    expect(rounded(game!)).toEqual([0, 0, 1_080, 1_920]);
    expect(cam!.width / cam!.height).toBeCloseTo(16 / 9, 1);
    expect(cam!.width).toBeLessThan(600);
  });

  it('처음에는 게임은 가운데를 가장 크게, 캠은 왼쪽 아래 구석을 본다', () => {
    const [game, cam] = split('camTop').map((p) => seenFrom(p, wide, stage));
    expect(game!.height).toBe(1);
    expect(game!.x + game!.width / 2).toBeCloseTo(0.5, 3);
    expect(cam!.x).toBe(0);
    expect(cam!.y + cam!.height).toBeCloseTo(1, 3);
  });

  it('고른 곳이 놓을 자리와 모양이 달라도 늘어나지 않고, 넘치는 곳이 잘린다', () => {
    const pane = {
      from: { x: 0, y: 0, width: 0.5, height: 1 },
      to: { x: 0, y: 0, width: 1, height: 0.5 },
    };
    const { seen, box } = paneBox(pane, wide, stage);
    // 원본의 960x1080 자리가 1080x960 자리를 채운다.
    expect(rounded(seen)).toEqual([0, 0, 1_080, 960]);
    expect(box.width / box.height).toBeCloseTo(wide.width / wide.height, 5);
    expect(rounded(box)).toEqual([0, -127, 2_160, 1_215]);
    const { x, y, width, height } = seenFrom(pane, wide, stage);
    expect([x, width].map((v) => Math.round(v * 1_920))).toEqual([0, 960]);
    expect((width * 1_920) / (height * 1_080)).toBeCloseTo(1_080 / 960, 2);
    expect(y + height / 2).toBeCloseTo(0.5, 3);
  });

  it('배치를 바꿔도 맞춰 둔 곳을 그대로 본다', () => {
    const cam = aim(split('camTop')[CAM]!, wide, stage, { x: 0.9, y: 0.2, width: 0.2 });
    const moved = [split('camTop')[GAME]!, cam];
    const next = split('camCorner', moved);
    const from = seenFrom(next[CAM]!, wide, stage);
    expect(from.width).toBeCloseTo(0.2, 3);
    expect(from.x + from.width / 2).toBeCloseTo(0.9, 3);
    // 가장 크게 보던 게임은 자리가 넓어지면 다시 가장 크게 본다.
    expect(seenFrom(next[GAME]!, wide, stage).height).toBe(1);
    expect(seenFrom(split('camTop', next)[GAME]!, wide, stage).height).toBe(1);
  });

  it('캠의 크기를 바꾸면 게임이 남은 자리를 채운다', () => {
    const panes = resizeCam(split('camTop'), 0.5, wide, stage);
    expect(panes.map((p) => rounded(paneBox(p, wide, stage).seen))).toEqual([
      [0, 960, 1_080, 960],
      [0, 0, 1_080, 960],
    ]);
    expect([splitOf(panes), camSizeOf(panes)]).toEqual(['camTop', 0.5]);
    expect(['camTop', 'camBottom', 'camCorner'].map((k) => splitOf(split(k as Split)))).toEqual([
      'camTop',
      'camBottom',
      'camCorner',
    ]);
    expect(splitOf(undefined)).toBeUndefined();
  });

  it('고르는 곳은 원본 밖으로 나가지 않고, 모양은 놓을 자리를 따른다', () => {
    const cam = split('camTop')[CAM]!;
    const { from } = aim(cam, wide, stage, { x: 2, y: -1, width: 0.3 });
    expect(from.x + from.width).toBeCloseTo(1, 3);
    expect(from.y).toBe(0);
    expect((from.width * 1_920) / (from.height * 1_080)).toBeCloseTo(1_080 / 672, 2);
    const whole = aim(cam, wide, stage, { x: 0.5, y: 0.5, width: 5 }).from;
    expect(Math.max(whole.width, whole.height)).toBeCloseTo(1, 3);
    expect(aim(cam, wide, stage, { x: 0.5, y: 0.5, width: 0 }).from.width).toBeGreaterThan(0);
  });

  it('화면에서 끌면 나눠 놓은 자리에서는 안의 그림이, 떠 있는 캠은 자리가 움직인다', () => {
    const [game] = split('camTop');
    const before = seenFrom(game!, wide, stage);
    const slid = slidPane(game!, wide, stage, 100, 0);
    expect(slid.to).toEqual(game!.to);
    // 그림을 오른쪽으로 끌면 원본의 왼쪽이 보인다.
    expect(seenFrom(slid, wide, stage).x).toBeLessThan(before.x);
    const cam = split('camCorner')[CAM]!;
    const floated = slidPane(cam, wide, stage, 108, 192);
    expect(floated.from).toEqual(cam.from);
    expect(floated.to.x).toBeCloseTo(cam.to.x + 0.1, 3);
    expect(floated.to.y).toBeCloseTo(cam.to.y + 0.1, 3);
    const far = slidPane(cam, wide, stage, 9_999, 9_999).to;
    expect([far.x + far.width, far.y + far.height]).toEqual([1, 1]);
  });
});

describe('나눠 놓은 화면을 다른 클립으로', () => {
  const panes = split('camTop');
  const clips = [
    scene(1, 10, 20, { panes }),
    scene(2, 30, 40),
    scene(3, 0, 5, { broadcastId: 2 } as Partial<Clip>),
  ];

  it('같은 방송 장면에 모두 옮기고, 끄면 모두 꺼진다', () => {
    const all = spreadFraming(clips, 1);
    expect(all.map((c) => c.panes)).toEqual([panes, panes, undefined]);
    const off = [scene(1, 10, 20), ...all.slice(1)];
    expect(spreadFraming(off, 1).every((c) => !('panes' in c))).toBe(true);
  });

  it('새로 넣는 장면은 같은 방송의 마지막 장면을 따라간다', () => {
    const { id: _, ...added } = scene(0, 0, 5) as Clip & { kind: 'scene' };
    const like = (list: Clip[], clip: NewClip) => layoutLike(list, clip);
    expect(like([clips[0]!], added)).toEqual({ framing: clips[0]!.framing, panes });
    expect(like(clips, added)).toEqual({ framing: clips[1]!.framing });
  });

  it('멈춘 화면도 똑같이 나뉘고, 얹으면 나누기가 풀린다', () => {
    const held = freeze(board({ clips }), 1, 5_000, 1_000).clips[1]!;
    expect(held).toMatchObject({ still: 15_000, panes });
    const lifted = liftClip(board({ clips }), 1, 0).over[0]!;
    expect(lifted).not.toHaveProperty('panes');
  });
});
