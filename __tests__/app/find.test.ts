import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { broadcastChats, HOUR } from '../support/broadcast';
import { crowd, MIN } from '../support/chat';
import {
  app,
  button,
  candidates,
  enterLink,
  find,
  inReplay,
  page,
  pageLoads,
  reopen,
  replayAt,
  server,
  start,
  stop,
  until,
  watch,
} from '../support/app';

beforeEach(start);
afterEach(stop);

describe('장면 찾기', () => {
  it('링크를 넣으면 후보가 이유와 함께 센 순서로 나온다', async () => {
    await find();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('젤리컵');
    const first = await candidates().nth(0).innerText();
    expect(first).toContain('0:20:00');
    expect(first).toMatch(/채팅 31명\s*평소 1명\s*ㅋㅋ 30명\s*‘이걸 이긴다고’ 30명/);
    expect(first).toContain('이걸 이긴다고');
    expect(await candidates().nth(1).innerText()).toContain('0:50:00');
  });

  it('그래프 맨 위에 채팅 전체를, 그 아래에 반응마다 가장 많았던 사람 수를 적는다', async () => {
    await find();
    const graph = await page.getByRole('region', { name: '채팅 반응' }).textContent();
    expect(graph).toMatch(/채팅 전체최대 31명웃김 ㅋㅋ최대 30명/);
    expect(graph!.match(/최대 \d+명/g)).toEqual([
      '최대 31명',
      '최대 30명',
      '최대 20명',
      '최대 0명',
      '최대 0명',
      '최대 0명',
    ]);
  });

  it('그래프를 접으면 영상이 커지고, 앱을 껐다 켜도 접혀 있다', async () => {
    await find();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setSize(1_000, 700),
    );
    const height = async () => (await page.locator('.stage').boundingBox())!.height;
    const small = await height();
    await button('접기').click();
    await until(async () => expect(await height()).toBeGreaterThan(small * 1.3));
    await reopen();
    await button('펼치기').click();
    expect(await page.getByRole('img', { name: /방송 시간에 따른/ }).count()).toBe(1);
  });

  it('후보를 처음 눌러도 화면이 밀리지 않는다', async () => {
    await find();
    const size = async () => JSON.stringify(await page.locator('.stage').boundingBox());
    const before = await size();
    await watch(0);
    await page.getByRole('slider', { name: '시작' }).waitFor();
    expect(await size()).toBe(before);
  });

  it('방송 사이트에 앱 이름을 알리지 않는다', async () => {
    await find();
    await watch(0);
    await until(() => expect(pageLoads()).toBe(1));
    expect(server.requests.filter((r) => /lorecut/i.test(r.userAgent))).toEqual([]);
  });

  it.each([
    ['https://chzzk.naver.com/live/abc', '방송 중인 링크'],
    ['https://www.youtube.com/shorts/aBcDeFgH_12', '짧은 영상'],
    ['새벽곰', '치지직, SOOP, 유튜브'],
    ['https://chzzk.naver.com/video/999', '찾을 수 없어요'],
  ])('쓸 수 없는 링크면 이유를 알려준다: %s', async (link, message) => {
    await enterLink(link);
    await until(async () => expect(await page.getByRole('alert').textContent()).toContain(message));
  });

  it('채팅이 적은 방송이면 몇 명만 반응한 곳도 넣었다고 알려준다', async () => {
    await find();
    const note = page.getByText(/명만 반응한 곳도/);
    expect(await note.count()).toBe(0);
    server.videos['2'] = { durationMs: HOUR, chats: crowd('ㅋㅋㅋ', 20 * MIN, 4) };
    await button('방송 목록').click();
    await enterLink('https://chzzk.naver.com/video/2');
    await until(async () => expect(await candidates().count()).toBe(1));
    expect(await note.innerText()).toContain('4명만');
  });

  it('시간 순서로 바꿔 볼 수 있고, 번호는 센 순서 그대로다', async () => {
    // 방송을 뒤집어서 더 센 장면이 나중에 나오게 한다.
    server.videos['1']!.chats = broadcastChats
      .map((chat) => ({ ...chat, atMs: HOUR - chat.atMs }))
      .reverse();
    await find();
    const ranks = async () =>
      (await candidates().allInnerTexts()).map((text) => text.split('\n')[0]);
    expect(await ranks()).toEqual(['1', '2']);
    await button('시간 순서').click();
    expect(await ranks()).toEqual(['2', '1']);
  });

  it('반응으로 골라 본다', async () => {
    await find();
    await button(/^감탄 캬\/ㄷㄷ/).click();
    expect(await candidates().count()).toBe(1);
    expect(await candidates().innerText()).toContain('0:50:00');
    await button(/^전체/).click();
    expect(await candidates().count()).toBe(2);
  });

  it('유행어로 뽑힌 후보에는 그 말을 적고, 유행어로 골라 볼 수 있다', async () => {
    server.videos['1']!.chats = [...broadcastChats, ...crowd('참지마!!', 35 * MIN, 12)].sort(
      (a, b) => a.atMs - b.atMs,
    );
    await enterLink('https://chzzk.naver.com/video/1');
    await until(async () => expect(await candidates().count()).toBe(3));
    await button(/^유행어/).click();
    expect(await candidates().count()).toBe(2);
    expect(await candidates().nth(0).innerText()).toContain('‘이걸 이긴다고’ 30명');
    expect(await candidates().nth(1).innerText()).toContain('‘참지마’ 12명');
  });

  it('채팅을 받는 동안에는 다른 방송을 열 수 없고, 멈추면 열 수 있다', async () => {
    await find();
    await button('방송 목록').click();
    server.videos['2'] = { durationMs: HOUR, chats: broadcastChats, failFirst: 2 };
    await enterLink('https://chzzk.naver.com/video/2');
    await button('멈추기').waitFor();
    const saved = button(/젤리컵/);
    expect(await saved.isDisabled()).toBe(true);

    await button('멈추기').click();
    await until(async () => expect(await saved.isDisabled()).toBe(false));
    expect(await page.getByRole('alert').count()).toBe(0);
  });

  it('고른 후보는 앱을 껐다 켜도 남아 있다', async () => {
    await find();
    await candidates().nth(0).getByRole('button', { name: '고르기' }).click();
    await candidates().nth(1).getByRole('button', { name: '버리기' }).click();
    await until(async () =>
      expect(await page.getByRole('button', { pressed: true, name: '버리기' }).count()).toBe(1),
    );
    await reopen();
    const pressed = (nth: number, name: string) =>
      candidates().nth(nth).getByRole('button', { name }).getAttribute('aria-pressed');
    expect([await pressed(0, '고르기'), await pressed(0, '버리기')]).toEqual(['true', 'false']);
    expect([await pressed(1, '고르기'), await pressed(1, '버리기')]).toEqual(['false', 'true']);
  });

  it('채팅을 끝까지 못 받았으면 어디까지인지 알려주고, 다시 받을 수 있다', async () => {
    server.videos['1']!.brokenFromMs = 25 * MIN;
    await enterLink('https://chzzk.naver.com/video/1');
    await until(async () => expect(await candidates().count()).toBe(1));
    expect(await page.getByRole('status').first().innerText()).toMatch(/0:\d\d:\d\d까지만/);
    delete server.videos['1']!.brokenFromMs;
    await button('다시 받기').click();
    await until(async () => expect(await candidates().count()).toBe(2));
  });
});

