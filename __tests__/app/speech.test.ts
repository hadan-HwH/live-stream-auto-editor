import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TranscriptProblem } from '@/core/transcript';
import {
  app,
  button,
  candidates,
  choose,
  find,
  isInSight,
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
/** 방송에서 한 말. 채팅은 20분과 50분에 반응한다 */
const TALK: [text: string, atS: number][] = [
  ['안녕하세요 오늘도 달려 봅시다', 3],
  ['자기 소개 한번 할게요', 605],
  ['아니 이걸 이기네 진짜 미쳤다', 1_195],
  ['잠깐 물 좀 마시고 올게요', 2_000],
  ['와 이게 들어가네', 2_998],
  ['오늘 방송은 여기까지 할게요', 3_580],
];

let videos: string;
/** 가짜 방송과 길이가 같고 소리가 있는 영상 */
let whole: string;
let other: string;
let silent: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-speech-'));
  const at = (name: string) => join(videos, name);
  [whole, other, silent] = [at('젤리컵 방송.mp4'), at('다른 녹화본.mp4'), at('소리 없음.mp4')];
  const sound = ['-ar', '8000', '-ac', '1', '-b:a', '16k'];
  makeVideo(whole, { seconds: LENGTH, framesPerSecond: 2, output: sound });
  makeVideo(other, { seconds: 20, output: sound });
  makeVideo(silent, { seconds: 20, output: ['-an'] });
});
afterAll(() => rmSync(videos, { recursive: true }));

beforeEach(async () => {
  await start();
  await find();
});
afterEach(stop);

const tab = (name: RegExp) => page.getByRole('tab', { name });
const speechTab = () => tab(/^말/);
const panel = () => page.getByRole('tabpanel');
const lines = () => page.getByRole('list', { name: '방송에서 한 말' }).getByRole('listitem');
/** 줄마다 시각과 한 말 */
const shownLines = async () =>
  (await lines().allInnerTexts()).map((text) => text.split('\n').slice(0, 2));
const label = (text: string) => until(async () => expect(await speechTab().innerText()).toBe(text));
const says = (text: string | RegExp) =>
  until(async () => expect(await panel().innerText()).toMatch(text));
const search = (text: string) => page.getByRole('searchbox', { name: '말로 찾기' }).fill(text);

const link = async (path = whole) => {
  await choose(path);
  await button(/^(영상 파일 연결|다른 파일)$/)
    .last()
    .click();
};
/** 방송 전체를 받아쓰고 말 탭을 연다. */
const listen = async () => {
  fakeTalk(programs, LENGTH, TALK);
  await link();
  await speechTab().click();
  await until(async () => expect(await lines().count()).toBe(TALK.length));
  await label('말');
};

