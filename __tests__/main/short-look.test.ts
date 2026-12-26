import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CANVAS, CENTER, type Framing, type Look } from '@/core/edit';
import type { Pane } from '@/core/panes';
import type { ShortClip } from '@/main/short-graph';
import { makeShort, type ShortJob } from '@/main/short-video';
import { readMedia } from '@/main/video-file';
import {
  colorAt,
  firstPicture,
  makeImage,
  makeLongSound,
  makeTurnedPhoto,
  makeVideo,
  pictureAt,
  secondsShown,
  shapeOf,
  soundIn,
  soundSeconds,
} from '../support/video';

// 클립의 모습과 소리, 위에 얹은 것이 뽑은 영상에 제대로 들어가는지 본다.

let folder: string;
const at = (name: string) => join(folder, name);

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-look-'));
  makeVideo(at('방송.mp4'));
  makeVideo(at('짤.mp4'), { seconds: 4, size: '128x72', tone: 880, brightness: '235' });
  makeVideo(at('어두움.mp4'), { seconds: 4, size: '128x72', tone: 660, brightness: '16' });
  makeVideo(at('왼쪽이 어두움.mp4'), { seconds: 2, size: '320x180', brightness: '40+180*X/W' });
  makeVideo(at('회색.mp4'), { seconds: 2, size: '320x180', brightness: '126' });
  makeImage(at('빨강.png'), 'red');
  makeImage(at('비치는.png'), 'red@0', '200x100');
  makeImage(at('빈 글자.png'), 'black@0', '400x200');
  makeImage(at('초록 글자.png'), 'lime', '400x200');
});
afterAll(() => rmSync(folder, { recursive: true }));

const clip = (
  name: string,
  startMs: number,
  endMs: number,
  more: Partial<Look> = {},
): ShortClip => ({
  path: at(name),
  startMs,
  endMs,
  framing: CENTER,
  ...more,
});
let made = 0;
/** 뽑아서 파일의 위치를 돌려준다. */
const make = async (clips: ShortClip[], more: Partial<ShortJob> = {}) => {
  const out = at(`${++made}.mp4`);
  await makeShort({ clips, canvas: CANVAS, out, ...more });
  return out;
};
/** 같은 값이 이어진 곳을 [값, 몇 장]으로 줄인다. */
const runs = (values: number[]) =>
  values.reduce<[number, number][]>((list, value) => {
    const last = list.at(-1);
    if (last?.[0] === value) last[1]++;
    else list.push([value, 1]);
    return list;
  }, []);
const middle = (rows: number[][]) => rows[rows.length >> 1]![rows[0]!.length >> 1]!;

