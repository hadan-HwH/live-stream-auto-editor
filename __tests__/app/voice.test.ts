import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  app,
  button,
  candidates,
  choose,
  find,
  folder,
  isInSight,
  launch,
  openFound,
  page,
  programs,
  reopen,
  start,
  stop,
  until,
} from '../support/app';
import { makeVideo } from '../support/video';
import { fakeTalk } from '../support/yap';

/** 가짜 방송의 길이(초) */
const LENGTH = 3_600;
const PIECES = 12;
/** 크게 한 말. 채팅은 20분과 50분에만 반응한다 */
const SHOUTS: [text: string, atS: number, louderDb: number][] = [
  ['아 깜짝이야 이게 뭐야', 605, 6],
  ['아니 이걸 이기네 진짜 미쳤다', 1_195, 9],
  ['와 대박 이게 들어간다고', 2_000, 12],
];
/** 1분마다 평소처럼 한 말 사이에 크게 한 말이 있다 */
const TALK: [text: string, atS: number][] = [
  ...Array.from({ length: 60 }, (_, i): [string, number] => [
    '오늘은 조용히 게임만 할게요',
    i * 60 + 30,
  ]),
  ...SHOUTS.map(([text, atS]): [string, number] => [text, atS]),
].sort((a, b) => a[1] - b[1]);

let videos: string;
/** 낱말마다 소리가 나고, 크게 한 말에서는 소리도 커지는 영상 */
let whole: string;
/** 10분 내내 똑같은 크기로 말하는 영상 */
let flat: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-voice-'));
  [whole, flat] = [join(videos, '젤리컵 방송.mp4'), join(videos, '조용한 방송.mp4')];
  // 낱말은 0.5초마다 하나고 0.4초 동안 난다.
  const volume = SHOUTS.reduce(
    (rest, [, atS, db]) => `if(between(t,${atS},${atS + 4}),${0.1 * 10 ** (db / 20)},${rest})`,
    '0.1',
  );
  const make = (file: string, seconds: number, loud: string) =>
    makeVideo(file, {
      ...{ seconds, framesPerSecond: 2 },
      output: [
        ...['-af', `volume='if(lt(mod(t,0.5),0.4),${loud},0)':eval=frame`],
        // AAC로 만들면 네 배 오래 걸린다.
        ...['-ar', '16000', '-ac', '1', '-c:a', 'flac'],
      ],
    });
  make(whole, LENGTH, volume);
  make(flat, 600, '0.1');
});
afterAll(() => rmSync(videos, { recursive: true }));

beforeEach(async () => {
  await start();
  await find();
});
afterEach(stop);

const tab = (name: RegExp) => page.getByRole('tab', { name });
const voiceTab = () => tab(/^목소리/);
const panel = () => page.getByRole('tabpanel');
const places = () => page.getByRole('list', { name: '크게 말한 곳' }).getByRole('listitem');
/** 줄마다 번호, 시각, 얼마나 컸는지 */
const shown = async () =>
  (await places().allInnerTexts()).map((text) => {
    const [rank, time] = text.split('\n');
    return [rank, time, text.match(/목소리 \d+dB 크게/)?.[0]];
  });
const says = (text: string | RegExp) =>
  until(async () => expect(await panel().innerText()).toMatch(text));
const range = () => page.getByRole('region', { name: '장면 다듬기' }).innerText();

const link = async (path = whole) => {
  await choose(path);
  await button(/^(영상 파일 연결|다른 파일)$/)
    .last()
    .click();
};
const FOUND = [
  ['1', '0:33:20', '목소리 12dB 크게'],
  ['2', '0:10:05', '목소리 6dB 크게'],
];
/** 다 받아쓸 때까지 기다린다. 컴퓨터가 바쁘면 20초를 넘긴다. */
const finish = () =>
  vi.waitFor(async () => expect(await page.getByText('말을 모두 글로 옮겼어요.').count()).toBe(1), {
    timeout: 40_000,
    interval: 100,
  });
/** 방송 전체를 받아쓰고 목소리 탭을 연다. */
const listen = async () => {
  fakeTalk(programs, LENGTH, TALK);
  await link();
  await voiceTab().click();
  await finish();
  expect(await shown()).toEqual(FOUND);
};
const judge = (nth: number, name: '고르기' | '버리기') =>
  places().nth(nth).getByRole('button', { name });
const isOn = (nth: number, name: '고르기' | '버리기') =>
  judge(nth, name).getAttribute('aria-pressed');

