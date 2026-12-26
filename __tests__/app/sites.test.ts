import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { broadcastChats, HOUR } from '../support/broadcast';
import { MIN } from '../support/chat';
import { VIDEO_NO } from '../support/fake-sites';
import {
  app,
  button,
  candidates,
  enterLink,
  inReplay,
  page,
  pageLoads,
  replayAt,
  server,
  start,
  stop,
  until,
  watch,
} from '../support/app';

/** 이 시각(초)부터 10초 안을 재생하고 있고, 앱에도 그렇게 나온다 */
const isPlayingFrom = async (seconds: number, shown: RegExp) => {
  await until(async () => {
    const at = await replayAt();
    expect(at).toBeGreaterThanOrEqual(seconds);
    expect(at).toBeLessThan(seconds + 10);
  });
  await until(async () => expect(await page.getByText(shown).count()).toBe(1));
};

// 치지직은 find.test.ts에서 본다.
describe.each([
  {
    name: 'SOOP',
    link: `https://vod.sooplive.com/player/${VIDEO_NO}`,
    at: '?change_second=',
  },
  { name: '유튜브', link: `https://www.youtube.com/watch?v=${VIDEO_NO}`, at: '&t=' },
])('$name 방송', ({ name, link, at }) => {
  beforeEach(async () => {
    await start();
    server.videos[VIDEO_NO] = {
      title: '젤리컵',
      channel: '새벽곰',
      durationMs: HOUR,
      // SOOP에서는 두 후보가 다른 파일에 있다.
      partsMs: [30 * MIN, 30 * MIN],
      chats: broadcastChats,
    };
    await enterLink(link);
    await until(async () => expect(await candidates().count()).toBe(2));
  });
  afterEach(stop);

  it('후보를 뽑고, 어디서 한 방송인지 보여준다', async () => {
    expect(await candidates().nth(0).innerText()).toMatch(/채팅 31명\s*평소 1명\s*ㅋㅋ 30명/);
    expect(await page.locator('header').innerText()).toContain(`${name} · 새벽곰`);
    await button('방송 목록').click();
    expect(await button(/젤리컵/).innerText()).toContain(`${name} · 새벽곰`);
  });

  it('광고가 끝나면 반응 20초 전부터 재생하고, 다음 후보는 페이지를 새로 열지 않고 넘어간다', async () => {
    await watch(0);
    await until(async () => expect(await page.getByText(/광고가 끝나면 0:19:40/).count()).toBe(1));
    await isPlayingFrom(20 * 60 - 20, /0:19:4\d 재생 중/);
    await watch(1);
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);
    await watch(0);
    await isPlayingFrom(20 * 60 - 20, /0:19:4\d 재생 중/);
    expect(pageLoads()).toBe(1);
  });

  it('메뉴와 채팅 없이 영상만 칸에 채운다', async () => {
    await watch(0);
    await until(async () => expect(await replayAt()).toBeGreaterThan(0));
    await until(async () => expect(await inReplay('isFilled()')).toBe(true));
  });

  it('스페이스로 멈추고 이어 보고, 구간만 재생하면 끝에서 멈춘다', async () => {
    await watch(1);
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);
    await page.keyboard.press('Space');
    await until(async () => expect(await replayAt()).toBeNull());
    await until(async () => expect(await page.getByText(/0:49:4\d에서 멈춤/).count()).toBe(1));
    await page.keyboard.press('Space');
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);

    // 구간이 너무 짧으면 '재생 중'을 보기 전에 끝난다.
    await until(async () => expect(await replayAt()).toBeGreaterThan(50 * 60 - 18));
    await button('여기서 끝').click();
    await until(async () => expect(await replayAt()).toBeNull());
    // 다른 파일로 갔다가 돌아와도 구간의 끝을 지킨다.
    await watch(0);
    await isPlayingFrom(20 * 60 - 20, /0:19:4\d 재생 중/);
    await watch(1);
    await button('구간 재생').click();
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);
    await until(async () => expect(await page.getByText(/0:49:4\d에서 멈춤/).count()).toBe(1));
    expect(pageLoads()).toBe(1);
  });

  it('브라우저로는 고른 시각부터 연다', async () => {
    await app.evaluate(({ shell }) => {
      shell.openExternal = async (url) => void Object.assign(globalThis, { opened: url });
    });
    await watch(0);
    await button('브라우저로 열기').click();
    await until(async () =>
      expect(await app.evaluate(() => (globalThis as { opened?: string }).opened)).toBe(
        `${link}${at}1180`,
      ),
    );
  });
});

describe('유튜브 중간 광고', () => {
  beforeEach(start);
  afterEach(stop);

  it('본편과 같은 자리에서 나와도 광고로 알아보고, 끝나면 보던 곳에서 이어진다', async () => {
    server.videos[VIDEO_NO] = { durationMs: HOUR, chats: broadcastChats };
    await enterLink(`https://youtu.be/${VIDEO_NO}`);
    await until(async () => expect(await candidates().count()).toBe(2));
    await watch(1);
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);
    await inReplay('void playAd(main.currentTime)');
    await until(async () => expect(await page.getByText(/광고가 끝나면 0:49:4\d/).count()).toBe(1));
    await isPlayingFrom(50 * 60 - 20, /0:49:4\d 재생 중/);
  });
});
