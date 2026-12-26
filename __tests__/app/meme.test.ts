import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  app,
  button,
  candidates,
  choose,
  find,
  folder,
  inReplay,
  isInSight,
  page,
  pageLoads,
  reopen,
  start,
  stop,
  until,
  watch,
  watchShell,
} from '../support/app';
import { makeVideo, secondsShown } from '../support/video';

let videos: string;
/** 가짜 방송과 길이가 같은 영상 */
let whole: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-videos-'));
  whole = join(videos, '젤리컵 방송.mp4');
  makeVideo(whole, { seconds: 3_600, framesPerSecond: 2, output: ['-an'] });
});
afterAll(() => rmSync(videos, { recursive: true }));

beforeEach(async () => {
  await start();
  await find();
});
afterEach(stop);

const link = async (path = whole) => {
  await choose(path);
  await button('영상 파일 연결').first().click();
  await until(async () => expect(await fileVideo().count()).toBe(1));
};

const fileVideo = () => page.locator('.stage video');
const readVideo = <T>(read: (video: HTMLVideoElement) => T) =>
  fileVideo().evaluate(read as (element: Element) => T);
/** 파일의 재생 위치(초). 멈춰 있으면 null */
const fileAt = () => readVideo((video) => (video.paused ? null : video.currentTime));

const handle = (name: '시작' | '끝') => page.getByRole('slider', { name });
const timeOf = (name: '시작' | '끝') => handle(name).getAttribute('aria-valuetext');
const secondsOf = async (name: '시작' | '끝') =>
  Number(await handle(name).getAttribute('aria-valuenow')) / 1_000;
const memeFolder = () => join(folder, '짤');
const saveMeme = async (name: string, tags?: string) => {
  await page.getByLabel('이름').fill(name);
  if (tags !== undefined) await page.getByLabel('태그').fill(tags);
  await button('짤로 저장').click();
  await until(async () => expect(await page.getByText(/저장했어요/).count()).toBe(1));
};
const cards = () => page.getByRole('list', { name: '짤' }).getByRole('listitem');