describe('크게 말한 곳', () => {
  it('영상 파일을 연결하면, 채팅이 조용했던 곳에서도 크게 말한 곳이 큰 순서로 나온다', async () => {
    fakeTalk(programs, LENGTH, TALK);
    await voiceTab().click();
    await says('영상 파일을 연결하면 방송인이 평소보다 크게 말한 곳을 찾아요.');
    await choose(whole);
    await panel().getByRole('button', { name: '영상 파일 연결' }).click();
    await finish();
    expect(await shown()).toEqual(FOUND);
    expect(await voiceTab().innerText()).toBe('목소리 2');
    const first = await places().first().innerText();
    expect(first).toMatch(/말\s+와 대박 이게 들어간다고/);
    expect(first).not.toContain('채팅');
    expect(await panel().innerText()).toMatch(/크게 말한 곳 2곳\s*고름 0 · 버림 0/);

    await panel().getByRole('button', { name: '시간 순서' }).click();
    expect((await shown()).map(([rank]) => rank)).toEqual(['2', '1']);
  });

  it('채팅 후보에 이미 있는 곳은 빼고, 그 후보에 목소리도 컸다고 적는다', async () => {
    await listen();
    expect(await panel().innerText()).toContain('후보에 이미 있는 1곳은 뺐어요');
    await tab(/^후보/).click();
    expect(await candidates().count()).toBe(2);
    expect(await candidates().nth(0).innerText()).toMatch(
      /채팅 31명\s+평소 1명\s+ㅋㅋ 30명.*목소리 9dB 크게/s,
    );
    expect(await candidates().nth(1).innerText()).not.toContain('목소리');
  });

  it('소리가 커졌어도 말이 없으면 뽑지 않고, 뽑은 곳이 모두 후보에 있으면 그렇게 알린다', async () => {
    fakeTalk(
      programs,
      LENGTH,
      TALK.filter(([, atS]) => atS % 60 === 30 || atS === 1_195),
    );
    await link();
    await voiceTab().click();
    await finish();
    expect(await panel().innerText()).toBe('크게 말한 곳 1곳은 모두 후보에 있어요.');
    expect(await places().count()).toBe(0);
    expect(await voiceTab().innerText()).toBe('목소리');
  });

  it('고르고 버린 것은 앱을 껐다 켜도 남고, 채팅 후보와 섞이지 않는다', async () => {
    await listen();
    expect(await button('편집하기').isDisabled()).toBe(true);
    await judge(0, '고르기').click();
    await judge(1, '버리기').click();
    const check = async () => {
      await until(async () => expect(await isOn(0, '고르기')).toBe('true'));
      await until(async () => expect(await isOn(1, '버리기')).toBe('true'));
      expect(await shown()).toEqual(FOUND);
      expect(await panel().innerText()).toMatch(/고름 1 · 버림 1/);
      expect(await button('편집하기').isDisabled()).toBe(false);
      await tab(/^후보/).click();
      expect(await candidates().count()).toBe(2);
      expect(await panel().innerText()).toMatch(/고름 0 · 버림 0/);
      await voiceTab().click();
    };
    await check();
    await reopen();
    await voiceTab().click();
    await check();
    // 한 번 더 누르면 고르지 않은 것으로 돌아가고, 자리는 그대로다.
    await judge(0, '고르기').click();
    await until(async () => expect(await isOn(0, '고르기')).toBe('false'));
    expect(await shown()).toEqual(FOUND);
    expect(await button('편집하기').isDisabled()).toBe(true);
  });

  it('누르면 10초 앞부터 재생하고, 짤로 저장해서 편집본에 넣을 수 있다', async () => {
    await listen();
    await places().first().getByRole('button', { name: '0:33:20 장면 보기' }).click();
    await until(async () => expect(await page.getByText(/0:33:1\d 재생 중/).count()).toBe(1));
    expect(await places().first().getAttribute('aria-current')).toBe('true');
    expect(await range()).toContain('0:33:10.0 – 0:33:35.0');
    expect(await range()).toContain('목소리가 가장 컸던 곳');
    // 왜 크게 말했는지는 모르므로 태그를 미리 넣지 않는다.
    expect(await page.getByLabel('태그').inputValue()).toBe('');

    await page.getByLabel('이름').fill('들어간다고');
    await button('짤로 저장').click();
    await until(async () => expect(await page.getByText(/저장했어요/).count()).toBe(1));
    expect(await places().first().innerText()).toContain('짤 1개');
    expect(await isOn(0, '고르기')).toBe('true');

    await button('편집하기').click();
    const scenes = page.getByRole('list', { name: '넣을 장면' }).getByRole('listitem');
    await until(async () => expect(await scenes.count()).toBe(1));
    expect(await scenes.innerText()).toContain('0:33:10');
    expect(await scenes.innerText()).toContain('목소리 12dB 크게');
    const placed = page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
    expect(await placed.count()).toBe(1);
  });

  it('말 탭에서 같은 말로 장면을 만들면 후보로 옮겨 가고, 이미 고른 곳이면 그것을 연다', async () => {
    await listen();
    const makeScene = async (time: string) => {
      await tab(/^말/).click();
      await button(`${time} 장면 만들기`).click();
    };
    await judge(1, '고르기').click();
    await until(async () => expect(await isOn(1, '고르기')).toBe('true'));
    await makeScene('0:10:05');
    await until(async () => expect(await range()).toContain('목소리가 가장 컸던 곳'));

    await makeScene('0:33:20');
    await until(async () => expect(await range()).toContain('말이 시작하는 곳'));
    await voiceTab().click();
    expect(await shown()).toEqual([['1', '0:10:05', '목소리 6dB 크게']]);
    expect(await panel().innerText()).toContain('후보에 이미 있는 2곳은 뺐어요');
    await tab(/^후보/).click();
    expect(await candidates().count()).toBe(3);
    expect(await candidates().nth(2).innerText()).toMatch(/말로 찾은 장면\s+목소리 12dB 크게/);
  });
});