describe('받아쓰기', () => {
  it('영상 파일을 연결하면 저절로 받아써서, 말 목록과 후보마다 그때 한 말이 나온다', async () => {
    fakeTalk(programs, LENGTH, TALK);
    await speechTab().click();
    await says('영상 파일을 연결하면 방송에서 한 말을 글로 옮겨요.');
    await choose(whole);
    await panel().getByRole('button', { name: '영상 파일 연결' }).click();
    await until(async () => expect(await lines().count()).toBe(TALK.length));
    expect(await shownLines()).toEqual([
      ['0:00:03', '안녕하세요 오늘도 달려 봅시다'],
      ['0:10:05', '자기 소개 한번 할게요'],
      ['0:19:55', '아니 이걸 이기네 진짜 미쳤다'],
      ['0:33:20', '잠깐 물 좀 마시고 올게요'],
      ['0:49:58', '와 이게 들어가네'],
      ['0:59:40', '오늘 방송은 여기까지 할게요'],
    ]);
    await label('말');

    await tab(/^후보/).click();
    const first = await candidates().nth(0).innerText();
    expect(first).toMatch(/말\s+아니 이걸 이기네 진짜 미쳤다/);
    expect(first).toMatch(/채팅\s+안녕하세요 반가워요 \/ ㅋㅋㅋ 이걸 이긴다고/);
    expect(await candidates().nth(1).innerText()).toMatch(/말\s+와 이게 들어가네/);
  });

  it('어디까지 받아썼는지 보여주고, 앱을 껐다 켜도 이어서 한다', async () => {
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(3);
    await link();
    await label('말 25%');
    await speechTab().click();
    await says(/말을 글로 옮기고 있어요\.\s+0:15:00 \/ 1:00:00/);
    expect(await lines().count()).toBe(2);
    await search('물 좀');
    await says('0:15:00까지는 없어요. 그 뒤는 아직 받아쓰지 않았어요.');

    const calls = () => readFileSync(talk.calls, 'utf8').trim().split('\n');
    await until(() => expect(calls()).toHaveLength(4));
    await button('멈추기').click();
    await label('말 · 멈춤');
    await says('0:15:00까지 받아썼어요.');
    await reopen();
    await label('말 · 멈춤');
    await speechTab().click();
    talk.waitAt(PIECES);
    await button('이어서 하기').click();
    await until(async () => expect(await lines().count()).toBe(TALK.length));
    await label('말');
    expect(await button('이어서 하기').count()).toBe(0);
    // 멈출 때 하던 네 번째 조각만 다시 한다.
    expect(calls()).toHaveLength(PIECES + 1);
  });

  it('받아쓰는 중에 앱을 끄면 만들던 소리 파일이 남지 않는다', async () => {
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(1);
    await link();
    const heard = () => readFileSync(talk.calls, 'utf8').trim().split('\n');
    await until(() => expect(heard()).toHaveLength(2));
    const sound = heard().at(-1)!;
    expect(existsSync(sound)).toBe(true);
    await app.close();
    expect(existsSync(dirname(sound))).toBe(false);
  });

  it('받아쓰는 중에 다른 녹화본을 연결하면 앞 파일의 말이 남지 않는다', async () => {
    fakeTalk(programs, LENGTH, TALK).waitAt(3);
    await link();
    await speechTab().click();
    await until(async () => expect(await lines().count()).toBe(2));
    fakeTalk(programs, 20, [['다른 방송이에요', 10]]);
    await link(other);
    await until(async () => expect(await shownLines()).toEqual([['0:00:10', '다른 방송이에요']]));
    await label('말');
  });

  it('시작을 맞추면 다시 받아쓰지 않고도 말의 시각이 함께 움직인다', async () => {
    await listen();
    await lines()
      .first()
      .getByRole('button', { name: /안녕하세요/ })
      .click();
    await until(async () => expect(await page.getByText(/재생 중/).count()).toBe(1));
    await button('시작 맞추기').click();
    const seconds = await page
      .locator('.stage video')
      .evaluate((video) => (video as HTMLVideoElement).currentTime);
    // 지금 보이는 장면이 방송에서는 60.5초 뒤였다고 적는다.
    await page.getByLabel(/지금 보이는 장면/).fill((seconds + 60.5).toFixed(3));
    await button('맞추기', true).click();
    await until(async () => expect((await shownLines())[0]![0]).toBe('0:01:03'));
    await label('말');
  });
});