describe('영상 파일 연결', () => {
  it('연결하면 광고 없이 그 파일로 재생하고, 앱을 껐다 켜도 연결이 남아 있다', async () => {
    await link();
    await watch(0);
    await until(async () => {
      const at = await fileAt();
      expect(at).toBeGreaterThanOrEqual(1_180);
      expect(at).toBeLessThan(1_190);
    });
    await until(async () => expect(await page.getByText(/0:19:4\d 재생 중/).count()).toBe(1));
    expect(pageLoads()).toBe(0);

    await reopen();
    expect(await page.getByText('젤리컵 방송.mp4').count()).toBe(1);
    await watch(1);
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(2_980));
  });

  it('다시보기 페이지로 보다가 연결하면 보던 곳에서 이어진다', async () => {
    await watch(0);
    await until(async () => expect(await page.getByText(/0:19:4\d 재생 중/).count()).toBe(1));
    await link();
    await until(async () => expect(await inReplay('1')).toBeUndefined());
    await until(async () => {
      const at = await readVideo((video) => video.currentTime);
      expect(at).toBeGreaterThanOrEqual(1_180);
      expect(at).toBeLessThan(1_190);
    });
  });

  it('고르지 않고 닫으면 그대로고, 영상이 아닌 파일이면 이유를 알려준다', async () => {
    await choose(null);
    await button('영상 파일 연결').first().click();
    const text = join(videos, '글.mp4');
    writeFileSync(text, '영상이 아니다');
    await choose(text);
    expect(await page.getByRole('alert').count()).toBe(0);
    await button('영상 파일 연결').first().click();
    await until(async () =>
      expect(await page.getByRole('alert').textContent()).toContain('영상으로 읽을 수 없는'),
    );
    expect(await fileVideo().count()).toBe(0);
  });

  it('파일을 옮기면 알려주고 다시보기 페이지로 재생한다. 다시 연결하면 이어서 쓴다', async () => {
    const [before, after] = [join(videos, '옮길 방송.mp4'), join(videos, '옮긴 방송.mp4')];
    copyFileSync(whole, before);
    await link(before);
    renameSync(before, after);
    await reopen();
    await until(async () =>
      expect(await page.getByText(/옮길 방송\.mp4.*그 자리에 없어요/).count()).toBe(1),
    );
    await watch(0);
    await until(() => expect(pageLoads()).toBe(1));

    await choose(after);
    await button('다시 연결').first().click();
    await until(async () => expect(await fileVideo().count()).toBe(1));
    expect(await page.getByText(/그 자리에 없어요/).count()).toBe(0);
  });

  it('방송과 시작이 다르면 보이는 장면의 방송 시각을 적어 맞춘다', async () => {
    // 방송보다 100초 먼저 녹화를 시작한 파일
    const early = join(videos, '일찍 켠 녹화.mkv');
    makeVideo(early, { seconds: 3_700, framesPerSecond: 2, output: ['-an'] });
    await link(early);
    expect(await page.getByText(/길이가 방송과 달라요/).count()).toBe(1);

    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(1_180));
    await button('시작 맞추기').first().click();
    // 시각을 알아볼 수 있는 장면을 찾아 영상을 옮긴다.
    await readVideo((video) => void (video.currentTime += 30));
    await until(async () => expect(await readVideo((video) => video.seeking)).toBe(false));
    const shown = await readVideo((video) => video.currentTime);
    const field = page.getByLabel(/지금 보이는 장면/);
    await field.fill('세 시쯤');
    await button('맞추기').click();
    expect(await page.getByRole('alert').textContent()).toContain('1:23:45');
    expect(await isInSight(page.getByRole('alert'))).toBe(true);
    // 파일에서 본 시각은 방송에서는 100초 앞이다.
    const seconds = (shown - 100).toFixed(1);
    await field.fill(seconds);
    await button('맞추기').click();
    await until(async () => expect(await field.count()).toBe(0));
    expect(await page.getByText(/길이가 방송과 달라요/).count()).toBe(0);

    await watch(1);
    await until(async () => {
      const at = await fileAt();
      expect(at).toBeGreaterThanOrEqual(3_079.9);
      expect(at).toBeLessThan(3_090);
    });
  });

  it('앱이 재생하지 못하는 영상이면 다시보기 페이지로 보여주고, 저장은 그 파일로 한다', async () => {
    const flash = join(videos, '옛날 녹화.flv');
    const output = ['-an', '-c:v', 'libx264'];
    makeVideo(flash, { seconds: 3_600, framesPerSecond: 2, output });
    await choose(flash);
    await button('영상 파일 연결').first().click();
    await until(async () =>
      expect(await page.getByText(/재생할 수 없는 영상이라 인터넷 다시보기로/).count()).toBe(1),
    );
    await watch(0);
    await until(() => expect(pageLoads()).toBe(1));
    for (let i = 0; i < 38; i++) await handle('끝').press('Shift+ArrowLeft');
    await saveMeme('옛날 짤');
    const shown = secondsShown(join(memeFolder(), '옛날 짤.mp4'));
    expect(shown).toEqual([1_180, 1_180, 1_181, 1_181].map((s) => s % 7));
  });

  it('파일에 없는 장면을 보다가 다른 파일을 연결하면 보던 곳에서 이어진다', async () => {
    const half = join(videos, '반쪽.mp4');
    makeVideo(half, { seconds: 1_800, framesPerSecond: 2, output: ['-an'] });
    await link(half);
    await watch(1);
    await until(async () => expect(await page.getByText(/0:49:4\d 재생 중/).count()).toBe(1));
    await choose(whole);
    await button('다른 파일').click();
    await until(async () => expect(await inReplay('1')).toBeUndefined());
    expect(await fileVideo().isVisible()).toBe(true);
    await until(async () => {
      const at = await readVideo((video) => video.currentTime);
      expect(at).toBeGreaterThanOrEqual(2_980);
      expect(at).toBeLessThan(2_990);
    });
  });

  it('파일에 없는 장면은 다시보기 페이지로 재생하고, 저장할 수 없다고 알려준다', async () => {
    const half = join(videos, '앞부분.mp4');
    makeVideo(half, { seconds: 1_800, framesPerSecond: 2, output: ['-an'] });
    await link(half);
    await watch(1);
    await until(() => expect(pageLoads()).toBe(1));
    expect(await page.getByText(/연결한 파일에 없는 장면/).count()).toBe(1);
    expect(await button('짤로 저장').count()).toBe(0);

    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(1_180));
    await until(async () => expect(await inReplay('1')).toBeUndefined());
    expect(await button('짤로 저장').count()).toBe(1);
  });
});

