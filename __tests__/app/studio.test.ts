import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyBoard, fileClip, type Board, type Clip } from '@/core/edit';
import { EFFECTS, FIRST_AREA } from '@/core/effect';
import type { Pane } from '@/core/panes';
import { MOTIONS, TRANSITIONS } from '@/core/stage';
import { DEFAULT_STYLE } from '@/core/text';
import { at, effect, scene, text } from '../support/board';
import {
  button,
  choose,
  find,
  folder,
  page,
  programs,
  start,
  stop,
  until,
  watchShell,
} from '../support/app';
import {
  colorAt,
  makeBusyImage,
  makeImage,
  makeVideo,
  pictureAt,
  shapeOf,
  soundIn,
} from '../support/video';
import { fakeYap, say } from '../support/yap';

// 캡컷처럼 겹치고 꾸미는 편집을 진짜 앱에서 확인한다.

let videos: string;
const inVideos = (name: string) => join(videos, name);
beforeAll(async () => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-studio-'));
  // 옆으로 밝아지고 1초마다 달라지는 1분짜리 영상
  makeVideo(inVideos('방송.mp4'), {
    seconds: 60,
    size: '640x360',
    brightness: '30+25*mod(floor(T)\\,4)+110*X/W',
  });
  makeImage(inVideos('빨강.png'), 'red', '200x100');
  makeBusyImage(inVideos('무늬.png'));
  makeVideo(inVideos('음악.m4a'), { seconds: 20, output: ['-vn'] });
  await start();
  // 받아쓸 때는 0.8배로 늦춘 소리를 듣는다. 방송으로는 5초부터 한 말이다.
  fakeYap(programs, say(['이걸', 6.25, 6.75], ['이긴다고', 6.75, 7.5]));
  await find();
  await choose(inVideos('방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
});
afterAll(async () => {
  await stop();
  rmSync(videos, { recursive: true });
});

/** 재생하는 도중에 자리를 다시 맞춘 횟수를 센다. 맞출 때마다 소리가 끊긴다 */
function countSkips() {
  const skipped: string[] = [];
  const make = document.createElement.bind(document) as (tag: string) => HTMLElement;
  document.createElement = ((tag: string) => {
    const element = make(tag);
    if (element instanceof HTMLVideoElement) {
      element.addEventListener('seeking', () => !element.paused && skipped.push(element.src));
    }
    return element;
  }) as typeof document.createElement;
  const skipsOf = (part: string) => skipped.filter((src) => src.includes(part)).length;
  Object.assign(window, { skipsOf });
}

const list = (name: string) => page.getByRole('list', { name, exact: true }).getByRole('listitem');
const clips = () => list('타임라인');
const saved = (id: number) =>
  page.evaluate(async (edit) => (await window.lorecut.openEdit(edit))!.edit, id);
const press = (key: string) => page.keyboard.press(key);
const slider = (name: string) => page.getByRole('slider', { name, exact: true });

const open = async (more: Partial<Board>, name: string) => {
  const id = await page.evaluate(
    async ([board, title]) => {
      const edit = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(edit, { name: title, ...board });
      return edit;
    },
    [{ ...emptyBoard(), ...more }, name] as const,
  );
  await page.reload();
  await page.getByRole('list', { name: '편집본' }).getByText(name, { exact: true }).click();
  await until(async () => expect(await clips().count()).toBe(more.clips!.length));
  return id;
};
const importFiles = async (...names: string[]) =>
  (await page.evaluate((paths) => window.lorecut.addFiles(paths), names.map(inVideos)))!.added;

const shortFolder = () => join(folder, '짤', '숏츠');
const make = async (file: string) => {
  await button('내보내기').click();
  await button('MP4로 뽑기').click();
  // 다른 시험과 함께 돌면 뽑는 데 오래 걸린다.
  await vi.waitFor(() => expect(existsSync(join(shortFolder(), file))).toBe(true), 60_000);
  return join(shortFolder(), file);
};
/** 미리보기를 캔버스에서 그대로 꺼낸다. */
const preview = async (columns: number, rows: number) => {
  const png = await page
    .getByLabel('미리보기 화면')
    .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL().split(',')[1]!);
  writeFileSync(inVideos('미리보기.png'), Buffer.from(png, 'base64'));
  return pictureAt(inVideos('미리보기.png'), 0, columns, rows);
};
const seekTo = async (ms: number) => {
  await press('Home');
  await page
    .getByLabel('미리보기 화면')
    .evaluate(() => (document.activeElement as HTMLElement)?.blur());
  for (let i = 0; i < 40; i++) await press('ArrowUp');
  for (let i = 0; i < Math.floor(ms / 1_000); i++) await press('Shift+ArrowRight');
};
const farthest = (a: number[][], b: number[][]) =>
  Math.max(...a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!))));