describe('말 탭의 상태', () => {
  /** 받아쓰는 쪽에서 이런 소식이 온 것처럼 한다. */
  const fail = (problem: TranscriptProblem) =>
    app.evaluate(
      ({ BrowserWindow }, reason) =>
        BrowserWindow.getAllWindows()[0]!.webContents.send('transcriptUpdate', {
          broadcastId: 1,
          isRunning: false,
          problem: reason,
        }),
      problem,
    );

  it('받아쓰지 못하면 이유와 할 수 있는 일을 알려준다', async () => {
    await listen();
    const cases: [TranscriptProblem, string, string | null][] = [
      ['noSound', '소리가 없는 영상이라 받아쓸 수 없어요.', '다른 파일'],
      ['noYap', '터미널에서 brew install yap을 실행하고 다시 눌러 주세요.', '받아쓰기'],
      ['oldSystem', '받아쓰기는 macOS 26부터 돼요.', null],
      ['noTool', '터미널에서 brew install ffmpeg를 실행하고 다시 눌러 주세요.', '받아쓰기'],
      ['noSpace', '디스크에 남은 공간이 모자라요.', '이어서 하기'],
      ['failed', '받아쓰다가 문제가 생겼어요. 받아쓴 데까지는 남아 있어요.', '이어서 하기'],
    ];
    for (const [problem, text, name] of cases) {
      await fail(problem);
      await says(text);
      await label('말 · 멈춤');
      for (const each of ['다른 파일', '받아쓰기', '이어서 하기']) {
        const shown = await panel().getByRole('button', { name: each, exact: true }).count();
        expect([problem, each, shown]).toEqual([problem, each, each === name ? 1 : 0]);
      }
      // 받아쓴 말은 그대로 쓸 수 있다.
      expect(await lines().count()).toBe(TALK.length);
    }
  });

  it('소리가 없는 영상과 말이 없는 영상을 가려서 알려준다', async () => {
    await speechTab().click();
    await link(silent);
    await says('소리가 없는 영상이라 받아쓸 수 없어요.');
    await choose(other);
    await panel().getByRole('button', { name: '다른 파일' }).click();
    await says('이 영상에서는 말을 찾지 못했어요.');
    await label('말');
  });

  it('시작하기 전이면 받아쓰기 버튼이 있다', async () => {
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(0);
    await link();
    await speechTab().click();
    await button('멈추기').click();
    await says('방송에서 한 말을 글로 옮길 수 있어요.');
    await label('말');
    talk.waitAt(PIECES);
    await panel().getByRole('button', { name: '받아쓰기' }).click();
    await until(async () => expect(await lines().count()).toBe(TALK.length));
  });

  it('연결한 파일이 없어지면 알려준다. 받아쓴 말이 있으면 그대로 보여준다', async () => {
    const [before, after] = [join(videos, '옮길 방송.mp4'), join(videos, '옮긴 방송.mp4')];
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(0);
    const allLines = () => until(async () => expect(await lines().count()).toBe(TALK.length));
    renameSync(whole, before);
    try {
      await link(before);
      await speechTab().click();
      await button('멈추기').click();
      renameSync(before, after);
      await reopen();
      await speechTab().click();
      await says('연결한 영상 파일이 그 자리에 없어요.');
      talk.waitAt(PIECES);
      await choose(after);
      await panel().getByRole('button', { name: '다시 연결' }).click();
      await allLines();
      await label('말');

      renameSync(after, before);
      await reopen();
      await speechTab().click();
      await allLines();
      expect(await panel().innerText()).not.toContain('그 자리에 없어요');
      await label('말');
      // 옮긴 파일을 다시 연결해도 처음부터 받아쓰지 않는다.
      const calls = readFileSync(talk.calls, 'utf8');
      await choose(before);
      await button('다시 연결').first().click();
      await until(async () => expect(await page.getByText('옮길 방송.mp4').count()).toBe(1));
      expect(await lines().count()).toBe(TALK.length);
      await label('말');
      expect(readFileSync(talk.calls, 'utf8')).toBe(calls);
    } finally {
      renameSync(existsSync(after) ? after : before, whole);
    }
  });

  it('후보 탭을 보고 있어도 받아쓰기의 시작, 멈춤, 끝을 화면 읽기 프로그램에 알린다', async () => {
    const reads = (text: string) =>
      until(async () => expect(await page.getByRole('status').allInnerTexts()).toContain(text));
    const talk = fakeTalk(programs, LENGTH, TALK);
    talk.waitAt(3);
    await link();
    await label('말 25%');
    await reads('말을 글로 옮기고 있어요.');
    await speechTab().click();
    await button('멈추기').click();
    await tab(/^후보/).click();
    await reads('0:15:00까지 받아썼어요.');
    await speechTab().click();
    talk.waitAt(PIECES);
    await button('이어서 하기').click();
    await tab(/^후보/).click();
    await reads('말을 모두 글로 옮겼어요.');
  });

  it('탭은 ←, →로 바꾼다', async () => {
    await tab(/^후보/).focus();
    await page.keyboard.press('ArrowRight');
    expect(await tab(/^목소리/).getAttribute('aria-selected')).toBe('true');
    await page.keyboard.press('ArrowRight');
    expect(await speechTab().getAttribute('aria-selected')).toBe('true');
    expect(await speechTab().evaluate((element) => element === document.activeElement)).toBe(true);
    await page.keyboard.press('ArrowRight');
    expect(await tab(/^후보/).getAttribute('aria-selected')).toBe('true');
    await page.keyboard.press('ArrowLeft');
    expect(await speechTab().getAttribute('aria-selected')).toBe('true');
  });
});

describe('말로 찾기', () => {
  it('그 말을 한 줄만 남기고 찾은 곳을 보여준다. 지우면 모두 보인다', async () => {
    await listen();
    // 읽어 줄 자리가 처음부터 있어야 화면 읽기 프로그램이 첫 결과를 놓치지 않는다.
    expect(await panel().getByRole('status').count()).toBe(1);
    await search('자기소개');
    await says('‘자기소개’ 1곳');
    expect(await shownLines()).toEqual([['0:10:05', '자기 소개 한번 할게요']]);
    expect(await lines().locator('mark').allInnerTexts()).toEqual(['자기 소개']);
    await lines()
      .first()
      .getByRole('button', { name: /자기 소개/ })
      .click();
    await until(async () => expect(await page.getByText(/0:10:0\d 재생 중/).count()).toBe(1));

    await search('자기소계');
    await says('‘자기소계’라고 한 곳이 없어요. 이름과 게임 용어는 다르게 적혔을 수 있어요.');
    expect(await lines().count()).toBe(0);
    await search('');
    await until(async () => expect(await lines().count()).toBe(TALK.length));
  });

  it('200곳이 넘으면 앞의 200곳만 보여준다', async () => {
    fakeTalk(
      programs,
      LENGTH,
      Array.from({ length: 312 }, (_, i) => ['진짜', i * 10]),
    );
    await link();
    await speechTab().click();
    await until(async () => expect(await lines().count()).toBe(312));
    await search('진짜');
    await says('‘진짜’ 312곳 가운데 앞의 200곳');
    expect(await lines().count()).toBe(200);
  });

  it('받아쓴 글을 시각과 함께 복사한다', async () => {
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = async (text) => void Object.assign(globalThis, { copied: text });
    });
    await listen();
    await search('물 좀');
    await until(async () => expect(await lines().count()).toBe(1));
    await button('받아쓴 글 복사').click();
    await says('6줄을 복사했어요. 쓰던 AI에 붙여 넣어 물어볼 수 있어요.');
    const copied = await app.evaluate(() => (globalThis as { copied?: string }).copied);
    expect(copied!.split('\n')).toHaveLength(6);
    expect(copied).toContain('[0:33:20] 잠깐 물 좀 마시고 올게요\n');
  });
});