describe('게임과 캠 나눠 놓기', () => {
  // 원본의 왼쪽 끝은 40, 오른쪽 끝은 220으로 밝아진다.
  const panes: Pane[] = [
    {
      from: { x: 0.7, y: 0, width: 0.2, height: 1 },
      to: { x: 0, y: 0.35, width: 1, height: 0.65 },
    },
    { from: { x: 0.1, y: 0, width: 0.2, height: 0.4 }, to: { x: 0, y: 0, width: 1, height: 0.35 } },
  ];
  /** 위에서부터 한 줄씩, 가로 한가운데의 밝기 */
  const down = async (more: Partial<Look>, canvas = CANVAS) => {
    const file = await make([clip('왼쪽이 어두움.mp4', 0, 2_000, { panes, ...more })], { canvas });
    return pictureAt(file, 30, 3, 10).map((row) => row[1]!);
  };
  const isNear = (value: number, to: number) => Math.abs(value - to) <= 4;

  it('위에는 캠이, 아래에는 게임이 나오고 이은 곳에 빈틈이 없다', async () => {
    const rows = await down({});
    expect(rows.slice(0, 3).every((v) => isNear(v, 76))).toBe(true);
    expect(rows.slice(4).every((v) => isNear(v, 184))).toBe(true);
    // 넷째 줄은 캠과 게임이 반반이다. 배경이 비치면 더 어둡다.
    expect(isNear(rows[3]!, 130)).toBe(true);
  });

  it('빨리 돌리고, 색을 바꾸고, 멈춘 화면이어도 나뉜다', async () => {
    const fast = await down({ speed: 2, tone: { brightness: 0.2 } });
    const still = await make([
      { ...clip('왼쪽이 어두움.mp4', 0, 1_000, { panes }), still: 1_000 },
      clip('왼쪽이 어두움.mp4', 0, 1_000, { panes, transition: { kind: 'fade', ms: 500 } }),
    ]);
    const rows = pictureAt(still, 100, 3, 10).map((row) => row[1]!);
    expect([isNear(rows[0]!, 76), isNear(rows[9]!, 184)]).toEqual([true, true]);
    expect(secondsShown(still)).toHaveLength(120);
    expect(fast[0]).toBeGreaterThan(80);
    expect(fast[9]! - fast[0]!).toBeGreaterThan(80);
  });

  it('나눈 자리가 화면을 다 덮지 못하면 배경 색이 보인다', async () => {
    const small = [{ ...panes[1]!, to: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } }];
    const rows = await down({ panes: small }, { ratio: '1:1', background: '#ffffff' });
    expect([rows[0]! > 225, isNear(rows[5]!, 76), rows[9]! > 225]).toEqual([true, true, true]);
  });
});

describe('빠르기와 소리', () => {
  it('두 배로 빨리 돌리면 길이가 절반이 되고, 소리의 높이는 그대로다', async () => {
    const file = await make([clip('방송.mp4', 0, 4_000, { speed: 2 }), clip('짤.mp4', 0, 1_000)]);
    const shown = secondsShown(file);
    expect(shown).toHaveLength(180);
    expect([shown[15], shown[45], shown[75], shown[105]]).toEqual([0, 1, 2, 3]);
    expect(Math.abs(soundIn(file, 0.2, 1.8).tone - 440)).toBeLessThan(8);
    expect(Math.abs(soundIn(file, 2.1, 2.9).tone - 880)).toBeLessThan(8);
    expect(soundSeconds(file)).toBeCloseTo(3, 1);
  });

  it('느리게 돌리면 길어진다', async () => {
    const shown = secondsShown(await make([clip('방송.mp4', 1_000, 3_000, { speed: 0.5 })]));
    expect(shown).toHaveLength(240);
    expect([shown[60], shown[180]]).toEqual([1, 2]);
  });

  it('소리를 키우고, 끄고, 서서히 커지고 작아지게 한다', async () => {
    const plain = soundIn(await make([clip('방송.mp4', 0, 2_000)]), 0.8, 1.2).volume;
    const file = await make([
      clip('방송.mp4', 0, 2_000, { volume: 2, fadeInMs: 1_000, fadeOutMs: 500 }),
      clip('방송.mp4', 0, 1_000, { volume: 0 }),
    ]);
    expect(soundIn(file, 1, 1.4).volume).toBeCloseTo(plain * 2, 1);
    expect(soundIn(file, 0, 0.25).volume).toBeLessThan(plain * 0.6);
    expect(soundIn(file, 1.9, 2).volume).toBeLessThan(plain * 0.6);
    expect(soundIn(file, 2.05, 2.95).volume).toBeLessThan(0.01);
  });

  it('덮은 곳에서는 원래 소리 대신 삐 소리가 난다. 크기도 클립을 따른다', async () => {
    const covered = { speed: 2, bleeps: [{ startMs: 2_000, endMs: 3_000 }] };
    const [loud, soft] = [
      await make([clip('방송.mp4', 1_000, 5_000, covered)]),
      await make([clip('방송.mp4', 1_000, 5_000, { ...covered, volume: 0.5 })]),
    ];
    const tones = [0.05, 0.55, 1.05].map((from) => soundIn(loud, from, from + 0.4).tone);
    [440, 1_000, 440].forEach((tone, i) => expect(Math.abs(tones[i]! - tone)).toBeLessThan(15));
    const volume = soundIn(loud, 0.55, 0.95).volume;
    expect(volume).toBeGreaterThan(0.1);
    expect(soundIn(soft, 0.55, 0.95).volume).toBeCloseTo(volume / 2, 2);
  });

  it('위에 얹은 화면과 따로 놓은 소리에서도 덮는다', async () => {
    const bleeps = [{ startMs: 1_000, endMs: 2_000 }];
    const quiet = clip('방송.mp4', 0, 3_000, { volume: 0, bleeps });
    const file = await make([quiet], {
      sounds: [{ ...clip('짤.mp4', 0, 3_000, { bleeps }), atMs: 0 }],
    });
    expect(Math.abs(soundIn(file, 0.1, 0.9).tone - 880)).toBeLessThan(15);
    expect(Math.abs(soundIn(file, 1.1, 1.9).tone - 1_000)).toBeLessThan(15);
    // 소리를 끈 클립은 덮은 곳에서도 조용하다.
    expect(soundIn(await make([quiet]), 1.1, 1.9).volume).toBeLessThan(0.01);
  });
});