/** 그 초의 미리보기와 뽑은 영상을 견줘서, 가장 많이 다른 칸의 밝기 차이를 돌려준다. */
const compare = async (
  name: string,
  more: Partial<Board>,
  seconds: number[],
  [columns, rows] = [9, 16],
) => {
  await open(more, name);
  const seen: number[][][] = [];
  for (const s of seconds) {
    await seekTo(s * 1_000);
    let last = -1;
    // 영상을 옮겨 가는 동안에는 앞의 화면이 남아 있다. 같은 화면이 두 번 나올 때까지 기다린다.
    await until(async () => {
      const now = await preview(columns, rows);
      const sum = now.flat().reduce((a, b) => a + b, 0);
      const isSame = sum === last;
      last = sum;
      expect(isSame).toBe(true);
    });
    await page.waitForTimeout(300);
    seen.push(await preview(columns, rows));
  }
  const file = await make(`${name}.mp4`);
  return seconds.map((s, i) => farthest(seen[i]!, pictureAt(file, s * 60, columns, rows)));
};

describe('뽑은 영상과 미리보기가 같다', () => {
  it('색, 확대, 뒤집기, 돌리기, 속도, 흐린 배경', async () => {
    const gaps = await compare(
      '꾸미기',
      {
        clips: [
          scene(1, 4, 6, { tone: { filter: 'vivid', brightness: 0.2 } }),
          scene(2, 9, 13, { speed: 2, framing: { fit: 'fill', x: 0.2, zoom: 1.5, mirror: true } }),
          scene(3, 20, 22, { framing: { fit: 'whole', x: 0.5, turn: 90, zoom: 0.8 } }),
          scene(4, 30, 32, { framing: { fit: 'whole', x: 0.5 } }),
        ],
        canvas: { ratio: '9:16', background: 'blur' },
      },
      [1, 3, 5, 7],
    );
    for (const gap of gaps) expect(gap).toBeLessThan(14);
  });

  it('게임과 캠 나눠 놓기', async () => {
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    const game = { x: 0.6, y: 0.1, width: 0.3, height: 0.9 };
    const cam = { x: 0.05, y: 0.55, width: 0.25, height: 0.4 };
    const stacked: Pane[] = [
      { from: game, to: { ...whole, y: 0.35, height: 0.65 } },
      { from: cam, to: { ...whole, height: 0.35 } },
    ];
    const floating: Pane[] = [
      { from: game, to: whole },
      { from: cam, to: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 } },
    ];
    const gaps = await compare(
      '나누기',
      {
        clips: [
          scene(1, 4, 6, { panes: stacked }),
          scene(2, 10, 12, { panes: floating, tone: { filter: 'vivid' }, speed: 1 }),
          scene(3, 21, 23, { panes: stacked, motion: 'zoomIn' }),
          { ...scene(4, 30, 32, { panes: floating }), still: 30_000 },
        ],
        canvas: { ratio: '9:16', background: 'blur' },
      },
      [1, 3, 5, 7],
    );
    for (const gap of gaps) expect(gap).toBeLessThan(14);
  });

  it('전환은 한가운데에서도, 움직임은 도중에도 같다', { timeout: 120_000 }, async () => {
    const kinds = TRANSITIONS.map(([kind]) => kind);
    const motions = MOTIONS.map(([motion]) => motion);
    const gaps = await compare(
      '전환',
      {
        clips: Array.from({ length: 8 }, (_, i) =>
          scene(i + 1, i * 5, i * 5 + 4, {
            ...(i > 0 && { transition: { kind: kinds[i - 1]!, ms: 2_000 } }),
            motion: motions[i],
          }),
        ),
      },
      // 1초마다 하나씩: 움직임의 한가운데와 전환의 한가운데
      [2, 5, 9, 13, 17, 21, 25, 29],
    );
    const named = Object.fromEntries(gaps.map((gap, i) => [kinds[i - 1] ?? 'motion', gap]));
    for (const [kind, gap] of Object.entries(named))
      expect([kind, gap < 16, gap]).toEqual([kind, true, gap]);
  });

  it('얹은 그림과 글자', async () => {
    const [image] = await importFiles('빨강.png');
    const red = {
      ...fileClip(image!),
      id: 9,
      framing: { fit: 'whole', x: 0.5, y: 0.1, zoom: 0.6 },
    };
    const gaps = await compare(
      '얹기',
      {
        clips: [scene(1, 4, 8)],
        over: [at({ ...red, opacity: 0.6 } as Clip, 0)],
        texts: [
          text(5, 1, 3, { text: '이걸 이긴다고 진짜로', y: 0.6 }),
          text(6, 1, 3, {
            text: '상자',
            y: 0.8,
            style: { ...DEFAULT_STYLE, box: '#ffffffff', color: '#000000', stroke: undefined },
          }),
        ],
      },
      [0, 2],
    );
    for (const gap of gaps) expect(gap).toBeLessThan(14);
  });
});

