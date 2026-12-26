import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  choose,
  isInSight,
  page,
  programs,
  relaunch,
  server,
  start,
  stop,
  until,
} from '../support/app';
import { makeVideo } from '../support/video';
import { fakeTalk } from '../support/yap';

const LENGTH = 900;
/** 크게 한 말 하나와, 1분마다 평소처럼 한 말 */
const TALK: [text: string, atS: number][] = [
  ...Array.from({ length: 15 }, (_, i): [string, number] => ['조용히 게임만 할게요', i * 60 + 30]),
  ['와 대박 이게 들어간다고', 605] as [string, number],
].sort((a, b) => a[1] - b[1]);

let videos: string;
const at = (name: string) => join(videos, name);
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-only-video-'));
  const loud = 'if(between(t,605,609),0.4,0.1)';
  makeVideo(at('젤리컵 녹화.mp4'), {
    ...{ seconds: LENGTH, framesPerSecond: 2 },
    output: [
      ...['-af', `volume='if(lt(mod(t,0.5),0.4),${loud},0)':eval=frame`],
      ...['-ar', '16000', '-ac', '1', '-c:a', 'flac'],
    ],
  });
  makeVideo(at('짧은 것.mp4'), { seconds: 3 });
  writeFileSync(at('깨진 것.mp4'), '영상이 아니다');
});
afterAll(() => rmSync(videos, { recursive: true }));

beforeEach(async () => {
  await start();
  fakeTalk(programs, LENGTH, TALK);
});
afterEach(stop);

const begin = async (name = '젤리컵 녹화.mp4') => {
  await choose(at(name));
  await button('영상 파일로 시작').click();
};
const title = () => page.getByRole('heading', { level: 1 }).innerText();
const places = () => page.getByRole('list', { name: '크게 말한 곳' }).getByRole('listitem');
const streamer = () => page.getByLabel('방송인', { exact: true });
const listen = () =>
  vi.waitFor(async () => expect(await page.getByText('말을 모두 글로 옮겼어요.').count()).toBe(1), {
    timeout: 40_000,
    interval: 100,
  });
const playsAt = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime);