describe('화면에 놓기', () => {
  // 원본의 밝기는 왼쪽 끝이 40, 오른쪽 끝이 220이다.
  const picture = async (framing: Framing) =>
    firstPicture(await make([clip('왼쪽이 어두움.mp4', 0, 200, { framing })]), 9, 16);
  const ratioOf = (brightness: number) => (brightness - 40) / 180;

  it('두 배로 키우면 가운데의 절반만 남는다', async () => {
    const row = (await picture({ fit: 'whole', x: 0.5, zoom: 2 }))[8]!;
    expect(ratioOf(row[0]!)).toBeCloseTo(0.25 + 0.5 / 18, 1);
    expect(ratioOf(row[8]!)).toBeCloseTo(0.75 - 0.5 / 18, 1);
  });

  it('줄이면 놓은 자리에만 나오고 나머지는 검다', async () => {
    const rows = await picture({ fit: 'whole', x: 1, y: 0, zoom: 0.5 });
    expect(rows[1]![8]).toBeGreaterThan(180);
    expect(rows[1]![2]).toBeLessThan(20);
    expect(Math.max(...rows[4]!)).toBeLessThan(20);
  });

  it('좌우를 뒤집고 돌린다', async () => {
    const mirrored = (await picture({ fit: 'whole', x: 0.5, mirror: true }))[8]!;
    expect(mirrored[0]).toBeGreaterThan(mirrored[8]! + 100);
    // 시계 방향으로 돌리면 왼쪽 끝이 위로 간다.
    const turned = await picture({ fit: 'whole', x: 0.5, turn: 90 });
    expect(turned[15]![4]).toBeGreaterThan(turned[0]![4]! + 100);
    const both = await picture({ fit: 'whole', x: 0.5, turn: 90, mirror: true });
    expect(both[0]![4]).toBeGreaterThan(both[15]![4]! + 100);
  });

  it('남는 곳에 색을 칠하거나 같은 화면을 흐리게 깐다', async () => {
    const clips = [clip('회색.mp4', 0, 200, { framing: { fit: 'whole', x: 0.5 } })];
    const colored = await make(clips, { canvas: { ratio: '9:16', background: '#ff0000' } });
    const [r, g, b] = colorAt(colored, 0, 0.5, 0.1);
    expect(r).toBeGreaterThan(245);
    expect(Math.max(g!, b!)).toBeLessThan(10);
    const blurred = await make(clips, { canvas: { ratio: '9:16', background: 'blur' } });
    const rows = firstPicture(blurred, 9, 16);
    for (const row of [rows[0]!, rows[2]!, rows[8]!, rows[15]!]) {
      for (const value of row) expect(Math.abs(value - 126)).toBeLessThan(5);
    }
  });

  it('비율과 해상도, 초당 화면 수를 고른다', async () => {
    const file = await make([clip('방송.mp4', 0, 500)], {
      canvas: { ratio: '16:9', background: '#000000' },
      shortSide: 720,
      fps: 30,
    });
    expect(shapeOf(file)[0]).toBe('h264 1280 720 30/1');
  });
});