describe('장면 위에 씌우는 효과', () => {
  const tile = (name: string) =>
    page
      .getByRole('group', { name: '장면 위에 씌우기' })
      .getByRole('button', { name, exact: true });
  /** 얹은 화면을 가운데에 작게 */
  const small = { fit: 'whole', x: 0.5, y: 0.5, zoom: 0.5 } as const;
  /** 여러 색이 섞인 그림을 seconds초 동안 보여 주는 클립 */
  const busy = async (seconds: number) => {
    const [image] = await importFiles('무늬.png');
    const { startMs, ...still } = fileClip(image!);
    return { ...still, id: 1, startMs, endMs: startMs + seconds * 1_000 } as Clip;
  };

  it('모든 효과가 뽑은 영상과 미리보기에서 같다', { timeout: 180_000 }, async () => {
    const area = { x: 0.2, y: 0.3, width: 0.5, height: 0.35 };
    const shown: [name: string, effects: ReturnType<typeof effect>[]][] = [
      ...EFFECTS.map(({ kind, amount }, i): [string, ReturnType<typeof effect>[]] => [
        kind,
        [effect(i + 1, kind, 3 * i, 3 * i + 2, { amount })],
      ]),
    ];
    const next = 3 * shown.length;
    shown.push(['흐리게 일부', [effect(21, 'blur', next, next + 2, { amount: 1, area })]]);
    const behind = { amount: 1, sparesOver: true };
    shown.push(['얹은 화면 뒤만 흐리게', [effect(22, 'blur', next + 3, next + 5, behind)]]);
    shown.push([
      '모자이크 일부와 흑백',
      [
        effect(23, 'mosaic', next + 6, next + 8, { amount: 0.5, area }),
        effect(24, 'mono', next + 6, next + 8),
      ],
    ]);
    const seconds = shown.map((_, i) => 3 * i + 1);
    const board = {
      clips: [await busy(3 * shown.length)],
      over: [{ ...(await busy(2)), id: 90, framing: small, atMs: (next + 3) * 1_000 }],
      effects: shown.flatMap(([, effects]) => effects),
    };
    const gaps = await compare('효과', board, seconds, [36, 64]);
    const named = Object.fromEntries(shown.map(([name], i) => [name, gaps[i]!]));
    for (const [name, gap] of Object.entries(named))
      expect([name, gap < 12, gap]).toEqual([name, true, gap]);

    // 밝기만 봐서는 흑백인지 알 수 없다. 마지막에 본 화면은 흑백이다.
    const file = join(shortFolder(), '효과.mp4');
    for (const x of [0.1, 0.5, 0.9]) {
      for (const color of [
        colorAt(inVideos('미리보기.png'), 0, x, 0.5),
        colorAt(file, seconds.at(-1)! * 60, x, 0.5),
      ]) {
        expect(Math.max(...color) - Math.min(...color)).toBeLessThan(8);
      }
    }
  });

  it('고른 장면에 씌우고, 정도를 바꾸고, 길이를 줄이고, 되돌리고, 뺀다', async () => {
    const id = await open({ clips: [scene(1, 4, 8), scene(2, 20, 24)] }, '씌우기');
    const effects = async () => (await saved(id)).effects;
    await clips().nth(1).getByRole('button').click();
    await button('효과', true).click();
    await tile('흐리게').click();
    const first = { kind: 'blur', startMs: 4_000, endMs: 8_000, amount: 0.4 };
    await until(async () => expect(await effects()).toMatchObject([first]));
    expect(await list('효과').count()).toBe(1);

    await slider('흐림 정도').press('End');
    await until(async () => expect((await effects())[0]!.amount).toBe(1));
    await slider('끝').press('Shift+ArrowLeft');
    await until(async () => expect((await effects())[0]!.endMs).toBe(7_000));
    await press('Meta+KeyZ');
    await until(async () => expect((await effects())[0]!.endMs).toBe(8_000));
    // 한 번 더 눌러도 겹쳐 씌우지 않는다.
    await clips().nth(1).getByRole('button').click();
    await tile('흐리게').click();
    await page.waitForTimeout(300);
    expect(await effects()).toHaveLength(1);
    await press('Delete');
    await until(async () => expect(await effects()).toEqual([]));
    expect((await saved(id)).clips).toHaveLength(2);
  });

  it('고른 것이 없으면 보고 있는 곳에 씌우고, 페이드아웃은 장면의 끝에 들어간다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '그냥 씌우기');
    const spans = async () =>
      (await saved(id)).effects.map((e) => [e.kind, e.startMs / 1_000, e.endMs / 1_000]);
    await button('효과', true).click();
    for (let i = 0; i < 2; i++) await press('Shift+ArrowRight');
    await tile('모자이크').click();
    await until(async () => expect(await spans()).toEqual([['mosaic', 2, 5]]));
    await press('Escape');
    await tile('페이드아웃').click();
    await until(async () => expect((await spans())[1]).toEqual(['fadeOut', 9, 10]));
    // 씌운 것이 보이는 곳으로 간다.
    await until(async () =>
      expect(await page.locator('.timecode').textContent()).toMatch(/^0?0:09/),
    );
    // 끝에 서 있어도 다시 밝아지지 않는다.
    await press('ArrowDown');
    await until(async () => expect((await preview(1, 1))[0]![0]).toBeLessThan(24));
  });

  it('이어서 눌러도 모두 처음에 고른 장면에 씌운다', async () => {
    const id = await open({ clips: [scene(1, 4, 8), scene(2, 20, 26)] }, '이어서 씌우기');
    const spans = async () =>
      (await saved(id)).effects.map((e) => [e.kind, e.startMs / 1_000, e.endMs / 1_000]);
    await button('효과', true).click();
    await press('Meta+KeyA');
    for (const name of ['페이드인', '페이드아웃', '어둡게']) await tile(name).click();
    const three = [
      ['fadeIn', 0, 1],
      ['fadeOut', 9, 10],
      ['dim', 0, 10],
    ];
    await until(async () => expect(await spans()).toEqual(three));
    // 씌운 뒤에 길이를 고쳤으면 고친 자리를 따른다.
    await slider('끝').press('Shift+ArrowLeft');
    await until(async () => expect((await spans())[2]).toEqual(['dim', 0, 9]));
    await tile('흑백').click();
    await until(async () => expect((await spans())[3]).toEqual(['mono', 0, 9]));
  });

  it('뒤만 어둡게 하고 그 위의 짤은 그대로 둔다. 짤에도 씌울 수 있다', async () => {
    const [image] = await importFiles('빨강.png');
    const { startMs, ...red } = fileClip(image!);
    const over = [{ ...red, id: 5, startMs, endMs: startMs + 10_000, framing: small, atMs: 0 }];
    const id = await open({ clips: [scene(1, 4, 14)], over: over as Board['over'] }, '뒤만');
    const RED = 63;
    /** 짤이 놓인 곳과 그 바깥의 밝기 */
    const seen = async () => {
      const rows = await preview(9, 16);
      return { picture: rows[7]![4]!, around: rows[0]![0]! };
    };
    await until(async () => expect(Math.abs((await seen()).picture - RED)).toBeLessThan(4));
    await clips().first().getByRole('button').click();
    await button('효과', true).click();
    await tile('어둡게').click();
    await until(async () => expect((await saved(id)).effects[0]!.sparesOver).toBe(true));
    await slider('어두운 정도').press('End');
    await until(async () => expect((await seen()).around).toBeLessThan(24));
    expect(Math.abs((await seen()).picture - RED)).toBeLessThan(4);
    await page.getByLabel('얹은 화면에도 씌우기').check();
    await until(async () => expect((await seen()).picture).toBeLessThan(24));
    expect((await saved(id)).effects[0]).not.toHaveProperty('sparesOver');
  });

  it('일부만 가리고, 화면에서 네모를 끌어 옮기고 키운다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '일부만');
    const area = async () => (await saved(id)).effects[0]!.area;
    await clips().first().getByRole('button').click();
    await button('효과', true).click();
    await tile('모자이크').click();
    await button('일부만', true).click();
    await until(async () => expect(await area()).toEqual(FIRST_AREA));

    const stage = (await page.getByLabel('미리보기 화면').boundingBox())!;
    const drag = async (x: number, y: number, dx: number, dy: number) => {
      const [fromX, fromY] = [stage.x + stage.width * x, stage.y + stage.height * y];
      await page.mouse.move(fromX, fromY);
      await page.mouse.down();
      const to = [fromX + stage.width * dx, fromY + stage.height * dy] as const;
      await page.mouse.move(...to, { steps: 4 });
      await page.mouse.up();
    };
    await drag(0.5, 0.5, 0.1, -0.2);
    await until(async () => {
      expect((await area())!.x).toBeCloseTo(FIRST_AREA.x + 0.1, 1);
      expect((await area())!.y).toBeCloseTo(FIRST_AREA.y - 0.2, 1);
    });
    const moved = (await area())!;
    await drag(moved.x + moved.width, moved.y + moved.height, 0.1, 0.1);
    await until(async () => expect((await area())!.width).toBeCloseTo(moved.width + 0.1, 1));
    expect((await area())!.height).toBeCloseTo(moved.height + 0.1, 1);
    expect((await area())!.x).toBe(moved.x);

    // 자판으로도 맞출 수 있다.
    await slider('너비').press('Home');
    await until(async () => expect((await area())!.width).toBeLessThan(0.1));
    await button('화면 전체', true).click();
    await until(async () => expect(await area()).toBeUndefined());
  });

  it('타임라인에서 끌어 옮기고, 복사해 붙이고, 나누고, 모두 골라 뺀다', async () => {
    const effects = [effect(9, 'blur', 1, 3, { amount: 0.7 })];
    const id = await open({ clips: [scene(1, 4, 14)], effects }, '효과 끌기');
    const spans = async () =>
      (await saved(id)).effects.map((e) => [e.startMs, e.endMs].map((ms) => ms / 1_000));
    const bar = (await list('효과').first().boundingBox())!;
    const second = (await clips().first().boundingBox())!.width / 10;
    const [x, y] = [bar.x + bar.width / 2, bar.y + bar.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 2 * second, y, { steps: 4 });
    await page.mouse.up();
    await until(async () => expect((await spans())[0]![0]).toBeCloseTo(3, 1));
    const [from, to] = (await spans())[0]!;
    expect(to! - from!).toBeCloseTo(2, 3);

    await press('Meta+KeyC');
    await press('Home');
    for (let i = 0; i < 40; i++) await press('ArrowUp');
    for (let i = 0; i < 6; i++) await press('Shift+ArrowRight');
    await press('Meta+KeyV');
    await until(async () =>
      expect(await spans()).toEqual([
        [from, to],
        [6, 8],
      ]),
    );
    expect((await saved(id)).effects[1]).toMatchObject({ kind: 'blur', amount: 0.7 });
    await press('Shift+ArrowRight');
    await press('Meta+KeyB');
    await until(async () =>
      expect(await spans()).toEqual([
        [from, to],
        [6, 7],
        [7, 8],
      ]),
    );
    await press('Meta+KeyA');
    await press('Delete');
    await until(async () => expect(await saved(id)).toMatchObject({ clips: [], effects: [] }));
  });

  it('얹은 화면은 서서히 나타나고 사라지게 할 수 있다', async () => {
    const over = [at(scene(2, 20, 24), 1)];
    const id = await open({ clips: [scene(1, 4, 14)], over }, '짤 페이드');
    await list('얹은 화면').first().getByRole('button').click();
    await slider('서서히 나타나기').press('End');
    await slider('서서히 사라지기').press('ArrowRight');
    await until(async () =>
      expect((await saved(id)).over[0]).toMatchObject({ appearMs: 3_000, vanishMs: 100 }),
    );
    await clips().first().getByRole('button').click();
    expect(await slider('서서히 나타나기').count()).toBe(0);
  });
});