describe('목소리 탭의 상태', () => {
  it('받아쓰는 동안 찾은 데까지 보여주고, 멈추면 이어서 할 수 있다', async () => {
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(3);
    await link();
    await voiceTab().click();
    await says(/크게 말한 곳을 찾고 있어요\.\s+0:15:00 \/ 1:00:00/);
    expect(await shown()).toEqual([['1', '0:10:05', '목소리 6dB 크게']]);
    await button('멈추기').click();
    await says('0:15:00까지 받아썼어요.');
    talk.waitAt(PIECES);
    await button('이어서 하기').click();
    await finish();
    expect(await shown()).toEqual(FOUND);
  });

  it('받아쓰다 만 방송의 파일이 없어졌으면 다시 연결하라고 알려준다', async () => {
    const moved = join(videos, '옮길 방송.mp4');
    copyFileSync(flat, moved);
    const talk = fakeTalk(programs, 600, TALK);
    talk.waitAt(1);
    await link(moved);
    await voiceTab().click();
    await says(/크게 말한 곳을 찾고 있어요\.\s+0:05:00 \/ 0:10:00/);
    await button('멈추기').click();
    await says('0:05:00까지 받아썼어요.');
    rmSync(moved);
    await reopen();
    await voiceTab().click();
    await says('연결한 영상 파일이 그 자리에 없어요.');
    expect(await panel().getByRole('button', { name: '다시 연결' }).count()).toBe(1);
  });

  it('크기를 재기 전에 받아쓴 방송이면 다시 받아쓰라고 알려주고, 누르면 찾아 준다', async () => {
    await listen();
    // 예전 앱이 저장한 것처럼 낱말에서 크기를 지운다.
    await app.close();
    const db = new DatabaseSync(join(folder, 'lorecut.db'));
    const rows = db.prepare('SELECT rowid, words FROM transcript').all() as {
      rowid: number;
      words: string;
    }[];
    for (const { rowid, words } of rows) {
      const old = JSON.stringify(JSON.parse(words), (key, value) =>
        key === 'loudDb' ? undefined : value,
      );
      db.prepare('UPDATE transcript SET words = ? WHERE rowid = ?').run(old, rowid);
    }
    db.close();
    await launch();
    await openFound();

    await voiceTab().click();
    await says('목소리가 얼마나 컸는지 재기 전에 받아쓴 방송이에요.');
    expect(await places().count()).toBe(0);
    // 받아쓴 말은 그대로 쓸 수 있다.
    await tab(/^말/).click();
    const lines = page.getByRole('list', { name: '방송에서 한 말' }).getByRole('listitem');
    expect(await lines.count()).toBe(TALK.length);

    // 다시 받아쓰다 멈춰도 예전에 받아쓴 말을 잃지 않는다.
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(3);
    await voiceTab().click();
    await button('다시 받아쓰기').click();
    await says(/크게 말한 곳을 찾고 있어요\.\s+0:15:00 \/ 1:00:00/);
    await button('멈추기').click();
    await says('재기 전에 받아쓴 방송이에요');
    expect(await shown()).toEqual([['1', '0:10:05', '목소리 6dB 크게']]);
    await tab(/^말/).click();
    expect(await lines.count()).toBe(TALK.length);

    talk.waitAt(PIECES);
    await voiceTab().click();
    await button('다시 받아쓰기').click();
    await until(async () => expect(await panel().getByRole('progressbar').count()).toBe(1));
    await finish();
    expect(await shown()).toEqual(FOUND);
    expect(await button('다시 받아쓰기').count()).toBe(0);
  });

  it('내내 비슷한 크기로 말한 방송이면 없다고 알려준다', async () => {
    fakeTalk(programs, 600, TALK);
    await link(flat);
    await voiceTab().click();
    await says('평소보다 크게 말한 곳이 없어요.');
    expect(await voiceTab().innerText()).toBe('목소리');
  });

  it('창이 가장 작아도 한 곳이 다 보인다', async () => {
    await listen();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setSize(1_000, 700),
    );
    const last = places().nth(1);
    await until(async () => {
      await last.scrollIntoViewIfNeeded();
      expect(await isInSight(last)).toBe(true);
    });
  });
});
