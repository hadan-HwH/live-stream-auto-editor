import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CHAT_LOOK } from '@/core/chat-overlay';
import { emptyBoard, fileClip, type Board, type Clip } from '@/core/edit';
import type { ChatMessage } from '@/core/types';
import { button, choose, find, folder, page, startWith, stop, until } from '../support/app';
import { scene } from '../support/board';
import { makeImage, makeVideo, pictureAt } from '../support/video';

// 그때 올라온 채팅을 영상 위에 띄우는 것을 진짜 앱에서 확인한다.

const chat = (atS: number, text: string, userNo: number): ChatMessage => ({
  atMs: atS * 1_000,
  kind: 'chat',
  text,
  userNo,
});
let videos: string;
const inVideos = (name: string) => join(videos, name);
beforeAll(async () => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-chat-'));
  makeVideo(inVideos('방송.mp4'), { seconds: 40, size: '320x180', brightness: '150' });
  makeImage(inVideos('그림.png'), 'gray');
  // 가짜 방송에는 10초마다 ‘안녕하세요 반가워요’도 올라온다.
  await startWith([
    chat(8, '가자', 2_001),
    chat(12, '이걸 이긴다고', 2_002),
    chat(14, '{:d_47:}', 2_003),
    chat(15, '미쳤다 {:d_1:}', 2_004),
    chat(18, '@누구 이거 봤어?', 2_005),
  ]);
  // 조용하던 방송에 다섯 명이 한꺼번에 말해서, 여기도 후보가 된다.
  await find(3);
  await choose(inVideos('방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
});
afterAll(async () => {
  await stop();
  rmSync(videos, { recursive: true });
});

const saved = (id: number) =>
  page.evaluate(async (edit) => (await window.lorecut.openEdit(edit))!.edit, id);
const press = (key: string) => page.keyboard.press(key);
const lines = () => page.getByRole('list', { name: '올라온 채팅' }).getByRole('listitem');
const time = () => page.locator('.timecode b').textContent();

/** 편집본을 만들어 채팅 칸을 연다. */
const open = async (name: string, clips: Clip[], more: Partial<Board> = {}) => {
  const id = await page.evaluate(
    async ([board, title]) => {
      const edit = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(edit, { name: title, ...board });
      return edit;
    },
    [{ ...emptyBoard(clips), ...more }, name] as const,
  );
  await page.reload();
  await page.getByRole('list', { name: '편집본' }).getByText(name, { exact: true }).click();
  await button('채팅', true).click();
  return id;
};
const [columns, rows] = [18, 32];
/** 미리보기의 밝기. 같은 화면이 두 번 나올 때까지 기다린다 */
const preview = async (): Promise<number[][]> => {
  let last = '';
  await until(async () => {
    const png = await page
      .getByLabel('미리보기 화면')
      .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL().split(',')[1]!);
    const isSame = png === last;
    last = png;
    expect(isSame).toBe(true);
  });
  writeFileSync(inVideos('미리보기.png'), Buffer.from(last, 'base64'));
  return pictureAt(inVideos('미리보기.png'), 0, columns, rows);
};
/** 달라진 칸의 자리(가로, 세로) */
const changedIn = (a: number[][], b: number[][]) =>
  a.flatMap((row, y) => row.flatMap((v, x) => (Math.abs(v - b[y]![x]!) > 12 ? [[x, y]] : [])));