describe('게임과 캠 나눠 놓기', () => {
  const pane = (name: string) => button(`${name}으로 쓸 곳`);
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
    await page.mouse.up();
  };
  const middleOf = async (name: string) => {
    const box = (await pane(name).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  it('캠 위를 고르고 네모를 끌어 맞춘다. 되돌리면 처음으로 돌아간다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '캠 맞추기');
    const camOf = async () => (await saved(id)).clips[0]!.panes?.[1];
    await clips().first().getByRole('button').click();
    await button('캠 위').click();
    await until(async () => expect((await camOf())?.to).toMatchObject({ y: 0, height: 0.35 }));
    const first = (await camOf())!;

    await drag(await middleOf('캠'), 60, -30);
    await until(async () => expect((await camOf())!.from.x).toBeGreaterThan(first.from.x + 0.1));
    const moved = (await camOf())!;
    expect(moved.from.y).toBeLessThan(first.from.y);
    expect(moved.from.width).toBeCloseTo(first.from.width, 3);

    // 오른쪽 아래 모서리를 끌면 커진다.
    const box = (await pane('캠').boundingBox())!;
    await drag({ x: box.x + box.width - 3, y: box.y + box.height - 3 }, 25, 20);
    await until(async () =>
      expect((await camOf())!.from.width).toBeGreaterThan(moved.from.width + 0.05),
    );
    expect((await camOf())!.from.x).toBeCloseTo(moved.from.x, 2);

    // 한 번에 하나씩 되돌아간다.
    await press('Meta+KeyZ');
    await until(async () => expect(await camOf()).toEqual(moved));
    await press('Meta+KeyZ');
    await press('Meta+KeyZ');
    await until(async () => expect((await saved(id)).clips[0]).not.toHaveProperty('panes'));
  });

  it('자판으로도 옮기고 키운다. 클립이나 재생 위치는 건드리지 않는다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '자판으로 맞추기');
    const camOf = async () => (await saved(id)).clips[0]!.panes![1]!.from;
    await clips().first().getByRole('button').click();
    await button('캠 아래').click();
    await until(async () => expect((await saved(id)).clips[0]!.panes).toHaveLength(2));
    const before = await camOf();
    const time = await page.locator('.timecode').textContent();
    await pane('캠').focus();
    for (let i = 0; i < 5; i++) await press('ArrowRight');
    await until(async () => expect((await camOf()).x).toBeCloseTo(before.x + 0.05, 2));
    await press('Shift+ArrowUp');
    await until(async () => expect((await camOf()).width).toBeCloseTo(before.width + 0.02, 2));
    expect(await page.locator('.timecode').textContent()).toBe(time);
    expect(await clips().count()).toBe(1);
  });

  it('미리보기에서 게임을 끌면 게임만 움직인다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '화면에서 끌기');
    await clips().first().getByRole('button').click();
    await button('캠 위').click();
    await until(async () => expect((await saved(id)).clips[0]!.panes).toHaveLength(2));
    const [game, cam] = (await saved(id)).clips[0]!.panes!;
    const box = (await page.getByLabel('미리보기 화면').boundingBox())!;
    await drag({ x: box.x + box.width / 2, y: box.y + box.height * 0.8 }, 40, 0);
    await until(async () =>
      expect((await saved(id)).clips[0]!.panes![0]!.from.x).toBeLessThan(game!.from.x - 0.02),
    );
    expect((await saved(id)).clips[0]!.panes![1]).toEqual(cam);
  });

  it('같은 채널의 다른 편집본에서도 맞춰 둔 곳에서 시작한다', async () => {
    const first = await open({ clips: [scene(1, 4, 14)] }, '맞춘 편집본');
    await clips().first().getByRole('button').click();
    await button('캠 위').click();
    await until(async () => expect((await saved(first)).clips[0]!.panes).toHaveLength(2));
    await drag(await middleOf('캠'), 80, -40);
    await until(async () =>
      expect((await saved(first)).clips[0]!.panes![1]!.from.x).toBeGreaterThan(0.1),
    );
    const mine = (await saved(first)).clips[0]!.panes!;
    const next = await open({ clips: [scene(1, 24, 30)] }, '다음 편집본');
    await clips().first().getByRole('button').click();
    await button('캠 위').click();
    await until(async () => expect((await saved(next)).clips[0]!.panes).toEqual(mine));
  });

  it('나눈 화면에서는 돌리기와 뒤집기를 할 수 없고, 얹은 화면은 나눌 수 없다', async () => {
    await open({ clips: [scene(1, 4, 14)], over: [at(scene(2, 20, 24), 1)] }, '못 하는 것');
    await clips().first().getByRole('button').click();
    await button('캠 작게').click();
    await until(async () => expect(await pane('게임').count()).toBe(1));
    expect(await button('뒤집기').isDisabled()).toBe(true);
    await list('얹은 화면').first().getByRole('button').click();
    await until(async () => expect(await button('캠 위').count()).toBe(0));
    expect(await button('뒤집기').isDisabled()).toBe(false);
  });
});