describe('후보마다 그때 한 말', () => {
  it('길면 두 줄까지만 보이고, 고른 후보는 끝까지 보인다', async () => {
    const long = Array.from({ length: 36 }, (_, i) => `${i + 1}번째낱말`).join(' ');
    fakeTalk(programs, LENGTH, [[long, 1_186]]);
    await link();
    const said = candidates().nth(0).getByText('1번째낱말');
    await until(async () => expect(await said.count()).toBe(1));
    const lineCount = () =>
      said.evaluate((element) => {
        const { height } = element.getBoundingClientRect();
        return Math.round(height / parseFloat(getComputedStyle(element).lineHeight));
      });
    expect(await lineCount()).toBe(2);
    await candidates()
      .nth(0)
      .getByRole('button', { name: /장면 보기/ })
      .click();
    await until(async () => expect(await lineCount()).toBeGreaterThan(2));
  });

  it('창이 가장 작아도 후보 하나가 다 보인다', async () => {
    fakeTalk(programs, LENGTH, TALK);
    await link();
    await until(async () =>
      expect(
        await candidates()
          .getByText(/이걸 이기네/)
          .count(),
      ).toBe(1),
    );
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setSize(1_000, 700),
    );
    const last = candidates().nth(1);
    await until(async () => {
      await last.scrollIntoViewIfNeeded();
      expect(await isInSight(last)).toBe(true);
    });
  });
});

describe('말로 장면 만들기', () => {
  const makeScene = (nth: number) =>
    lines()
      .nth(nth)
      .getByRole('button', { name: /장면 만들기/ })
      .click();
  const range = () => page.getByRole('region', { name: '장면 다듬기' }).innerText();

  it('반응이 없던 곳도 장면이 되고, 앱을 껐다 켜도 남아 있다', async () => {
    await listen();
    expect(await page.getByText(/‘장면 만들기’를 누르면 여기서/).count()).toBe(1);
    await makeScene(3);
    await until(async () => expect(await range()).toContain('0:33:15.0 – 0:33:30.0'));
    expect(await range()).toContain('말이 시작하는 곳');
    // 한 번 더 눌러도 새로 만들지 않는다.
    await makeScene(3);

    const check = async () => {
      await tab(/^후보/).click();
      expect(await candidates().count()).toBe(3);
      const made = await candidates().nth(2).innerText();
      expect(made).toContain('0:33:20');
      expect(made).toContain('말로 찾은 장면');
      expect(made).toMatch(/말\s+잠깐 물 좀 마시고 올게요/);
      expect(made).not.toContain('채팅');
      expect(await page.getByText(/명만 반응한 곳도/).count()).toBe(0);
    };
    await check();
    await reopen(3);
    await check();
  });

  it('그 시각에 이미 후보가 있으면 그 후보를 연다', async () => {
    await listen();
    await makeScene(2);
    await until(async () => expect(await range()).toContain('0:19:40.0 – 0:20:20.0'));
    expect(await range()).toContain('채팅이 가장 몰린 곳');
    await tab(/^후보/).click();
    expect(await candidates().count()).toBe(2);
    expect(await candidates().nth(0).getAttribute('aria-current')).toBe('true');
  });

  it('짤로 저장하고 편집본에 넣을 수 있다', async () => {
    await listen();
    await makeScene(3);
    await page.getByLabel('이름').fill('물 마시러 감');
    await button('짤로 저장').click();
    await until(async () => expect(await page.getByText(/저장했어요/).count()).toBe(1));
    await button('편집하기').click();
    const scenes = page.getByRole('list', { name: '넣을 장면' }).getByRole('listitem');
    await until(async () => expect(await scenes.count()).toBe(1));
    expect(await scenes.innerText()).toContain('0:33:15');
    expect(await scenes.innerText()).toContain('말로 찾은 장면');
    const placed = page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
    expect(await placed.count()).toBe(1);
  });
});