describe('색과 움직임', () => {
  it('밝게 하면 밝아지고, 흑백이 아닌 색은 필터대로 바뀐다', async () => {
    const plain = colorAt(await make([clip('회색.mp4', 0, 200)]), 0, 0.5, 0.5);
    const bright = await make([clip('회색.mp4', 0, 200, { tone: { brightness: 0.5 } })]);
    expect(colorAt(bright, 0, 0.5, 0.5)[0]! / plain[0]!).toBeCloseTo(1.3, 1);
    const warm = colorAt(
      await make([clip('회색.mp4', 0, 200, { tone: { warmth: 1 } })]),
      0,
      0.5,
      0.5,
    );
    expect(warm[0]! - warm[2]!).toBeGreaterThan(35);
  });

  it('천천히 확대하면 끝으로 갈수록 가운데만 남는다', async () => {
    const framing: Framing = { fit: 'whole', x: 0.5 };
    const file = await make([clip('왼쪽이 어두움.mp4', 0, 2_000, { framing, motion: 'zoomIn' })]);
    const [first, last] = [pictureAt(file, 0, 9, 16)[8]!, pictureAt(file, 119, 9, 16)[8]!];
    expect(first[0]).toBeLessThan(last[0]! - 8);
    expect(first[8]).toBeGreaterThan(last[8]! + 8);
    expect(last[4]).toBeCloseTo(first[4]!, -1);
  });
});

describe('멈춘 화면과 전환', () => {
  it('멈춘 화면은 한 장면이 정한 길이만큼 나오고 소리가 없다', async () => {
    const still = { ...clip('방송.mp4', 0, 1_000), still: 3_000 };
    const file = await make([clip('방송.mp4', 0, 1_000), still, clip('방송.mp4', 1_000, 2_000)]);
    expect(runs(secondsShown(file))).toEqual([
      [0, 60],
      [3, 60],
      [1, 60],
    ]);
    expect(soundIn(file, 1.05, 1.95).volume).toBeLessThan(0.01);
  });

  it('전환은 길이를 바꾸지 않고, 앞 클립의 뒷부분 위로 다음 클립이 들어온다', async () => {
    const transition = { kind: 'fade', ms: 1_000 } as const;
    const file = await make([
      { ...clip('어두움.mp4', 0, 1_000), untilMs: 4_000 },
      clip('짤.mp4', 0, 2_000, { transition }),
    ]);
    const seen = [0, 59, 75, 90, 105, 121, 179].map((n) => middle(pictureAt(file, n, 3, 3)));
    expect(seen[0]).toBeLessThan(20);
    expect(seen[1]).toBeLessThan(20);
    expect(seen[2]).toBeCloseTo(16 + 219 * 0.25, -1);
    expect(seen[3]).toBeCloseTo(16 + 219 * 0.5, -1);
    expect(seen[4]).toBeCloseTo(16 + 219 * 0.75, -1);
    expect(seen[5]).toBeGreaterThan(230);
    expect(secondsShown(file)).toHaveLength(180);
  });

  it('앞 클립의 원본이 모자라면 마지막 화면을 멈춰 둔다', async () => {
    const transition = { kind: 'slide', ms: 1_000 } as const;
    const file = await make([
      clip('방송.mp4', 5_000, 6_000),
      clip('어두움.mp4', 0, 1_000, { transition }),
    ]);
    // 왼쪽으로 밀려 나가는 앞 클립이 반쯤 남아 있다.
    const row = pictureAt(file, 90, 9, 3)[1]!;
    expect(row[0]).toBeGreaterThan(150);
    expect(row[8]).toBeLessThan(20);
    expect(secondsShown(file)).toHaveLength(120);
  });

  it('전환이 이어져도 차례대로 나온다', async () => {
    const transition = { kind: 'fade', ms: 200 } as const;
    const clips = [0, 1, 2, 3].map((s) => ({
      ...clip('방송.mp4', s * 1_000, s * 1_000 + 500, s > 0 ? { transition } : {}),
      untilMs: 6_000,
    }));
    const shown = secondsShown(await make(clips));
    expect(shown).toHaveLength(120);
    expect([15, 50, 80, 110].map((n) => shown[n])).toEqual([0, 1, 2, 3]);
  });
});