describe('여러 줄 편집', () => {
  it.each(['9:16', '16:9', '1:1'] as const)(
    '%s 화면이 미리보기 칸 한가운데에 잘리지 않고 나온다',
    async (ratio) => {
      await open(
        { clips: [scene(1, 4, 14)], canvas: { ratio, background: '#000000' } },
        `가운데 ${ratio}`,
      );
      const area = (await page.getByLabel('미리보기', { exact: true }).boundingBox())!;
      const short = (await page.getByLabel('미리보기 화면').boundingBox())!;
      expect(short.x).toBeGreaterThanOrEqual(area.x);
      expect(short.y).toBeGreaterThanOrEqual(area.y);
      expect(short.y + short.height).toBeLessThan(area.y + area.height);
      const middle = (box: typeof area) => box.x + box.width / 2;
      expect(Math.abs(middle(short) - middle(area))).toBeLessThan(2);
    },
  );

  it('글자를 넣어 고치고, 화면에서 끌어 옮긴다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '글자');
    await button('텍스트', true).click();
    await button('글자 넣기').click();
    await until(async () => expect(await list('글자').count()).toBe(1));
    await page.getByLabel('글자 내용').fill('와 미쳤다');
    await page.getByLabel('글자 내용').blur();
    await until(async () => expect((await saved(id)).texts[0]!.text).toBe('와 미쳤다'));

    const box = (await page.getByLabel('미리보기 화면').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + box.height * 0.3, { steps: 4 });
    await page.mouse.up();
    await until(async () => expect((await saved(id)).texts[0]!.y).toBeCloseTo(0.8, 1));
    // 옆으로는 조금도 움직이지 않는다.
    expect((await saved(id)).texts[0]!.x).toBe(0.5);

    await press('Meta+KeyZ');
    await until(async () => expect((await saved(id)).texts[0]!.y).toBe(0.5));
  });

  it('앞의 장면을 빼면 글자가 아래 장면을 따라 당겨진다. 연결을 끄면 그대로 있다', async () => {
    const parts = { clips: [scene(1, 4, 6), scene(2, 20, 24)], texts: [text(5, 3, 4)] };
    const id = await open(parts, '따라가기');
    await clips().nth(0).getByRole('button').click();
    await press('Delete');
    await until(async () => expect((await saved(id)).texts[0]).toMatchObject({ startMs: 1_000 }));
    await press('Meta+KeyZ');
    await button('얹은 것이 장면을 따라가기').click();
    await clips().nth(0).getByRole('button').click();
    await press('Delete');
    await until(async () => expect((await saved(id)).clips).toHaveLength(1));
    expect((await saved(id)).texts[0]).toMatchObject({ startMs: 3_000 });
  });

  it('이어진 화면을 위로 끌면 얹히고, 아래로 끌면 다시 끼워진다', async () => {
    const id = await open({ clips: [scene(1, 4, 10), scene(2, 20, 24)] }, '얹고 내리기');
    const box = (await clips().nth(1).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + 10];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y - 50, { steps: 4 });
    await page.mouse.up();
    await until(async () => expect((await saved(id)).over.map((c) => c.id)).toEqual([2]));
    expect((await saved(id)).clips.map((c) => c.id)).toEqual([1]);

    const lifted = (await list('얹은 화면').first().boundingBox())!;
    const main = (await clips().first().boundingBox())!;
    await page.mouse.move(lifted.x + 20, lifted.y + 8);
    await page.mouse.down();
    await page.mouse.move(main.x + 4, main.y + 20, { steps: 4 });
    await page.mouse.up();
    await until(async () => expect((await saved(id)).clips.map((c) => c.id)).toEqual([2, 1]));
  });

  it('속도, 소리, 전환, 필터, 움직임을 골라 입힌다', async () => {
    const id = await open({ clips: [scene(1, 4, 8), scene(2, 20, 24)] }, '입히기');
    await clips().nth(1).getByRole('button').click();
    await button('속도', true).click();
    await button('2배').click();
    await until(async () => expect((await saved(id)).clips[1]!.speed).toBe(2));
    await button('소리', true).click();
    await slider('소리 크기').press('End');
    await until(async () => expect((await saved(id)).clips[1]!.volume).toBe(3));
    await button('전환', true).click();
    await button('번쩍').click();
    await button('필터', true).click();
    await button('필름').click();
    await button('효과', true).click();
    await button('흔들기').click();
    await until(async () =>
      expect((await saved(id)).clips[1]).toMatchObject({
        transition: { kind: 'white', ms: 500 },
        tone: { filter: 'film' },
        motion: 'shake',
      }),
    );
    expect((await saved(id)).clips[0]).not.toHaveProperty('tone');
  });

  it('자르고, 복제하고, 멈춘 화면을 넣고, 소리를 떼어 낸다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '단축키');
    const spans = async () =>
      (await saved(id)).clips.map((c) => [c.startMs / 1_000, c.endMs / 1_000]);
    for (let i = 0; i < 3; i++) await press('Shift+ArrowRight');
    await press('KeyQ');
    await until(async () => expect(await spans()).toEqual([[7, 14]]));
    for (let i = 0; i < 4; i++) await press('Shift+ArrowRight');
    await press('KeyW');
    await until(async () => expect(await spans()).toEqual([[7, 11]]));
    await press('Meta+KeyD');
    await until(async () => expect((await spans()).length).toBe(2));
    await press('Meta+Shift+KeyS');
    await until(async () => expect((await saved(id)).sounds).toHaveLength(1));
    expect((await saved(id)).clips[1]!.volume).toBe(0);
    await button('멈춘 화면 넣기').click();
    await until(async () =>
      expect((await saved(id)).clips.filter((c) => c.still !== undefined)).toHaveLength(1),
    );
  });

  it('가져온 음악을 깔고 가로 영상으로 뽑는다', async () => {
    await importFiles('음악.m4a');
    const id = await open({ clips: [scene(1, 4, 6, { volume: 0 })] }, '음악');
    await button('오디오', true).click();
    await button('‘음악.m4a’ 깔기').click();
    await until(async () => expect((await saved(id)).sounds).toHaveLength(1));
    await page.getByLabel('화면 비율').selectOption('16:9');
    await button('내보내기').click();
    await button('720p').click();
    await button('30장').click();
    await button('MP4로 뽑기').click();
    const file = join(shortFolder(), '음악.mp4');
    await until(() => expect(existsSync(file)).toBe(true));
    expect(shapeOf(file)[0]).toBe('h264 1280 720 30/1');
    expect(soundIn(file, 0.5, 1.5).volume).toBeGreaterThan(-40);
  });

  it('짧은 조각이 많아도 깔아 둔 음악이 끊기지 않고 이어진다', async () => {
    await page.addInitScript(countSkips);
    const [music] = await importFiles('음악.m4a');
    const pieces = Array.from({ length: 20 }, (_, i) => scene(i + 1, i * 2 + 1, i * 2 + 1.6));
    const sounds = [at({ id: 90, ...fileClip(music!) } as Clip, 0)];
    await open({ clips: pieces, sounds }, '조각 재생');
    await button('재생', true).click();
    await button('멈춤', true).waitFor();
    await button('재생', true).waitFor({ timeout: 40_000 });
    const skips = await page.evaluate(
      (id) => (window as never as { skipsOf: (part: string) => number }).skipsOf(`file/${id}`),
      music!.id,
    );
    expect(skips).toBeLessThan(3);
  });

  it('클립이 바뀌기 바로 앞에서 재생해도 다음 클립은 처음부터 나온다', async () => {
    await open({ clips: [scene(1, 1, 4), scene(2, 20, 23)] }, '경계 앞');
    await press('ArrowDown');
    for (let i = 0; i < 4; i++) await press('ArrowLeft');
    const stage = page.getByLabel('미리보기 화면');
    await until(async () => expect(await stage.getAttribute('data-at')).toBe('3.867'));
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const seen: number[] = [];
      Object.assign(window, { seen });
      const run = () => {
        seen.push(Number(canvas.dataset.at));
        requestAnimationFrame(run);
      };
      run();
    });
    await button('재생', true).click();
    const first = () =>
      page.evaluate(() => (window as never as { seen: number[] }).seen.find((s) => s > 19.9));
    await until(async () => expect(await first()).toBeDefined());
    expect(await first()).toBeLessThan(20.04);
  });

  it('쓰던 글자는 다른 곳을 누르지 않고 화면을 다시 열어도 남는다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)], texts: [text(5, 0, 5)] }, '쓰는 중');
    await list('글자').first().getByRole('button').click();
    await page.getByLabel('글자 내용').fill('아직 쓰는 중');
    await page.reload();
    await until(async () => expect((await saved(id)).texts[0]!.text).toBe('아직 쓰는 중'));
  });

  it('쓰는 동안 파일이 들어와도 쓰던 글자가 사라지지 않는다', async () => {
    await open({ clips: [scene(1, 4, 14)], texts: [text(5, 0, 5)] }, '쓰는데 파일');
    await button('파일', true).click();
    await choose(inVideos('빨강.png'));
    await button('가져오기').click();
    await until(async () => expect(await list('넣을 파일').count()).toBeGreaterThan(0));
    await list('글자').first().getByRole('button').click();
    await page.getByLabel('글자 내용').fill('쓰는 중');
    // 초점을 옮기지 않고 가져오기를 누른다.
    await button('가져오기').evaluate((it) => (it as HTMLElement).click());
    await page.waitForTimeout(700);
    expect(await page.getByLabel('글자 내용').inputValue()).toBe('쓰는 중');
  });

  it('창은 Esc로 닫히고, 뽑는 동안에는 단축키로도 또 뽑지 않는다', async () => {
    await open({ clips: [scene(1, 0, 50)] }, '한 번만');
    await press('Meta+KeyE');
    const dialog = page.getByRole('dialog');
    await until(async () => expect(await dialog.count()).toBe(1));
    await press('Escape');
    await until(async () => expect(await dialog.count()).toBe(0));
    await button('내보내기').click();
    await button('MP4로 뽑기').click();
    await until(async () => expect(await button('그만두기').count()).toBe(1));
    await press('Meta+KeyE');
    await page.waitForTimeout(300);
    expect(await dialog.count()).toBe(0);
    await button('그만두기').click();
    await until(async () => expect(await button('그만두기').count()).toBe(0));
  });

  it('받아쓴 말로 자막을 만들고, 고치고, SRT로 저장한다', async () => {
    const id = await open({ clips: [scene(1, 4, 14)] }, '자막');
    await button('자막', true).click();
    await until(async () => expect(await button('말로 자막 만들기').isDisabled()).toBe(false));
    await button('말로 자막 만들기').click();
    await until(async () => expect(await list('자막 목록').count()).toBeGreaterThan(0));
    await list('자막 목록').first().getByRole('textbox').fill('이걸 진짜 이겨');
    await list('자막 목록').first().getByRole('textbox').press('Enter');
    await until(async () => expect((await saved(id)).texts[0]!.text).toBe('이걸 진짜 이겨'));

    const asked = await watchShell();
    await button('내보내기').click();
    await button('자막 파일(SRT) 저장').click();
    await until(async () => expect(await asked()).toHaveLength(1));
    const [srt] = readdirSync(shortFolder()).filter((name) => name.endsWith('.srt'));
    expect(readFileSync(join(shortFolder(), srt!), 'utf8')).toContain('이걸 진짜 이겨');
  });
});
