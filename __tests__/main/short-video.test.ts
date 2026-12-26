import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CANVAS, CENTER, type Framing } from '@/core/edit';
import { planShort, type ShortClip } from '@/main/short-graph';
import { makeShort } from '@/main/short-video';
import { readStreams, type Streams } from '@/main/video-file';
import {
  firstPicture,
  makeVideo,
  secondsShown,
  shapeOf,
  soundIn,
  soundSeconds,
} from '../support/video';

let folder: string;
const at = (name: string) => join(folder, name);

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-short-'));
  makeVideo(at('방송.mp4'));
  makeVideo(at('짤.mp4'), { seconds: 4, framesPerSecond: 30, size: '128x72', tone: 880 });
  makeVideo(at('소리 없음.mkv'), { output: ['-an'] });
  makeVideo(at('말하다 쉬기.mp4'), { loudness: '0.5*between(t,1,2)' });
  makeVideo(at('왼쪽이 어두움.mp4'), { seconds: 2, size: '320x180', brightness: '40+180*X/W' });
});
afterAll(() => rmSync(folder, { recursive: true }));

const clip = (name: string, startMs: number, endMs: number, framing = CENTER): ShortClip => ({
  path: at(name),
  startMs,
  endMs,
  framing,
});
const make = (name: string, clips: ShortClip[], more = {}) =>
  makeShort({ clips, canvas: CANVAS, out: at(name), ...more });
const times = (count: number, value: number) => Array<number>(count).fill(value);

describe('숏츠로 뽑기', () => {
  it('놓은 순서와 길이대로 이어진다. 화면은 1/60초, 소리는 같은 자리에서 바뀐다', async () => {
    await make('순서.mp4', [
      clip('방송.mp4', 2_000, 4_000),
      clip('짤.mp4', 1_000, 2_000),
      clip('방송.mp4', 5_000, 6_000),
    ]);
    const shown = secondsShown(at('순서.mp4'));
    expect(shown).toEqual([...times(60, 2), ...times(60, 3), ...times(60, 1), ...times(60, 5)]);
    expect(soundSeconds(at('순서.mp4'))).toBeCloseTo(4, 1);
    const heard = [
      [0, 1.95],
      [2.05, 2.95],
      [3.05, 3.95],
    ].map(([from, to]) => soundIn(at('순서.mp4'), from!, to!).tone);
    [440, 880, 440].forEach((tone, i) => expect(Math.abs(heard[i]! - tone)).toBeLessThan(5));
  });

  it('세로 1080×1920, 초당 60장, 스테레오로 나온다', async () => {
    await make('모양.mp4', [clip('방송.mp4', 0, 500)]);
    expect(shapeOf(at('모양.mp4'))).toEqual(['h264 1080 1920 60/1', 'aac 48000 2 0/0']);
  });

  it('잘게 나눠도 길이가 밀리지 않는다', async () => {
    // 0.333초는 1/60초로 나누어떨어지지 않는다. 9개를 이으면 2.997초다.
    const pieces = Array.from({ length: 9 }, (_, i) => clip('방송.mp4', i * 333, (i + 1) * 333));
    await make('잘게.mp4', pieces);
    const shown = secondsShown(at('잘게.mp4'));
    expect(shown).toHaveLength(180);
    expect(shown.indexOf(1)).toBeGreaterThanOrEqual(59);
    expect(shown.indexOf(1)).toBeLessThanOrEqual(61);
    expect(shown.indexOf(2)).toBeGreaterThanOrEqual(119);
    expect(shown.indexOf(2)).toBeLessThanOrEqual(121);
  });

  describe('한 장면을 잘게 자른 조각', () => {
    /** 방송.mp4의 [시작, 끝]을 클립으로 */
    const pieces = (...spans: [number, number][]) =>
      spans.map(([from, to]) => clip('말하다 쉬기.mp4', from, to));
    const opened = async (clips: ShortClip[]) => {
      const streams = new Map<string, Streams>();
      for (const { path } of clips) streams.set(path, await readStreams(path));
      const stage = { width: 1_080, height: 1_920 };
      const plan = { clips, over: [], sounds: [], effects: [], canvas: CANVAS, stage, fps: 60 };
      return planShort(plan, (path) => streams.get(path)!).inputs.map(({ fromMs, lengthMs }) => [
        fromMs,
        fromMs + lengthMs,
      ]);
    };

    it('파일을 한 번만 열고, 화면과 소리가 제자리에서 이어진다', async () => {
      const clips = pieces([0, 700], [900, 2_200], [2_500, 4_000]);
      expect(await opened(clips)).toEqual([[0, 4_000]]);
      await make('조각.mp4', clips);
      expect(secondsShown(at('조각.mp4'))).toEqual([
        ...times(42, 0),
        ...[...times(6, 0), ...times(60, 1), ...times(12, 2)],
        ...[...times(30, 2), ...times(60, 3)],
      ]);
      expect(soundSeconds(at('조각.mp4'))).toBeCloseTo(3.5, 1);
      // 원본의 1초부터 2초까지만 소리가 난다. 뽑은 영상에서는 0.8초부터 1.8초까지다.
      const loud = [0.6, 0.85, 1.65, 1.9].map(
        (from) => soundIn(at('조각.mp4'), from, from + 0.1).volume > 0.1,
      );
      expect(loud).toEqual([false, true, true, false]);
    });

    it('빠르기와 화면이 조각마다 달라도 되고, 전환도 된다', async () => {
      const [first, second, third] = pieces([0, 1_000], [1_500, 3_500], [4_000, 5_000]);
      const clips = [
        first!,
        { ...second!, speed: 2, framing: { fit: 'whole', x: 0.5 } as const },
        { ...third!, transition: { kind: 'fade', ms: 500 } as const },
      ];
      expect(await opened(clips)).toHaveLength(1);
      await make('다른 조각.mp4', clips);
      const shown = secondsShown(at('다른 조각.mp4'));
      expect(shown).toHaveLength(180);
      expect(shown.slice(0, 60)).toEqual(times(60, 0));
      expect(shown.slice(150)).toEqual(times(30, 4));
    });

    it('멀리 떨어졌거나, 앞으로 돌아가거나, 다른 파일이면 따로 연다', async () => {
      expect(await opened(pieces([0, 1_000], [20_000, 21_000]))).toHaveLength(2);
      expect(await opened(pieces([3_000, 4_000], [1_000, 2_000]))).toHaveLength(2);
      const other = clip('짤.mp4', 0, 1_000);
      expect(await opened([...pieces([0, 1_000]), other, ...pieces([1_200, 2_000])])).toHaveLength(
        3,
      );
      const still = { ...pieces([600_000, 601_000])[0]!, still: 1_000 };
      expect(await opened([...pieces([0, 1_000]), still, ...pieces([1_200, 2_000])])).toHaveLength(
        3,
      );
    });
  });

  it('소리가 없는 영상을 끼워도 뒤의 소리가 밀리지 않는다', async () => {
    await make('조용.mp4', [
      clip('방송.mp4', 0, 1_000),
      clip('소리 없음.mkv', 0, 1_000),
      clip('짤.mp4', 0, 1_000),
    ]);
    expect(soundIn(at('조용.mp4'), 1.05, 1.95).volume).toBeLessThan(0.01);
    expect(Math.abs(soundIn(at('조용.mp4'), 2.05, 2.95).tone - 880)).toBeLessThan(5);
  });

  it('소리가 한쪽뿐인 영상도 원래 크기 그대로 양쪽에서 들린다', async () => {
    await make('크기.mp4', [clip('방송.mp4', 0, 1_000)]);
    const { volume } = soundIn(at('방송.mp4'), 0.1, 0.9);
    expect(soundIn(at('크기.mp4'), 0.1, 0.9).volume).toBeCloseTo(volume, 2);
  });

  it('얼마나 됐는지 0에서 1까지 알려준다', async () => {
    const seen: number[] = [];
    const clips = [clip('방송.mp4', 0, 3_000), clip('짤.mp4', 0, 3_000)];
    await make('진행.mp4', clips, { onProgress: (ratio: number) => seen.push(ratio) });
    expect(seen.at(-1)).toBe(1);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  });
});