describe('장면 보기', () => {
  it('광고가 끝나면 반응 20초 전부터 재생하고, 다음 후보는 광고 없이 바로 넘어간다', async () => {
    await find();
    await watch(0);
    await until(async () => expect(await page.getByText(/광고가 끝나면/).count()).toBe(1));
    await until(async () => {
      const at = await replayAt();
      expect(at).toBeGreaterThanOrEqual(20 * 60 - 20);
      expect(at).toBeLessThan(20 * 60 - 10);
    });

    await watch(1);
    await until(async () => {
      const at = await replayAt();
      expect(at).toBeGreaterThanOrEqual(50 * 60 - 20);
      expect(at).toBeLessThan(50 * 60 - 10);
    });
    expect(pageLoads()).toBe(1);
  });

  it('광고 중에 다른 후보를 누르면 광고가 끝난 뒤 그 후보를 재생한다', async () => {
    await find();
    await watch(0);
    await until(async () => expect(await page.getByText(/광고가 끝나면/).count()).toBe(1));
    await watch(1);
    await until(async () => expect(await replayAt()).toBeGreaterThanOrEqual(50 * 60 - 20));
    expect(pageLoads()).toBe(1);
  });

  it('본편이 잠깐 나온 뒤에 광고가 떠도, 광고가 끝나면 채팅창 없이 영상만 보인다', async () => {
    server.videos[1]!.lateAd = true;
    await find();
    await watch(0);
    await until(async () => expect(await page.getByText(/재생 중/).count()).toBe(1));
    await until(async () => expect(await page.getByText(/광고가 끝나면/).count()).toBe(1));
    expect(await inReplay('chat.hidden')).toBe(false);
    await until(async () => expect(await page.getByText(/0:19:4\d 재생 중/).count()).toBe(1));
    await until(async () => expect(await inReplay('chat.hidden')).toBe(true));
  });

  it('메뉴와 채팅창 없이 영상만 칸에 채운다. 사용자가 다시 연 채팅창은 닫지 않는다', async () => {
    await find();
    await watch(0);
    await until(async () => expect(await replayAt()).toBeGreaterThan(0));
    await until(async () =>
      expect(await inReplay('[document.fullscreenElement?.id, chat.hidden]')).toEqual([
        'wrap',
        true,
      ]),
    );
    const isFull = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((window) => window.isFullScreen()),
    );
    expect(isFull).toBe(false);

    await inReplay('(chat.hidden = false)');
    await watch(1);
    await until(async () => expect(await replayAt()).toBeGreaterThanOrEqual(50 * 60 - 20));
    await page.waitForTimeout(1_000);
    expect(await inReplay('chat.hidden')).toBe(false);
  });

  it('앱에서 열지 못하면 알려주고, 브라우저로는 고른 시각부터 연다', async () => {
    server.videos['1']!.pageBroken = true;
    await app.evaluate(({ shell }) => {
      shell.openExternal = async (url) => void Object.assign(globalThis, { opened: url });
    });
    await find();
    await watch(0);
    await until(async () => expect(await page.getByText(/재생하지 못했어요/).count()).toBe(1));
    expect(await page.getByText(/여기서 바로 재생돼요/).count()).toBe(0);
    await button('브라우저로 열기').click();
    await until(async () =>
      expect(await app.evaluate(() => (globalThis as { opened?: string }).opened)).toBe(
        'https://chzzk.naver.com/video/1?currentTime=1180',
      ),
    );
  });

  it('목록으로 돌아가면 재생을 끝낸다', async () => {
    await find();
    await watch(0);
    await until(async () => expect(await replayAt()).toBeGreaterThan(0));
    await button('방송 목록').click();
    await until(async () => expect(await replayAt()).toBeUndefined());
  });
});