describe('영상 파일만으로 시작하기', () => {
  it('파일을 고르면 바로 받아쓰고, 크게 말한 곳이 나오고, 누르면 그 영상이 재생된다', async () => {
    await begin();
    await until(async () => expect(await title()).toBe('젤리컵 녹화'));
    await listen();
    expect(await places().count()).toBe(1);
    expect(await places().first().innerText()).toContain('0:10:05');
    await places()
      .first()
      .getByRole('button', { name: /장면 보기/ })
      .click();
    await until(async () => expect(await playsAt()).toBeGreaterThan(500));
    // 방송 사이트에는 아무것도 묻지 않는다.
    expect(server.requests).toEqual([]);
  });

  it('채팅이 없으니 채팅으로 하는 것은 보여주지 않는다', async () => {
    await begin();
    await listen();
    expect(await page.getByRole('tab').allInnerTexts()).toEqual(['목소리 1', '말']);
    expect(await page.getByRole('region', { name: '채팅 반응' }).count()).toBe(0);
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/채팅|광고/);
    for (const name of ['브라우저로 열기', '시작 맞추기', '다른 파일'])
      expect(await button(name).count()).toBe(0);
    expect(await isInSight(page.locator('video'))).toBe(true);
  });

  it('고른 장면을 편집본으로 잇고, 껐다 켜도 남아 있다', async () => {
    await begin();
    await listen();
    await places().first().getByRole('button', { name: '고르기' }).click();
    await relaunch();
    const saved = page.getByRole('list', { name: '찾아본 방송' }).getByRole('button');
    expect(await saved.innerText()).toMatch(/젤리컵 녹화[^]*영상 파일 · 15분 · 1개 고름/);
    await saved.click();
    await until(async () => expect(await places().count()).toBe(1));
    await button('편집하기').click();
    const scenes = page.getByRole('list', { name: '넣을 장면' }).getByRole('listitem');
    await until(async () => expect(await scenes.count()).toBe(1));
  });

  it('말이 없는 짧은 영상도 장면을 고르지 않고 바로 편집한다', async () => {
    fakeTalk(programs, 3, []);
    await begin('짧은 것.mp4');
    await until(async () => expect(await title()).toBe('짧은 것'));
    await button('편집하기').click();
    const placed = page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
    await until(async () => expect(await placed.count()).toBe(1));
    expect(await placed.innerText()).toContain('3초');
    // 지워도 왼쪽에서 다시 넣을 수 있다.
    await placed.click();
    await page.keyboard.press('Backspace');
    await until(async () => expect(await placed.count()).toBe(0));
    await button('영상 전체 넣기').click();
    await until(async () => expect(await placed.count()).toBe(1));
  });

  it('말로 만든 장면을 따로 모아 보여준다', async () => {
    await begin();
    await listen();
    await page.getByRole('tab', { name: '말', exact: true }).click();
    await button('장면 만들기').first().click();
    await page.getByRole('tab', { name: '말로 찾은 장면 1' }).click();
    const made = page.getByRole('list', { name: '말로 찾은 장면' }).getByRole('listitem');
    expect(await made.count()).toBe(1);
    expect(await page.getByRole('tabpanel').innerText()).not.toMatch(/ㅋㅋ|채팅|유행어/);
  });

  it('방송인을 적으면 그 방송인의 짤로 쌓인다', async () => {
    await begin();
    await until(async () => expect(await streamer().inputValue()).toBe(''));
    await streamer().fill('새벽곰');
    await streamer().press('Enter');
    await button('짤 보관함').click();
    await until(async () =>
      expect(await page.getByRole('heading', { name: /새벽곰의 짤/ }).count()).toBe(1),
    );
    await relaunch();
    const saved = page.getByRole('list', { name: '찾아본 방송' }).getByRole('button');
    expect(await saved.innerText()).toContain('영상 파일 · 새벽곰');
  });

  it('읽을 수 없는 파일이면 알려주고, 고르지 않고 닫으면 그대로 있다', async () => {
    await begin('깨진 것.mp4');
    await until(async () =>
      expect(await page.getByRole('alert').innerText()).toContain('영상으로 읽을 수 없는'),
    );
    await choose(null);
    await button('영상 파일로 시작').click();
    expect(await title()).toBe('방송에서 쓸 장면 찾기');
    expect(await page.getByRole('list', { name: '찾아본 방송' }).count()).toBe(0);
  });

  it('앱에서 재생할 수 없는 영상도 장면을 찾고, 바꾼 파일로 갈아 끼울 수 있다', async () => {
    makeVideo(at('옛날 녹화.mkv'), {
      ...{ seconds: 6, output: ['-c:v', 'mpeg2video', '-c:a', 'mp2'] },
    });
    makeVideo(at('바꾼 녹화.mp4'));
    fakeTalk(programs, 6, [['안녕하세요 반가워요', 1]]);
    await begin('옛날 녹화.mkv');
    await until(async () =>
      expect(await page.locator('header').innerText()).toContain(
        '앱에서 재생할 수 없는 영상이에요',
      ),
    );
    await listen();
    await choose(at('바꾼 녹화.mp4'));
    await button('다른 파일').click();
    await until(async () => expect(await page.locator('video').count()).toBe(1));
    expect(await title()).toBe('옛날 녹화');
  });

  it('파일을 옮기면 다시 연결하고, 다른 영상을 고르면 연결하지 않는다', async () => {
    await begin();
    await listen();
    await relaunch();
    renameSync(at('젤리컵 녹화.mp4'), at('옮긴 녹화.mp4'));
    try {
      await page.getByRole('list', { name: '찾아본 방송' }).getByRole('button').click();
      await choose(at('짧은 것.mp4'));
      await page.locator('header').getByRole('button', { name: '다시 연결' }).click();
      await until(async () =>
        expect(await page.getByRole('alert').innerText()).toContain('처음에 넣은 영상과'),
      );
      expect(await places().count()).toBe(1);
      await choose(at('옮긴 녹화.mp4'));
      await page.locator('header').getByRole('button', { name: '다시 연결' }).click();
      await until(async () => expect(await page.locator('video').count()).toBe(1));
    } finally {
      renameSync(at('옮긴 녹화.mp4'), at('젤리컵 녹화.mp4'));
    }
  });
});