describe('시작과 끝 고치기', () => {
  it('손잡이를 끌거나 화살표 키로 고치면 바로 저장되고, 고른 후보가 된다', async () => {
    await link();
    await watch(0);
    expect([await timeOf('시작'), await timeOf('끝')]).toEqual(['0:19:40.0', '0:20:20.0']);

    // 막대에는 후보 앞뒤 40초까지, 모두 120초가 보인다.
    const bar = (await page.locator('.bar').boundingBox())!;
    const grip = (await handle('시작').boundingBox())!;
    const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + bar.width / 12, y, { steps: 4 });
    // 끄는 동안 그 순간의 화면을 보여준다.
    await until(async () =>
      expect(await readVideo((video) => video.currentTime)).toBeCloseTo(1_190, 0),
    );
    await page.mouse.up();
    expect(await secondsOf('시작')).toBeCloseTo(1_190, 0);

    await handle('끝').press('ArrowLeft');
    await handle('끝').press('Shift+ArrowLeft');
    expect(await timeOf('끝')).toBe('0:20:18.9');
    const start = await timeOf('시작');
    expect(await button('고르기').first().getAttribute('aria-pressed')).toBe('true');

    await reopen();
    await watch(0);
    expect([await timeOf('시작'), await timeOf('끝')]).toEqual([start, '0:20:18.9']);
    await button('처음대로').click();
    expect([await timeOf('시작'), await timeOf('끝')]).toEqual(['0:19:40.0', '0:20:20.0']);
  });

  it('고르기를 풀어도 고친 시작과 끝은 남는다', async () => {
    await watch(0);
    await handle('끝').press('Shift+ArrowLeft');
    const pick = button('고르기').first();
    expect(await pick.getAttribute('aria-pressed')).toBe('true');
    await pick.click();
    await until(async () => expect(await pick.getAttribute('aria-pressed')).toBe('false'));
    expect(await timeOf('끝')).toBe('0:20:19.0');

    await reopen();
    await watch(0);
    expect(await timeOf('끝')).toBe('0:20:19.0');
    expect(await button('고르기').first().getAttribute('aria-pressed')).toBe('false');
  });

  it('손잡이를 놓으면 고친 곳을 바로 들려준다. 끝을 고치면 마지막 2초만', async () => {
    await link();
    await watch(0);
    await handle('끝').press('Shift+ArrowLeft');
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(1_217));
    await until(async () => expect(await fileAt()).toBeNull());
    expect(await readVideo((video) => video.currentTime)).toBeCloseTo(1_219, 0);
  });

  it('재생하다가 여기서 시작, 여기서 끝을 누른다. 구간 재생은 끝에서 멈춘다', async () => {
    await link();
    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThan(1_180.5));
    await button('여기서 시작').click();
    const start = await secondsOf('시작');
    expect(start).toBeGreaterThan(1_180.4);
    await until(async () => expect(await fileAt()).toBeGreaterThan(start + 1));
    await button('여기서 끝').click();
    const end = await secondsOf('끝');
    expect(end).toBeGreaterThan(start + 0.9);
    expect(end).toBeLessThan(start + 5);
    await until(async () => expect(await fileAt()).toBeNull());

    await button('구간 재생').click();
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(start - 0.01));
    await until(async () => expect(await fileAt()).toBeNull());
    expect(await readVideo((video) => video.currentTime)).toBeCloseTo(end, 0);
  });

  it('영상 파일이 없어도 다시보기 페이지로 고칠 수 있다', async () => {
    await watch(0);
    await until(async () => expect(await page.getByText(/재생 중/).count()).toBe(1));
    await button('여기서 시작').click();
    const start = await secondsOf('시작');
    expect(start).toBeGreaterThanOrEqual(1_180);
    await page.waitForTimeout(1_500);
    await button('여기서 끝').click();
    const end = await secondsOf('끝');
    expect(end - start).toBeGreaterThan(1);
    expect(end - start).toBeLessThan(6);
    await until(async () => expect(await inReplay('main.paused')).toBe(true));

    await button('구간 재생').click();
    await until(async () => expect(await inReplay('main.paused')).toBe(false));
    await until(async () => expect(await inReplay('main.paused')).toBe(true));
    const stopped = (await inReplay<number>('main.currentTime'))!;
    expect(stopped).toBeGreaterThanOrEqual(end - 0.1);
    expect(stopped).toBeLessThan(end + 0.7);
    expect(await page.getByText(/영상 파일이 필요해요/).count()).toBe(1);
    expect(pageLoads()).toBe(1);
  });

  it('스페이스, I, O 키로도 한다. 글을 쓰는 동안에는 키를 가로채지 않는다', async () => {
    await link();
    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThan(1_180.5));
    await page.keyboard.press('Space');
    await until(async () => expect(await fileAt()).toBeNull());
    await page.keyboard.press('KeyI');
    expect(await secondsOf('시작')).toBeGreaterThan(1_180.4);

    await page.getByLabel('이름').click();
    await page.keyboard.type('gi go');
    expect(await page.getByLabel('이름').inputValue()).toBe('gi go');
    expect(await fileAt()).toBeNull();
    expect(await timeOf('끝')).toBe('0:20:20.0');
  });

  it('키보드로 고른 버튼에서는 스페이스가 그 버튼을 누른다', async () => {
    await link();
    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThan(1_180));
    await page.keyboard.press('Tab');
    expect(await button('고르기').first().getAttribute('aria-pressed')).toBe('false');
    await page.keyboard.press('Space');
    await until(async () =>
      expect(await button('고르기').first().getAttribute('aria-pressed')).toBe('true'),
    );
    expect(await fileAt()).not.toBeNull();
  });
});