describe('그때 채팅 띄우기', () => {
  it('채팅을 쓴 사람은 화면에 넘기지 않는다', async () => {
    const read = await page.evaluate(() => window.lorecut.chat(1));
    expect(read.length).toBeGreaterThan(5);
    for (const line of read) expect(Object.keys(line).sort()).toEqual(['atMs', 'text']);
  });

  it('장면에 올라온 채팅을 늘어놓고, 켜면 그 순간에 화면에 나온다', async () => {
    const id = await open('띄우기', [scene(1, 4, 18)]);
    await until(async () =>
      expect(await lines().allTextContents()).toEqual([
        // 시작할 때 이미 떠 있는 줄부터 나온다.
        ...['0:00.0안녕하세요 반가워요', '0:01.0가자', '0:03.0안녕하세요 반가워요'],
        ...['0:05.0이걸 이긴다고', '0:08.0미쳤다', '0:13.0안녕하세요 반가워요'],
      ]),
    );
    await lines().nth(4).getByText('미쳤다').click();
    await until(async () => expect(await time()).toBe('0:08.0'));
    const before = await preview();
    await page.getByRole('checkbox', { name: '이 장면에 채팅 띄우기' }).check();
    await until(async () => expect((await saved(id)).clips[0]!.chat).toEqual(CHAT_LOOK));
    const changed = changedIn(before, await preview());
    expect(changed.length).toBeGreaterThan(8);
    // 채팅 칸 밖은 그대로다.
    for (const [x, y] of changed) {
      expect(x! / columns).toBeLessThan(0.6);
      expect(y! / rows).toBeGreaterThan(0.45);
      expect(y! / rows).toBeLessThan(0.7);
    }
    await press('Meta+KeyZ');
    await until(async () => expect((await saved(id)).clips[0]).not.toHaveProperty('chat'));
    expect(changedIn(before, await preview())).toEqual([]);
  });

  it('네모를 누른 뒤에도 단축키가 듣는다. Tab으로 고른 네모는 스페이스로 켜고 끈다', async () => {
    const id = await open('네모', [scene(1, 4, 18)]);
    const box = page.getByRole('checkbox', { name: '이 장면에 채팅 띄우기' });
    await box.check();
    await press('Space');
    await button('멈춤', true).waitFor();
    expect(await box.isChecked()).toBe(true);
    await press('Space');
    await button('재생', true).waitFor();
    await button('채팅', true).focus();
    for (let i = 0; i < 9 && !(await box.evaluate((b) => b === document.activeElement)); i++) {
      await press('Tab');
    }
    await press('Space');
    await until(async () => expect((await saved(id)).clips[0]).not.toHaveProperty('chat'));
    expect(await button('재생', true).count()).toBe(1);
  });

  it('한 줄을 숨기면 화면에서도 사라지고, 다시 보이게 할 수 있다', async () => {
    const id = await open('숨기기', [scene(1, 4, 18, { chat: CHAT_LOOK })]);
    await lines().nth(4).getByText('미쳤다').click();
    const before = await preview();
    await button('이걸 이긴다고 숨기기').click();
    await until(async () => expect((await saved(id)).clips[0]!.chat?.hidden).toEqual([12_000]));
    expect(changedIn(before, await preview()).length).toBeGreaterThan(0);
    await button('이걸 이긴다고 다시 보이기').click();
    await until(async () => expect((await saved(id)).clips[0]!.chat).toEqual(CHAT_LOOK));
    expect(changedIn(before, await preview())).toEqual([]);
  });

  it('마음에 드는 채팅을 글자로 넣는다', async () => {
    const id = await open('글자로', [scene(1, 4, 18)]);
    await button('이걸 이긴다고 글자로 넣기').click();
    await until(async () =>
      expect((await saved(id)).texts).toMatchObject([
        { text: '이걸 이긴다고', startMs: 5_000, endMs: 8_000 },
      ]),
    );
    expect(await page.getByLabel('글자 내용').inputValue()).toBe('이걸 이긴다고');
  });

  it('모양과 자리는 띄운 장면이 모두 같이 바뀐다', async () => {
    const id = await open('모양', [scene(1, 4, 8), scene(2, 10, 18)]);
    await button('모든 장면에 띄우기').click();
    await until(async () =>
      expect((await saved(id)).clips.map((c) => c.chat)).toEqual([CHAT_LOOK, CHAT_LOOK]),
    );
    const looks = async () => {
      const [first, second] = (await saved(id)).clips.map((c) => c.chat!);
      expect(first).toEqual(second);
      return first!;
    };
    await button('오른쪽 위', true).click();
    await until(async () => expect((await looks()).x).toBeGreaterThan(0.6));
    await button('3줄', true).click();
    await until(async () => expect((await looks()).rows).toBe(3));
    // 귀퉁이에 붙은 채로 줄어든다.
    expect(await button('오른쪽 위', true).getAttribute('aria-pressed')).toBe('true');
    await page.getByRole('slider', { name: '먼저 띄우기' }).focus();
    await press('ArrowRight');
    await until(async () => expect((await looks()).earlyMs).toBe(3_500));
    await button('모든 장면에서 끄기').click();
    await until(async () =>
      expect((await saved(id)).clips.every((c) => c.chat === undefined)).toBe(true),
    );
  });

  it('미리보기에서 끌어 옮기고, 모서리를 끌어 키운다', async () => {
    const id = await open('끌기', [scene(1, 4, 18, { chat: CHAT_LOOK })]);
    await lines().nth(4).getByText('미쳤다').click();
    await preview();
    const screen = (await page.getByLabel('미리보기 화면').boundingBox())!;
    const at = (x: number, y: number) =>
      [screen.x + x * screen.width, screen.y + y * screen.height] as const;
    await page.mouse.move(...at(CHAT_LOOK.x, CHAT_LOOK.y));
    await page.mouse.down();
    await page.mouse.move(...at(CHAT_LOOK.x + 0.1, CHAT_LOOK.y - 0.2), { steps: 5 });
    await page.mouse.up();
    await until(async () => {
      const { x, y } = (await saved(id)).clips[0]!.chat!;
      expect(x).toBeCloseTo(CHAT_LOOK.x + 0.1, 1);
      expect(y).toBeCloseTo(CHAT_LOOK.y - 0.2, 1);
    });
    const corner = (await page.locator('.outline .se').boundingBox())!;
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + 30, corner.y + 30, { steps: 5 });
    await page.mouse.up();
    await until(async () =>
      expect((await saved(id)).clips[0]!.chat!.size).toBeGreaterThan(CHAT_LOOK.size),
    );
  });

  it('뽑은 영상에도 미리보기와 같은 채팅이 같은 때에 나온다', async () => {
    const look = { ...CHAT_LOOK, size: 60, hidden: [10_000] };
    await open('뽑기', [scene(1, 20, 21), scene(2, 4, 18, { speed: 2, chat: look })], {
      texts: [],
    });
    const seen: number[][][] = [];
    const at = [0.5, 1.2, 4, 7];
    await press('Home');
    for (const s of at) {
      for (let i = 0; i < 30; i++) await press('ArrowUp');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      for (let i = 0; i < Math.floor(s); i++) await press('Shift+ArrowRight');
      for (let i = 0; i < Math.round((s % 1) * 30); i++) await press('ArrowRight');
      await page.waitForTimeout(300);
      seen.push(await preview());
    }
    expect(changedIn(seen[1]!, seen[2]!).length).toBeGreaterThan(5);
    await button('내보내기').click();
    await button('MP4로 뽑기').click();
    const file = join(folder, '짤', '숏츠', '뽑기.mp4');
    await vi.waitFor(() => expect(existsSync(file)).toBe(true), 60_000);
    at.forEach((s, i) => {
      expect(changedIn(seen[i]!, pictureAt(file, Math.round(s * 60), columns, rows))).toEqual([]);
    });
  });

  it('띄울 채팅이 없으면 왜 없는지 알려준다', async () => {
    const files = (await page.evaluate(
      (paths) => window.lorecut.addFiles(paths),
      [inVideos('그림.png')],
    ))!.added;
    await open('그림만', [{ id: 1, ...fileClip(files[0]!) } as Clip]);
    await page.getByText('방송 장면이나 짤을 넣으면').waitFor();
    // 20초부터는 같은 글만 이어져서 하나만 남는다.
    await open('조용한 곳', [scene(1, 34, 36)]);
    await page.getByText('이 장면에는 띄울 채팅이 없어요').waitFor();
  });
});
