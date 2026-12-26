import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyBoard, type Board } from '@/core/edit';
import { button, choose, find, page, programs, start, stop, until } from '../support/app';
import { scene } from '../support/board';
import { makeVideo } from '../support/video';
import { fakeTalk } from '../support/yap';

// 받아쓴 글을 지워 영상을 자르고, 말 없는 곳을 줄이는 것을 진짜 앱에서 확인한다.

let videos: string;
beforeAll(async () => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-script-'));
  const said = [
    [5, 6.4],
    [10, 10.9],
    [16, 16.4],
  ];
  // 12.5초부터 1초 동안은 말 없이 웃는다.
  const loud = [...said, [12.5, 13.5]].map(([from, to]) => `between(t,${from},${to})`);
  makeVideo(join(videos, '방송.mp4'), {
    seconds: 40,
    size: '320x180',
    loudness: `0.02+0.5*(${loud.join('+')})`,
  });
  await start();
  fakeTalk(programs, 40, [
    ['오늘 진짜 이겼다', 5],
    ['레전드 장면', 10],
    ['가자', 16],
    ['아 씨발 뭐야', 22],
  ]);
  await page.addInitScript(rememberSound);
  await find();
  await choose(join(videos, '방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
  await until(async () =>
    expect((await page.evaluate(() => window.lorecut.speech(1))).percent).toBe(100),
  );
});
afterAll(async () => {
  await stop();
  rmSync(videos, { recursive: true });
});

/** 앱이 만드는 재생기와 삐 소리를 기억해 두고, 지금 얼마나 크게 나는지 읽는 함수를 만든다. */
function rememberSound() {
  const videos: HTMLVideoElement[] = [];
  const tones: GainNode[] = [];
  const make = document.createElement.bind(document) as (tag: string) => HTMLElement;
  document.createElement = ((tag: string) => {
    const element = make(tag);
    if (element instanceof HTMLVideoElement) videos.push(element);
    return element;
  }) as typeof document.createElement;
  const createGain = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function (this: AudioContext) {
    const node = createGain.call(this);
    tones.push(node);
    return node;
  };
  const heard = () => {
    const playing = videos.find((video) => !video.paused);
    return playing && [playing.currentTime, playing.volume, tones[0]?.gain.value ?? 0];
  };
  Object.assign(window, { heard });
}

const saved = (id: number) =>
  page.evaluate(async (edit) => (await window.lorecut.openEdit(edit))!.edit, id);
const press = (key: string) => page.keyboard.press(key);
const word = (name: string) => page.getByRole('option', { name, exact: true });
const words = () => page.getByRole('listbox', { name: '대본' }).getByRole('option');
const quiet = () => page.getByRole('list', { name: '말 없는 곳' }).getByRole('listitem');
const time = () => page.locator('.timecode b').textContent();

/** 4초부터 18초까지 넣은 편집본의 대본을 연다. */
const open = async (name: string, more: Partial<Board> = {}) => {
  const id = await page.evaluate(
    async ([board, title]) => {
      const edit = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(edit, { name: title, ...board });
      return edit;
    },
    [{ ...emptyBoard([scene(1, 4, 18)]), ...more }, name] as const,
  );
  await page.reload();
  await page.getByRole('list', { name: '편집본' }).getByText(name, { exact: true }).click();
  await button('대본', true).click();
  await until(async () => expect(await words().count()).toBeGreaterThan(3));
  const cuts = async () =>
    (await saved(id)).clips.map((c) => [c.startMs / 1_000, c.endMs / 1_000] as const);
  return { id, cuts };
};

describe('글로 자르기', () => {
  it('낱말을 누르면 그곳을 보고, 지우면 그 말만 빠진다. 되돌리면 다시 나온다', async () => {
    const { cuts } = await open('낱말 하나');
    expect(await words().allTextContents()).toEqual([
      ...['0.9초', '오늘', '진짜', '이겼다', '3.4초', '레전드', '장면', '4.9초', '가자', '1.5초'],
    ]);
    await word('진짜').click();
    await until(async () => expect(await time()).toBe('0:01.5'));
    await press('Delete');
    await until(async () =>
      expect(await cuts()).toEqual([
        [4, 5.4],
        [5.9, 18],
      ]),
    );
    expect(await word('진짜').count()).toBe(0);
    // 자른 자리에 서 있어서 바로 틀어 볼 수 있다.
    expect(await time()).toBe('0:01.4');
    await press('Meta+KeyZ');
    await until(async () => expect(await cuts()).toEqual([[4, 18]]));
    await until(async () => expect(await word('진짜').count()).toBe(1));
  });

  it('끌어서 여러 낱말을 고르고 버튼으로 자른다', async () => {
    const { cuts } = await open('끌어서 고르기');
    const from = (await word('레전드').boundingBox())!;
    const to = (await word('장면').boundingBox())!;
    await page.mouse.move(from.x + 4, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await word('레전드').getAttribute('aria-selected')).toBe('true');
    expect(await word('장면').getAttribute('aria-selected')).toBe('true');
    expect(await word('이겼다').getAttribute('aria-selected')).toBe('false');
    await button('고른 말 자르기').click();
    await until(async () =>
      expect(await cuts()).toEqual([
        [4, 9.9],
        [11, 18],
      ]),
    );
  });

  it('자판으로 옮기고 넓혀 고른다. 재생 위치의 단축키와 섞이지 않는다', async () => {
    const { id, cuts } = await open('자판으로 고르기');
    await word('오늘').click();
    await press('ArrowRight');
    await until(async () => expect(await time()).toBe('0:01.5'));
    await press('Shift+ArrowRight');
    expect(await word('이겼다').getAttribute('aria-selected')).toBe('true');
    expect(await word('오늘').getAttribute('aria-selected')).toBe('false');
    await press('Backspace');
    await until(async () =>
      expect(await cuts()).toEqual([
        [4, 5.4],
        [6.5, 18],
      ]),
    );
    // 고른 말이 없으면 지우기 단축키가 클립을 빼지 않는다.
    await press('Backspace');
    await page.waitForTimeout(300);
    expect((await saved(id)).clips).toHaveLength(2);
  });

  it('재생하는 동안 지금 하는 말이 표시된다', async () => {
    await open('따라가기');
    await word('레전드').click();
    await press('Space');
    await until(async () => expect(await words().and(page.locator('[data-now]')).count()).toBe(1));
    await until(async () =>
      expect(await page.locator('[data-now]').textContent()).toMatch(/장면|4\.9초/),
    );
    await press('Space');
  });
});

describe('삐 소리로 덮기', () => {
  const bleepsIn = async (id: number) =>
    (await saved(id)).clips[0]!.bleeps?.map((b) => [b.startMs / 1_000, b.endMs / 1_000]);

  it('고른 말을 덮으면 그 말 대신 삐 소리가 나고, 다시 풀 수 있다', async () => {
    const { id } = await open('삐 넣기');
    await word('진짜').click();
    await button('삐 넣기', true).click();
    await until(async () => expect(await bleepsIn(id)).toEqual([[5.45, 5.95]]));
    const covered = words().and(page.locator('[data-bleeped]'));
    expect(await covered.textContent()).toBe('진짜');
    expect(await page.locator('.clip .bleep').count()).toBe(1);

    await word('오늘').click();
    await press('Space');
    const heard = await page.evaluate(async () => {
      const list: number[][] = [];
      const { heard: now } = window as unknown as { heard: () => number[] | undefined };
      while ((list.at(-1)?.[0] ?? 0) < 6.4) {
        const one = now();
        if (one) list.push(one);
        await new Promise((done) => setTimeout(done, 10));
      }
      return list;
    });
    await press('Space');
    const during = (from: number, to: number) =>
      heard.filter(([atS]) => from < atS! && atS! < to).map(([, volume, tone]) => [volume, tone]);
    expect(during(5.55, 5.9).length).toBeGreaterThan(5);
    for (const [volume, tone] of during(5.55, 5.9)) {
      expect(volume).toBe(0);
      expect(tone).toBeCloseTo(0.15);
    }
    for (const sound of [...during(5.05, 5.4), ...during(6.05, 6.4)]) expect(sound).toEqual([1, 0]);

    await covered.click();
    await button('삐 빼기', true).click();
    await until(async () => expect(await bleepsIn(id)).toBeUndefined());
    // 고른 것이 그대로 남아서 바로 다시 넣을 수 있다.
    await button('삐 넣기', true).click();
    await until(async () => expect(await bleepsIn(id)).toHaveLength(1));
  });

  it('거친 말을 찾아 한 번에 덮는다. 자막을 만들면 거기서도 가려진다', async () => {
    const { id } = await open('거친 말', emptyBoard([scene(1, 20, 26)]));
    await button('거친 말 1곳에 삐 넣기').click();
    await until(async () => expect(await bleepsIn(id)).toEqual([[22.45, 22.95]]));
    expect(await button(/거친 말/).count()).toBe(0);
    await button('자막', true).click();
    await button('말로 자막 만들기').click();
    await until(async () => expect((await saved(id)).texts[0]?.text).toBe('아 ** 뭐야'));
  });
});

describe('말 없는 곳 줄이기', () => {
  it('쉰 곳을 골라 한 번에 줄인다. 큰 소리가 난 곳은 처음부터 빼 둔다', async () => {
    const { cuts } = await open('말 없는 곳');
    await button('말 없는 곳 줄이기').click();
    await until(async () => expect(await quiet().count()).toBe(3));
    expect(await quiet().allInnerTexts()).toEqual([
      expect.stringContaining('3.4초'),
      expect.stringMatching(/4\.9초\s*소리 있음/),
      expect.stringContaining('1.5초'),
    ]);
    const isChosen = async () =>
      Promise.all((await quiet().getByRole('checkbox').all()).map((box) => box.isChecked()));
    expect(await isChosen()).toEqual([true, false, true]);
    await quiet().nth(0).getByRole('button').click();
    await until(async () => expect(await time()).toBe('0:02.5'));
    await button('2곳 줄이기').click();
    await until(async () =>
      expect(await cuts()).toEqual([
        [4, 6.5],
        [9.9, 16.5],
      ]),
    );
    // 한 번에 되돌아간다.
    await press('Meta+KeyZ');
    await until(async () => expect(await cuts()).toEqual([[4, 18]]));
  });

  it('얼마나 쉬면 줄일지 고르고, 하나씩 빼거나 모두 고른다', async () => {
    const { cuts } = await open('길이 고르기');
    await button('말 없는 곳 줄이기').click();
    await button('0.5초 넘게').click();
    await until(async () => expect(await quiet().count()).toBe(4));
    await button('2초 넘게').click();
    await until(async () => expect(await quiet().count()).toBe(2));
    await page.getByRole('checkbox', { name: '모두 고르기' }).check();
    await quiet().nth(0).getByRole('checkbox').uncheck();
    await button('1곳 줄이기').click();
    await until(async () =>
      expect(await cuts()).toEqual([
        [4, 11],
        [15.9, 18],
      ]),
    );
  });
});
