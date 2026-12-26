import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyBoard } from '@/core/edit';
import { button, choose, find, folder, page, programs, start, stop, until } from '../support/app';
import { makeVideo } from '../support/video';
import { fakeTalk } from '../support/yap';

// 지난 짤을 다시 쓰려고 한 말로 찾고, 이름과 태그를 고치는 일을 진짜 앱에서 확인한다.

let videos: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-library-'));
  makeVideo(join(videos, '방송.mp4'), { seconds: 60 });
});
afterAll(() => rmSync(videos, { recursive: true }));

const TALK: [text: string, atS: number][] = [
  ['안녕하세요 오늘은 지난번에 이어서 아주 어려운 판을 보여 드릴 텐데 아니 이걸 이긴다고? 와', 5],
  ['밥 먹고 올게요', 21],
];
beforeEach(async () => {
  await start();
  fakeTalk(programs, 60, TALK);
  await find();
  await choose(join(videos, '방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
  await until(async () =>
    expect(await page.evaluate(() => window.lorecut.speech(1))).toMatchObject({ percent: 100 }),
  );
  await save('조용한 짤', ['표정'], 40, 42);
  await save('한타', ['감탄', '웃김'], 4, 13);
  await save('먹방', [], 20, 23);
});
afterEach(stop);

const save = (name: string, tags: string[], startS: number, endS: number) =>
  page.evaluate(
    async ([label, scene]) => {
      const candidate = {
        ...scene,
        peakMs: scene.startMs,
        reasons: [],
        verdict: 'picked',
      } as const;
      await window.lorecut.saveMeme(1, { ...candidate, reasons: [] }, { ...label, ...scene });
    },
    [
      { name, tags },
      { startMs: startS * 1_000, endMs: endS * 1_000 },
    ] as const,
  );

const openLibrary = async (count = 3) => {
  await button('짤 보관함').click();
  await until(async () => expect(await cards().count()).toBe(count));
};
const cards = () => page.getByRole('list', { name: '새벽곰의 짤' }).getByRole('listitem');
const card = (name: string) =>
  cards().filter({ has: page.getByRole('heading', { name, exact: true }) });
const names = async () => (await cards().getByRole('heading').allInnerTexts()).map((n) => n.trim());
const search = () => page.getByRole('searchbox', { name: '짤 찾기' });
/** 둘러싼 칸 밖으로 넘치거나 줄임표에 잘리지 않았는지 */
const fitsIn = (target: Locator, around: string) =>
  target.evaluate((element, selector) => {
    const [inner, outer] = [element, element.closest(selector)!].map((e) =>
      e.getBoundingClientRect(),
    );
    return inner!.right <= outer!.right && inner!.bottom <= outer!.bottom + 1;
  }, around);
const isFocused = (target: Locator) =>
  target.evaluate((element) => element === document.activeElement);
/** 고치는 카드는 하나뿐이다 */
const typed = (label: '이름' | '태그') => cards().getByRole('textbox', { name: label });
const files = () => readdirSync(join(folder, '짤')).filter((file) => file.endsWith('.mp4'));

describe('한 말로 찾기', () => {
  it('짤에서 한 말로 찾고, 찾은 말을 보여준다', async () => {
    await openLibrary();
    expect(await card('한타').innerText()).toContain('말 안녕하세요 오늘은');
    // 말이 없는 짤에는 아무것도 적지 않는다.
    expect(await card('조용한 짤').locator('.said').count()).toBe(0);

    await search().fill('이걸이긴다고');
    expect(await names()).toEqual(['한타']);
    const mark = card('한타').locator('mark');
    expect(await mark.innerText()).toBe('이걸 이긴다고');
    expect(await fitsIn(mark, '.said')).toBe(true);

    await search().fill('올게요');
    expect(await names()).toEqual(['먹방']);
    // 이름이나 태그로 찾았으면 말에는 표시가 없다.
    await search().fill('감탄');
    expect(await names()).toEqual(['한타']);
    expect(await cards().locator('mark').count()).toBe(0);
  });

  it('찾은 짤이 없으면, 받아쓴 말이 없어서 말로는 찾지 못한 짤이 몇 개인지 알려준다', async () => {
    await openLibrary();
    await search().fill('진다고');
    expect(await cards().count()).toBe(0);
    expect(await page.locator('.empty').innerText()).toBe(
      '‘진다고’로 찾은 짤이 없어요. 받아쓴 말이 없는 짤 1개는 이름, 태그, 방송으로만 찾았어요.',
    );
  });

  it('편집 화면의 짤 목록에서도 한 말로 찾는다', async () => {
    const id = await page.evaluate(() => window.lorecut.startNewEdit(1));
    expect(id).toBeGreaterThan(0);
    await page.reload();
    await page.getByRole('list', { name: '편집본' }).getByRole('button').first().click();
    await button('짤', true).click();
    const items = page.getByRole('list', { name: '넣을 짤' }).getByRole('listitem');
    await until(async () => expect(await items.count()).toBe(3));
    expect(await items.nth(1).innerText()).toContain('안녕하세요');
    expect(await items.nth(2).locator('.said').count()).toBe(0);

    await search().fill('이걸 이긴다고');
    expect(await items.count()).toBe(1);
    expect(await items.innerText()).toContain('한타');
    // 목록이 좁아도 찾은 말이 보인다.
    expect(await fitsIn(items.locator('mark'), '.said')).toBe(true);
  });
});

describe('짤 고치기', () => {
  it('이름과 태그를 고치면 파일 이름도 바뀐다. 짤을 쓴 편집본은 그대로 이어진다', async () => {
    const id = await page.evaluate(async (board) => {
      const [, meme] = await window.lorecut.memes();
      const framing = { fit: 'fill', x: 0.5 } as const;
      const clip = { id: 1, kind: 'meme', memeId: meme!.id, startMs: 0, endMs: 2_000 } as const;
      const edit = await window.lorecut.startNewEdit(1);
      const clips = [{ ...clip, framing }];
      await window.lorecut.saveEdit(edit, { ...board, name: '짤 쓴 편집본', clips });
      return edit;
    }, emptyBoard());
    await page.reload();
    await page.getByRole('list', { name: '편집본' }).getByRole('button').first().click();
    const placed = page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
    await until(async () => expect(await placed.innerText()).toContain('한타'));

    await openLibrary();
    await card('한타').getByRole('button', { name: '고치기' }).click();
    expect(await typed('이름').inputValue()).toBe('한타');
    expect(await typed('태그').inputValue()).toBe('감탄, 웃김');
    expect(await fitsIn(typed('이름'), 'li')).toBe(true);
    // 열면 바로 이름부터 고칠 수 있다.
    expect(await isFocused(typed('이름'))).toBe(true);
    await typed('태그').fill('감탄, 대승');
    await typed('이름').fill('역전 한타');
    await page.keyboard.press('Enter');
    await until(async () => expect(await names()).toEqual(['먹방', '역전 한타', '조용한 짤']));
    expect(files().sort()).toEqual(['먹방.mp4', '역전 한타.mp4', '조용한 짤.mp4']);
    const edited = card('역전 한타');
    expect(await edited.innerText()).toContain('#대승');
    expect(await edited.innerText()).toContain('편집본 ‘짤 쓴 편집본’에 썼어요');
    expect(await isFocused(edited.getByRole('button', { name: '고치기' }))).toBe(true);
    await search().fill('대승');
    expect(await names()).toEqual(['역전 한타']);
    // 카드에서 그대로 재생된다.
    await edited.locator('video').evaluate((video: HTMLVideoElement) => video.play());

    await button('돌아가기').click();
    await until(async () => expect(await placed.innerText()).toContain('역전 한타'));
    const made = await page.evaluate(async (edit) => {
      const { edit: board } = (await window.lorecut.openEdit(edit))!;
      const choice = { shortSide: 720, fps: 30, quality: 'small' } as const;
      return window.lorecut.makeShort(edit, choice, { board });
    }, id);
    expect(made).toMatchObject({ ok: true });
  });

  it('그만두면 그대로고, 이름을 비우면 방송 제목과 시각을 쓴다', async () => {
    await openLibrary();
    await card('한타').getByRole('button', { name: '고치기' }).click();
    await typed('이름').fill('잘못 쓴 이름');
    await page.keyboard.press('Escape');
    expect(await names()).toEqual(['먹방', '한타', '조용한 짤']);

    await card('한타').getByRole('button', { name: '고치기' }).click();
    expect(await typed('이름').inputValue()).toBe('한타');
    await typed('이름').fill('  ');
    await typed('태그').fill('');
    await button('저장', true).click();
    await until(async () => expect(await names()).toEqual(['먹방', '젤리컵 0:00:04', '조용한 짤']));
    expect(files()).toContain('젤리컵 0-00-04.mp4');
    expect(await card('젤리컵 0:00:04').locator('.chip').count()).toBe(0);
  });

  it('파일 이름을 바꾸지 못하면 알려준다. 적던 것은 그대로 있어서 다시 저장할 수 있다', async () => {
    await openLibrary();
    await card('한타').getByRole('button', { name: '고치기' }).click();
    await typed('이름').fill('역전');
    chmodSync(join(folder, '짤'), 0o500);
    try {
      await button('저장', true).click();
      await until(async () =>
        expect(await cards().getByRole('alert').textContent()).toContain('고치지 못했어요'),
      );
    } finally {
      chmodSync(join(folder, '짤'), 0o700);
    }
    expect(await page.evaluate(() => window.lorecut.memes())).toMatchObject([
      { name: '먹방' },
      { name: '한타', file: '한타.mp4', missing: false },
      { name: '조용한 짤' },
    ]);
    expect(await typed('이름').inputValue()).toBe('역전');
    await button('저장', true).click();
    await until(async () => expect(await names()).toEqual(['먹방', '역전', '조용한 짤']));
    expect(files()).toContain('역전.mp4');
  });
});