describe('얹은 것', () => {
  it('화면을 정한 때와 자리에만 얹고, 비치게도 한다', async () => {
    const framing: Framing = { fit: 'whole', x: 0.5, y: 0, zoom: 0.5 };
    const over = [
      { ...clip('짤.mp4', 0, 1_000, { framing }), atMs: 1_000 },
      { ...clip('짤.mp4', 0, 1_000, { framing, opacity: 0.5 }), atMs: 2_000 },
    ];
    const file = await make([clip('어두움.mp4', 0, 4_000)], { over });
    const top = [59, 60, 119, 150, 180].map((n) => pictureAt(file, n, 3, 16)[0]![1]!);
    expect(top[0]).toBeLessThan(20);
    expect(top[1]).toBeGreaterThan(225);
    expect(top[2]).toBeGreaterThan(225);
    expect(top[3]).toBeCloseTo(125, -1);
    expect(top[4]).toBeLessThan(20);
    expect(pictureAt(file, 60, 3, 16)[8]![1]).toBeLessThan(20);
    // 얹은 영상의 소리도 섞인다.
    expect(soundIn(file, 1.1, 1.9).volume).toBeGreaterThan(soundIn(file, 0.1, 0.9).volume * 1.5);
  });

  it('그림의 비치는 곳은 아래가 보인다', async () => {
    const image = (name: string): ShortClip & { atMs: number } => ({
      ...clip(name, 0, 1_000, { framing: { fit: 'whole', x: 0.5, zoom: 0.5 } }),
      still: 0,
      atMs: 0,
    });
    const red = await make([clip('회색.mp4', 0, 1_000)], { over: [image('빨강.png')] });
    const [r, g, b] = colorAt(red, 30, 0.5, 0.5);
    expect(r).toBeGreaterThan(245);
    expect(Math.max(g!, b!)).toBeLessThan(10);
    const none = await make([clip('회색.mp4', 0, 1_000)], { over: [image('빈 글자.png')] });
    expect(Math.abs(middle(pictureAt(none, 30, 3, 3)) - 126)).toBeLessThan(4);
  });

  it('소리를 정한 때에 섞는다. 영상보다 길어도 영상이 끝나면 끝난다', async () => {
    const sounds = [{ ...clip('짤.mp4', 0, 4_000, { speed: 2 }), atMs: 1_000 }];
    const file = await make([clip('방송.mp4', 0, 2_500, { volume: 0 })], { sounds });
    expect(soundIn(file, 0.1, 0.95).volume).toBeLessThan(0.01);
    expect(Math.abs(soundIn(file, 1.1, 2.4).tone - 880)).toBeLessThan(10);
    expect(soundSeconds(file)).toBeCloseTo(2.5, 1);
    expect(secondsShown(file)).toHaveLength(150);
  });

  it('소리만 있는 파일도 섞고, 화면이 없는 얹은 것은 소리만 쓴다', async () => {
    const { execFileSync } = await import('node:child_process');
    const tone = ['-f', 'lavfi', '-i', 'sine=frequency=880:duration=2'];
    execFileSync('ffmpeg', ['-v', 'error', ...tone, at('효과음.mp3')]);
    const sounds = [{ ...clip('효과음.mp3', 0, 1_000), atMs: 500 }];
    const file = await make([clip('소리 뺌.mp4', 0, 2_000)].map(quiet), { sounds });
    expect(Math.abs(soundIn(file, 0.7, 1.4).tone - 880)).toBeLessThan(10);
    expect(soundIn(file, 1.6, 1.95).volume).toBeLessThan(0.01);
  });

  it('글자 그림을 정한 때와 자리에 얹는다', async () => {
    const letters = {
      left: 340,
      top: 1_200,
      pictures: [
        { path: at('초록 글자.png'), startMs: 500, endMs: 1_000 },
        { path: at('초록 글자.png'), startMs: 1_500, endMs: 1_700 },
      ],
      blank: at('빈 글자.png'),
    };
    const file = await make([clip('어두움.mp4', 0, 2_000)], { letters });
    const green = (n: number) => colorAt(file, n, 0.5, 1_300 / 1_920)[1]! > 200;
    expect([0, 29, 30, 59, 60, 89, 90, 101, 102, 119].map(green)).toEqual([
      ...[false, false, true, true, false, false, true, true, false, false],
    ]);
    expect(colorAt(file, 45, 0.5, 0.5)[1]).toBeLessThan(10);
  });
});

