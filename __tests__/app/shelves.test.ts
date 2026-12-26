import { copyFileSync, existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyBoard } from '@/core/edit';
import { app, button, choose, find, page, start, stop, until, watchShell } from '../support/app';
import { makeImage, makeVideo } from '../support/video';

// 방송인마다 나눈 칸과 공용 밈 칸을 진짜 앱에서 확인한다.

let folder: string;
const at = (name: string) => join(folder, name);
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-shelves-'));
  makeVideo(at('방송.mp4'), { seconds: 60 });
  makeVideo(at('coffin.mp4'), { seconds: 2 });
  makeVideo(at('띠링.m4a'), { seconds: 1, output: ['-vn'] });
  makeImage(at('놀람.png'), 'red');
  await start();
  await find();
});
afterEach(async () => {
  await stop();
  rmSync(folder, { recursive: true });
});

const shelf = (name: string) => page.getByRole('region', { name, exact: true });
const cards = (name: string) =>
  shelf(name).getByRole('list', { name, exact: true }).getByRole('listitem');
const names = async (shelfName: string) =>
  (await cards(shelfName).getByRole('heading').allInnerTexts()).map((n) => n.trim());
const search = () => page.getByRole('searchbox', { name: '짤 찾기' });
/** 고치는 카드는 하나뿐이다 */
const typed = (label: string) => page.getByRole('textbox', { name: label, exact: true });
const put = async (shelfName: string, file: string) => {
  await choose(at(file));
  await shelf(shelfName).getByRole('button', { name: '파일 넣기', exact: true }).first().click();
};
/** Finder에서 끌어다 놓은 것처럼 한다. */
const dropOn = async (target: Locator, file: string) => {
  const input = await page.evaluateHandle(() => {
    const element = document.createElement('input');
    element.type = 'file';
    return element;
  });
  await input.asElement()!.setInputFiles(at(file));
  const dataTransfer = await page.evaluateHandle((element) => {
    const data = new DataTransfer();
    data.items.add((element as HTMLInputElement).files![0]!);
    return data;
  }, input);
  await target.dispatchEvent('dragover', { dataTransfer });
  await target.dispatchEvent('drop', { dataTransfer });
};
const link = async () => {
  await choose(at('방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
};
const saveScene = (name: string) =>
  page.evaluate(async (label) => {
    const scene = { startMs: 1_000, endMs: 4_000 };
    const candidate = { ...scene, peakMs: 1_000, reasons: [], verdict: 'picked' } as const;
    await window.lorecut.saveMeme(
      1,
      { ...candidate, reasons: [] },
      { name: label, tags: [], ...scene },
    );
  }, name);

describe('두 칸', () => {
  it('보던 방송인의 짤이 위, 공용 밈이 아래다. 언제 추천에 나오는지 적혀 있다', async () => {
    await link();
    await saveScene('한숨');
    await button('짤 보관함').click();
    await until(async () => expect(await names('새벽곰의 짤')).toEqual(['한숨']));
    const titles = await page
      .getByRole('region')
      .getByRole('heading', { level: 2 })
      .allInnerTexts();
    expect(titles).toEqual(['새벽곰의 짤', '공용 밈']);
    expect(await shelf('새벽곰의 짤').innerText()).toContain('새벽곰의 방송을 편집할 때만');
    expect(await shelf('공용 밈').innerText()).toContain('누구의 방송에서나');
  });

  it('보던 방송인의 짤이 없어도 칸이 있어서, 만들어 둔 파일을 넣을 수 있다', async () => {
    await button('짤 보관함').click();
    await until(async () => expect(await shelf('새벽곰의 짤').count()).toBe(1));
    expect(await shelf('새벽곰의 짤').innerText()).toContain('아직 새벽곰의 짤이 없어요');
    await put('새벽곰의 짤', 'coffin.mp4');
    await until(async () => expect(await names('새벽곰의 짤')).toEqual(['coffin']));
    // 카드에서 그대로 재생된다.
    await cards('새벽곰의 짤')
      .locator('video')
      .evaluate((video: HTMLVideoElement) => video.play());

    // 첫 화면에서 열어도 그 칸이 그대로 있다.
    await button('돌아가기').click();
    await button('방송 목록').click();
    await button('짤 보관함').click();
    await until(async () => expect(await names('새벽곰의 짤')).toEqual(['coffin']));
  });

  it('영상, 그림, 소리를 공용 밈으로 넣는다. 끌어다 놓아도 된다', async () => {
    await button('짤 보관함').click();
    await put('공용 밈', '띠링.m4a');
    await until(async () => expect(await names('공용 밈')).toEqual(['띠링']));
    expect(await cards('공용 밈').locator('audio').count()).toBe(1);
    // 재생 막대가 미리보기 밖으로 나가지 않는다.
    const bar = (await cards('공용 밈').locator('audio').boundingBox())!;
    const frame = (await cards('공용 밈').locator('.sound-preview').boundingBox())!;
    expect(bar.x).toBeGreaterThanOrEqual(frame.x);
    expect(bar.x + bar.width).toBeLessThanOrEqual(frame.x + frame.width);
    await dropOn(shelf('공용 밈'), '놀람.png');
    await until(async () => expect(await names('공용 밈')).toEqual(['놀람', '띠링']));
    const image = cards('공용 밈').nth(0).locator('img');
    await until(async () =>
      expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0),
    );
    expect(await cards('공용 밈').nth(0).innerText()).toContain('놀람.png');
    // 칸 밖에 놓은 파일은 앱의 화면을 바꾸지 않는다.
    await dropOn(page.locator('.library > header'), 'coffin.mp4');
    expect(await names('공용 밈')).toEqual(['놀람', '띠링']);
    expect(await page.getByRole('heading', { name: '짤 보관함' }).count()).toBe(1);
  });

  it('읽지 못하는 파일은 알려준다. 고르지 않고 닫으면 그대로다', async () => {
    copyFileSync(at('놀람.png'), at('글.txt'));
    await button('짤 보관함').click();
    await choose(null);
    await shelf('공용 밈').getByRole('button', { name: '파일 넣기', exact: true }).first().click();
    await dropOn(shelf('공용 밈'), '글.txt');
    await until(async () =>
      expect(await page.getByRole('alert').innerText()).toContain('글.txt 파일은 읽을 수 없어요'),
    );
    expect(await names('공용 밈')).toEqual([]);
  });
});

describe('밈 사전', () => {
  const entries = () => page.getByRole('list', { name: '밈 사전' }).getByRole('listitem');
  const entry = (name: string) => entries().filter({ has: page.getByText(name, { exact: true }) });

  it('널리 쓰는 밈의 뜻과 쓰는 때를 보여주고, 거기에 파일을 넣으면 카드가 된다', async () => {
    await button('짤 보관함').click();
    await until(async () => expect(await entry('무야호').count()).toBe(1));
    const count = await entries().count();
    expect(await entry('무야호').innerText()).toContain('언제 쓰나');
    await choose(at('coffin.mp4'));
    await entry('무야호').getByRole('button', { name: '‘무야호’ 파일 넣기' }).click();
    await until(async () => expect(await names('공용 밈')).toEqual(['무야호']));
    expect(await cards('공용 밈').innerText()).toContain('언제 쓰나');
    expect(await cards('공용 밈').innerText()).toContain('coffin.mp4');
    expect(await entry('무야호').count()).toBe(0);
    expect(await entries().count()).toBe(count - 1);
    // 빼면 사전으로 돌아온다.
    await cards('공용 밈').getByRole('button', { name: '빼기', exact: true }).click();
    await cards('공용 밈').getByRole('button', { name: '보관함에서 빼기' }).click();
    await until(async () => expect(await entry('무야호').count()).toBe(1));
  });

  it('파일 이름에 밈의 이름이 있으면 알아서 채운다', async () => {
    renameSync(at('coffin.mp4'), at('무야호 원본.mp4'));
    await button('짤 보관함').click();
    await put('공용 밈', '무야호 원본.mp4');
    await until(async () => expect(await names('공용 밈')).toEqual(['무야호']));
    expect(await entry('무야호').count()).toBe(0);
  });

  it('찾는 말이 있으면 사전에서도 찾는다', async () => {
    await button('짤 보관함').click();
    await search().fill('무야호');
    await until(async () => expect(await entries().count()).toBe(1));
    expect(await page.getByText(/찾은 짤이 없어요/).count()).toBe(0);
    await search().fill('절대로 없는 말');
    expect(await page.getByText(/찾은 짤이 없어요/).count()).toBe(1);
  });

  it('아래를 보다가 찾아도 찾은 것이 맨 위부터 보인다', async () => {
    const scrolled = () => page.evaluate(() => window.scrollY);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setContentSize(1_000, 700),
    );
    await button('짤 보관함').click();
    await entries().last().scrollIntoViewIfNeeded();
    expect(await scrolled()).toBeGreaterThan(100);
    // 찾은 것이 많아서 여전히 스크롤해야 다 보인다.
    await search().fill('는');
    await until(async () => expect(await scrolled()).toBe(0));
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(800);
  });
});