describe('짤로 저장', () => {
  it('이름과 태그를 붙이면 고친 구간만 잘라 보관함에 넣는다', async () => {
    await link();
    await watch(0);
    // 0:19:42부터 0:19:45까지
    for (let i = 0; i < 2; i++) await handle('시작').press('Shift+ArrowRight');
    for (let i = 0; i < 35; i++) await handle('끝').press('Shift+ArrowLeft');
    expect([await timeOf('시작'), await timeOf('끝')]).toEqual(['0:19:42.0', '0:19:45.0']);
    expect(await page.getByLabel('태그').inputValue()).toBe('웃김');
    await saveMeme('이걸 이긴다고?', '웃김, 한타');

    // 1182초부터 3초. 1초에 2장이고, 밝기는 7초마다 되풀이된다.
    const file = join(memeFolder(), '이걸 이긴다고?.mp4');
    expect(secondsShown(file)).toEqual(
      [1_182, 1_182, 1_183, 1_183, 1_184, 1_184].map((s) => s % 7),
    );
    expect(await candidates().nth(0).innerText()).toContain('짤 1개');

    await button('보관함에서 보기').click();
    await until(async () => expect(await cards().count()).toBe(1));
    const card = await cards().innerText();
    for (const text of ['이걸 이긴다고?', '#웃김', '#한타', '젤리컵', '0:19:42', '3초']) {
      expect(card).toContain(text);
    }
    await until(async () =>
      expect(
        await cards()
          .locator('video')
          .evaluate((video) => (video as HTMLVideoElement).duration),
      ).toBeCloseTo(3, 1),
    );
  });

  it('첫 장면의 시각이 0이 아닌 파일에서도 보이는 장면 그대로 저장한다', async () => {
    const middle = join(videos, '중간부터 받은 방송.mp4');
    const output = ['-an', '-output_ts_offset', '500'];
    makeVideo(middle, { seconds: 3_600, framesPerSecond: 2, output });
    await link(middle);
    await watch(0);
    // 다시보기의 1180초가 이 파일에서는 1680초로 적혀 있다.
    await until(async () => expect(await fileAt()).toBeGreaterThanOrEqual(1_680));
    expect(await fileAt()).toBeLessThan(1_690);
    await until(async () => expect(await page.getByText(/0:19:4\d 재생 중/).count()).toBe(1));

    for (let i = 0; i < 38; i++) await handle('끝').press('Shift+ArrowLeft');
    await saveMeme('중간');
    const shown = secondsShown(join(memeFolder(), '중간.mp4'));
    expect(shown).toEqual([1_180, 1_180, 1_181, 1_181].map((s) => s % 7));
    // 구간 재생은 고친 끝에서 멈춘다.
    await button('구간 재생').click();
    await until(async () => expect(await fileAt()).toBeNull());
    expect(await readVideo((video) => video.currentTime)).toBeCloseTo(1_682, 0);
  });

  it('종류와 언제 쓰나도 적을 수 있다. 유행어가 있는 장면이면 유행어로 골라 둔다', async () => {
    await link();
    await watch(1);
    const kind = page.getByRole('combobox', { name: '종류' });
    expect(await kind.locator('option:checked').innerText()).toBe('종류');
    await watch(0);
    expect(await kind.locator('option:checked').innerText()).toBe('유행어');
    await kind.selectOption({ label: '큰소리' });
    await page.getByLabel('언제 쓰나').fill('그 말이 뒤집혔을 때');
    await saveMeme('이걸 이긴다고');
    expect(await page.evaluate(() => window.lorecut.memes())).toMatchObject([
      { name: '이걸 이긴다고', kind: 'boast', when: '그 말이 뒤집혔을 때' },
    ]);
  });

  it('이름을 비우면 방송 제목과 시각을 이름으로 쓴다', async () => {
    await link();
    await watch(1);
    await saveMeme('');
    expect(readdirSync(memeFolder())).toEqual(['젤리컵 0-49-40.mp4']);
  });

  it('저장해도 화면이 밀리지 않고, 구간을 고치면 한 번 더 저장할 수 있다', async () => {
    await link();
    await watch(0);
    for (let i = 0; i < 35; i++) await handle('끝').press('Shift+ArrowLeft');
    const size = async () => JSON.stringify(await page.locator('.stage').boundingBox());
    const before = await size();
    await saveMeme('이걸 이긴다고');
    expect(await size()).toBe(before);
    const overflow = await page.evaluate(() => {
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
      return [scrollWidth - clientWidth, scrollHeight - clientHeight];
    });
    expect(overflow).toEqual([0, 0]);

    await handle('끝').press('Shift+ArrowLeft');
    expect(await page.getByText(/저장했어요/).count()).toBe(0);
    await saveMeme('이걸 이긴다고');
    expect(await candidates().nth(0).innerText()).toContain('짤 2개');
    expect(readdirSync(memeFolder()).sort()).toEqual(['이걸 이긴다고 2.mp4', '이걸 이긴다고.mp4']);
  });

  /** 첫 후보를 한 시간으로 늘려서 저장이 오래 걸리게 한다. */
  const stretchFirst = async () => {
    await page.evaluate(async () => {
      const [first] = (await window.lorecut.open(1))!.candidates;
      await window.lorecut.trim(1, first!, { startMs: 0, endMs: 3_600_000 });
    });
    await reopen();
    await watch(0);
  };

  it('저장하는 동안 끝을 또 고치면 고친 대로 남는다', async () => {
    await link();
    await stretchFirst();
    await page.getByLabel('이름').fill('첫째');
    await button('짤로 저장').click();
    await handle('끝').press('Shift+ArrowLeft');
    expect(await button(/저장하는 중 \d+%/).count()).toBe(1);
    await until(async () => expect(await candidates().nth(0).innerText()).toContain('짤 1개'));
    expect(await timeOf('끝')).toBe('0:59:59.0');
    await reopen();
    await watch(0);
    expect(await timeOf('끝')).toBe('0:59:59.0');
  });

  it('저장하는 동안 다른 후보로 가도 적던 이름이 지워지지 않는다', async () => {
    await link();
    await stretchFirst();
    await page.getByLabel('이름').fill('첫째');
    await button('짤로 저장').click();
    await watch(1);
    await page.getByLabel('이름').fill('둘째');
    expect(await button(/저장하는 중 \d+%/).isDisabled()).toBe(true);
    await until(async () => expect(await candidates().nth(0).innerText()).toContain('짤 1개'));
    expect(await page.getByLabel('이름').inputValue()).toBe('둘째');
    await button('짤로 저장').click();
    await until(async () => expect(await candidates().nth(1).innerText()).toContain('짤 1개'));
  });

  it('저장하는 중에 앱을 꺼도 만들다 만 파일이 남지 않는다', async () => {
    await link();
    // 한 시간을 통째로 잘라서 오래 걸리게 한다.
    await page.evaluate(() => {
      const whole = { startMs: 0, endMs: 3_600_000 };
      const peakMs = 1_200_000;
      const reasons = [{ reaction: 'laugh' as const, people: 30, usual: 0, atMs: peakMs }];
      const candidate = { ...whole, peakMs, reasons, verdict: 'picked' as const };
      void window.lorecut.saveMeme(1, candidate, { name: '긴 짤', tags: [], ...whole });
    });
    await until(() => expect(readdirSync(memeFolder())).toEqual(['긴 짤.mp4.part']));
    await app.close();
    expect(readdirSync(memeFolder())).toEqual([]);
    await reopen();
    await button('짤 보관함').click();
    expect(await cards().count()).toBe(0);
  });

  it('저장할 때 파일이 없으면 알려주고, 다시 연결하면 적은 이름이 그대로 있다', async () => {
    const temporary = join(videos, '사라질 방송.mp4');
    copyFileSync(whole, temporary);
    await link(temporary);
    await watch(0);
    await page.getByLabel('이름').fill('이걸 이긴다고');
    rmSync(temporary);
    await button('짤로 저장').click();
    await until(async () =>
      expect(await page.getByText(/파일이 없어서 저장할 수 없어요/).count()).toBe(1),
    );
    expect(existsSync(memeFolder()) ? readdirSync(memeFolder()) : []).toEqual([]);

    await choose(whole);
    await button('다시 연결').last().click();
    await until(async () => expect(await page.getByLabel('이름').count()).toBe(1));
    expect(await page.getByLabel('이름').inputValue()).toBe('이걸 이긴다고');
  });
});