describe('세로 화면', () => {
  // 원본의 밝기는 왼쪽 끝이 40, 오른쪽 끝이 220이다. 꽉 채우면 너비의 31.6%만 남는다.
  const picture = async (framing: Framing) => {
    await make('화면.mp4', [clip('왼쪽이 어두움.mp4', 0, 500, framing)]);
    const rows = firstPicture(at('화면.mp4'), 9, 16);
    rmSync(at('화면.mp4'));
    return rows;
  };
  const brightnessAt = (ratio: number) => 40 + 180 * ratio;
  const near = (value: number | undefined, ratio: number) =>
    expect(Math.abs(value! - brightnessAt(ratio))).toBeLessThan(6);

  it('꽉 채우면 고른 곳만 남는다', async () => {
    const [left, center, right] = [
      await picture({ fit: 'fill', x: 0 }),
      await picture(CENTER),
      await picture({ fit: 'fill', x: 1 }),
    ].map((rows) => rows[8]!);
    const half = 0.316 / 18; // 9칸 가운데 끝 칸의 한가운데
    near(left?.[0], half);
    near(left?.[8], 0.316 - half);
    near(center?.[4], 0.5);
    near(right?.[0], 1 - 0.316 + half);
    near(right?.[8], 1 - half);
  });

  it('전체를 보이면 가운데에 다 나오고 위아래는 검다', async () => {
    const rows = await picture({ fit: 'whole', x: 0.5 });
    near(rows[8]?.[0], 1 / 18);
    near(rows[8]?.[8], 17 / 18);
    expect(Math.max(...rows[2]!, ...rows[13]!)).toBeLessThan(20);
  });
});

describe('뽑지 못할 때', () => {
  it('중간에 멈추면 반쪽짜리 파일을 남기지 않는다', async () => {
    const before = readdirSync(folder);
    const stop = new AbortController();
    const making = make('멈춤.mp4', [clip('방송.mp4', 0, 6_000)], {
      signal: stop.signal,
      onProgress: () => stop.abort(),
    });
    await expect(making).rejects.toThrow();
    expect(readdirSync(folder)).toEqual(before);
  });

  it('있던 파일은 덮어쓰지 않는다', async () => {
    writeFileSync(at('있던 것.mp4'), '먼저 있던 파일');
    const making = make('있던 것.mp4', [clip('방송.mp4', 0, 500)]);
    await expect(making).rejects.toMatchObject({ reason: 'failed' });
    expect(readFileSync(at('있던 것.mp4'), 'utf8')).toBe('먼저 있던 파일');
  });
});