describe('종류와 언제 쓰나', () => {
  it('적으면 카드에 나오고, 적은 말로 찾을 수 있다', async () => {
    await link();
    await saveScene('한숨');
    await button('짤 보관함').click();
    const card = cards('새벽곰의 짤');
    await card.getByRole('button', { name: '고치기' }).click();
    const kind = page.getByRole('combobox', { name: '종류' });
    // 종류를 고르면 언제 쓰나에 예를 보여준다.
    await kind.selectOption({ label: '큰소리' });
    expect(await typed('언제 쓰나').getAttribute('placeholder')).toContain('뒤집혔을 때');
    await kind.selectOption({ label: '리액션' });
    await typed('한 줄').fill('팀원을 보고 한숨을 쉼');
    await typed('언제 쓰나').fill('말이 안 통할 때');
    await button('저장', true).click();
    await until(async () => expect(await card.innerText()).toContain('말이 안 통할 때'));
    expect(await card.innerText()).toContain('리액션');
    expect(await card.innerText()).toContain('팀원을 보고 한숨을 쉼');
    await search().fill('안 통할 때');
    expect(await names('새벽곰의 짤')).toEqual(['한숨']);
    await search().fill('큰소리');
    expect(await cards('새벽곰의 짤').count()).toBe(0);
  });

  it('공용 밈에도 적는다. 종류는 방송인의 짤에만 있다', async () => {
    await button('짤 보관함').click();
    await put('공용 밈', 'coffin.mp4');
    const card = cards('공용 밈');
    await card.getByRole('button', { name: '고치기' }).click();
    expect(await page.getByRole('combobox', { name: '종류' }).count()).toBe(0);
    await typed('이름').fill('관짝');
    await typed('언제 쓰나').fill('방금 크게 망했을 때');
    await page.keyboard.press('Enter');
    await until(async () => expect(await names('공용 밈')).toEqual(['관짝']));
    expect(await card.innerText()).toContain('방금 크게 망했을 때');
    expect(existsSync(at('coffin.mp4'))).toBe(true);
  });
});