describe('짤 보관함', () => {
  beforeEach(async () => {
    await link();
    await watch(0);
    await saveMeme('이걸 이긴다고', '웃김');
    await watch(1);
    await saveMeme('미친 한타', '감탄, 한타');
    await button('짤 보관함').click();
    await until(async () => expect(await cards().count()).toBe(2));
  });
  const names = async () =>
    (await cards().getByRole('heading').allInnerTexts()).map((name) => name.trim());

  it('이름, 태그, 방송으로 찾는다', async () => {
    expect(await names()).toEqual(['미친 한타', '이걸 이긴다고']);
    const search = page.getByRole('searchbox', { name: '짤 찾기' });
    await search.fill('이긴');
    expect(await names()).toEqual(['이걸 이긴다고']);
    await search.fill('젤리컵 감탄');
    expect(await names()).toEqual(['미친 한타']);
    await search.fill('없는 말');
    expect(await cards().count()).toBe(0);
    expect(await page.getByText(/찾은 짤이 없어요/).count()).toBe(1);
  });

  it('돌아가면 보던 후보와 시각이 그대로다. 보관함에 있는 동안 영상은 멈춘다', async () => {
    await button('돌아가기').click();
    await watch(0);
    await until(async () => expect(await fileAt()).toBeGreaterThan(1_180));
    await button('짤 보관함').click();
    await until(async () => expect(await readVideo((video) => video.paused)).toBe(true));
    await button('돌아가기').click();
    expect(await candidates().nth(0).getAttribute('aria-current')).toBe('true');
    expect(await readVideo((video) => video.currentTime)).toBeGreaterThan(1_180);
  });

  it('첫 화면에서도 열 수 있고, 앱을 껐다 켜도 남아 있다', async () => {
    await reopen();
    await button('방송 목록').click();
    await button('짤 보관함').click();
    await until(async () => expect(await names()).toEqual(['미친 한타', '이걸 이긴다고']));
    await button('돌아가기').click();
    expect(await page.getByLabel('다시보기 링크').count()).toBe(1);
  });

  it('Finder에서 보고, 휴지통으로 보낸다', async () => {
    const asked = await watchShell();
    const path = join(memeFolder(), '미친 한타.mp4');
    await cards().nth(0).getByRole('button', { name: 'Finder에서 보기' }).click();
    await until(async () => expect(await asked()).toEqual([`보기 ${path}`]));

    await cards().nth(0).getByRole('button', { name: '지우기' }).click();
    await cards().nth(0).getByRole('button', { name: '그대로 두기' }).click();
    expect(await cards().count()).toBe(2);
    await cards().nth(0).getByRole('button', { name: '지우기' }).click();
    await cards().nth(0).getByRole('button', { name: '휴지통으로 보내기' }).click();
    await until(async () => expect(await names()).toEqual(['이걸 이긴다고']));
    expect((await asked())!.at(-1)).toBe(`휴지통 ${path}`);
  });

  it('짤 파일을 옮겼으면 못 찾는다고 알려주고, 기록은 남겨 둔다', async () => {
    await button('돌아가기').click();
    renameSync(join(memeFolder(), '미친 한타.mp4'), join(videos, '옮긴 짤.mp4'));
    await button('짤 보관함').click();
    await until(async () =>
      expect(await cards().nth(0).innerText()).toContain('파일이 그 자리에 없어요'),
    );
    expect(await cards().count()).toBe(2);
  });
});