/** 소리를 끈 클립. 소리가 없는 원본 대신 쓴다 */
const quiet = (one: ShortClip): ShortClip => ({ ...one, path: at('방송.mp4'), volume: 0 });

describe('까다로운 파일', () => {
  it('돌려 보라고 적힌 사진도 앱에서 보는 모양으로 넣는다', async () => {
    makeTurnedPhoto(at('사진.jpg'));
    expect(await readMedia(at('사진.jpg'))).toMatchObject({
      kind: 'image',
      width: 200,
      height: 400,
    });
    const photo = { ...clip('사진.jpg', 0, 500), still: 0 };
    const file = await make([photo]);
    expect(shapeOf(file)[0]).toContain('1080 1920');
  });

  it('화면보다 소리가 긴 파일의 끝에서 멈춰도 멈춘 화면이 빠지지 않는다', async () => {
    makeVideo(at('24장.mp4'), { seconds: 2, framesPerSecond: 24, tone: 300 });
    makeLongSound(at('24장.mp4'), at('소리가 긴.mp4'), 2.6);
    for (const [name, still] of [
      ['24장.mp4', 1_960],
      ['소리가 긴.mp4', 2_560],
    ] as const) {
      const held = { ...clip(name, 0, 1_000), still };
      const file = await make([held, clip('짤.mp4', 0, 500)]);
      expect(secondsShown(file).slice(0, 60)).toEqual(Array(60).fill(1));
      expect(secondsShown(file)).toHaveLength(90);
    }
  });

  it.each(['#ffffff', 'blur'])(
    '이어진 화면에 넣은 그림의 비치는 곳에는 배경(%s)이 보인다',
    async (background) => {
      const photo = {
        ...clip('비치는.png', 0, 200, { framing: { fit: 'whole', x: 0.5 } }),
        still: 0,
      };
      const file = await make([photo], { canvas: { ratio: '9:16', background } });
      const [r, g, b] = colorAt(file, 5, 0.5, 0.5);
      const wanted = background === 'blur' ? 0 : 255;
      for (const value of [r!, g!, b!]) expect(Math.abs(value - wanted)).toBeLessThan(6);
    },
  );

  it('한 장도 안 되게 짧은 클립이 있어도 나머지를 뽑는다', async () => {
    const tiny = clip('방송.mp4', 0, 150, { speed: 10, transition: { kind: 'fade', ms: 500 } });
    const file = await make([clip('짤.mp4', 0, 1_000), tiny, clip('방송.mp4', 0, 1_000)], {
      fps: 30,
    });
    expect(secondsShown(file).length).toBeGreaterThanOrEqual(60);
  });
});