describe('파일로 넣은 짤', () => {
  it('Finder에서 보고, 보관함에서 뺀다. 빼도 파일은 남는다', async () => {
    const asked = await watchShell();
    await button('짤 보관함').click();
    await put('공용 밈', 'coffin.mp4');
    const card = cards('공용 밈');
    await card.getByRole('button', { name: 'Finder에서 보기' }).click();
    await until(async () => expect(await asked()).toEqual([`보기 ${at('coffin.mp4')}`]));
    await card.getByRole('button', { name: '빼기', exact: true }).click();
    expect(await card.innerText()).toContain('파일은 그대로 있어요');
    await card.getByRole('button', { name: '그대로 두기' }).click();
    expect(await card.count()).toBe(1);
    await card.getByRole('button', { name: '빼기', exact: true }).click();
    await card.getByRole('button', { name: '보관함에서 빼기' }).click();
    await until(async () => expect(await card.count()).toBe(0));
    expect(existsSync(at('coffin.mp4'))).toBe(true);
    expect(await asked()).toHaveLength(1);
  });

  it('파일을 옮겼으면 못 찾는다고 알려주고, 다시 고르면 이어진다', async () => {
    await button('짤 보관함').click();
    await put('공용 밈', 'coffin.mp4');
    const card = cards('공용 밈');
    await until(async () => expect(await card.count()).toBe(1));
    renameSync(at('coffin.mp4'), at('옮긴 것.mp4'));
    await button('돌아가기').click();
    await button('짤 보관함').click();
    await until(async () => expect(await card.innerText()).toContain('파일이 그 자리에 없어요'));

    await choose(at('놀람.png'));
    await card.getByRole('button', { name: '다시 찾기' }).click();
    await until(async () => expect(await card.getByRole('alert').count()).toBe(1));
    await choose(at('옮긴 것.mp4'));
    await card.getByRole('button', { name: '다시 찾기' }).click();
    await until(async () => expect(await card.innerText()).toContain('옮긴 것.mp4'));
    expect(await names('공용 밈')).toEqual(['coffin']);
    expect(await card.locator('video').count()).toBe(1);
  });

  it('편집 화면의 짤 목록에 칸마다 나온다. 넣으면 파일 목록에는 두 번 나오지 않는다', async () => {
    await page.evaluate(
      async ([video, sound]) => {
        await window.lorecut.addFileMemes({ channel: '새벽곰' }, [video!]);
        await window.lorecut.addFileMemes({ channel: null }, [sound!]);
        await window.lorecut.addFileMemes({ channel: '순두부' }, [
          video!.replace('coffin.mp4', '놀람.png'),
        ]);
      },
      [at('coffin.mp4'), at('띠링.m4a')],
    );
    await page.evaluate(async (board) => {
      const id = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(id, { ...board, name: '새 편집본' });
    }, emptyBoard());
    await page.reload();
    await page.getByRole('list', { name: '편집본' }).getByRole('button').first().click();
    await button('짤', true).click();
    const panel = page.getByRole('region', { name: '넣을 것' });
    await until(async () =>
      expect(await panel.getByRole('heading').allInnerTexts()).toEqual([
        '새벽곰의 짤',
        '공용 밈',
        '순두부의 짤',
      ]),
    );
    await button('‘coffin’ 넣기').click();
    const placed = page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
    await until(async () => expect(await placed.innerText()).toContain('coffin'));
    await button('‘띠링’ 깔기').click();
    const sounds = page.getByRole('list', { name: '소리' }).getByRole('listitem');
    await until(async () => expect(await sounds.count()).toBe(1));

    await button('파일', true).click();
    expect(await panel.getByRole('listitem').count()).toBe(0);
    // 효과음은 오디오 칸에서도 찾는다. 짤로 넣은 것이라 여기서는 빼지 못한다.
    await button('오디오').click();
    const audio = page.getByRole('region', { name: '넣을 소리' });
    expect(await audio.getByRole('listitem').innerText()).toContain('띠링.m4a');
    expect(await audio.getByRole('button', { name: /목록에서 빼기/ }).count()).toBe(0);
  });
});
