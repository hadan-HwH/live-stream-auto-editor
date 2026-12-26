import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CENTER, emptyBoard, type Board, type Clip } from '@/core/edit';
import {
  button,
  candidates,
  choose,
  enterLink,
  find,
  folder,
  openFound,
  page,
  relaunch,
  server,
  start,
  stop,
  until,
  watchShell,
} from '../support/app';
import { broadcastChats, HOUR } from '../support/broadcast';
import { firstPicture, makeVideo, secondsShown } from '../support/video';

let videos: string;
/** 가짜 방송과 길이가 같은 영상 */
let whole: string;
/** 왼쪽이 어둡고 오른쪽이 밝은 5초짜리 영상 */
let sloped: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-edit-'));
  [whole, sloped] = [join(videos, '젤리컵 방송.mp4'), join(videos, '왼쪽이 어두움.mp4')];
  makeVideo(whole, { seconds: 3_600, framesPerSecond: 2, output: ['-an'] });
  makeVideo(sloped, { seconds: 5, size: '320x180', brightness: '40+180*X/W' });
});
afterAll(() => rmSync(videos, { recursive: true }));

const link = async (broadcastId: number, path: string) => {
  await choose(path);
  await page.evaluate((id) => window.lorecut.linkSource(id), broadcastId);
};
/** 후보를 모두 고르고 앞에서부터 이만큼만 남긴다. 0:19:40부터 하나, 0:49:40부터 하나다. */
const pickAll = (broadcastId: number, seconds: number) =>
  page.evaluate(
    async ([id, lengthMs]) => {
      const { candidates } = (await window.lorecut.open(id))!;
      for (const c of candidates) {
        await window.lorecut.trim(id, c, { startMs: c.startMs, endMs: c.startMs + lengthMs });
      }
    },
    [broadcastId, seconds * 1_000] as const,
  );
const scene = (id: number, startS: number, endS: number, broadcastId = 1): Clip => ({
  id,
  kind: 'scene',
  broadcastId,
  startMs: startS * 1_000,
  endMs: endS * 1_000,
  framing: CENTER,
});

/** 타임라인에 놓인 클립 */
const placed = () => page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
const edits = () => page.getByRole('list', { name: '편집본' }).getByRole('listitem');
const material = (name: '넣을 장면' | '넣을 짤') =>
  page.getByRole('list', { name }).getByRole('listitem');
const handle = (name: '시작' | '끝') => page.getByRole('slider', { name, exact: true });
const press = async (key: string, times = 1) => {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
};

const screen = () => page.getByLabel('미리보기 화면');
/** 화면에 그린 영상의 파일 시각(초). 재생 중이 아니면 멈춘 곳이다 */
const shownAt = () => screen().evaluate((canvas) => Number((canvas as HTMLElement).dataset.at));
const exportMp4 = async () => {
  await button('내보내기').click();
  await button('MP4로 뽑기').click();
};
const isPlaying = async () => (await button('멈춤').count()) > 0;
const saved = (id: number) =>
  page.evaluate(async (edit) => (await window.lorecut.openEdit(edit))!.edit, id);
const savedClips = async (id: number) => (await saved(id)).clips;
/** 저장된 클립의 시작과 끝(초) */
const spans = async (id: number) =>
  (await savedClips(id)).map((c) => [c.startMs / 1_000, c.endMs / 1_000]);
const order = async (id: number) => (await savedClips(id)).map((c) => c.id);

/** 이 클립들을 놓은 편집본을 만들어 첫 화면에서 연다. */
const openEdit = async (clips: Clip[], name = '젤리컵', more: Partial<Board> = {}) => {
  const id = await page.evaluate(
    async ([board, title]) => {
      const edit = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(edit, { name: title, ...board });
      return edit;
    },
    [{ ...emptyBoard(clips), ...more }, name] as const,
  );
  await page.reload();
  await edits().first().getByRole('button').first().click();
  await until(async () => expect(await placed().count()).toBe(clips.length));
  return id;
};
const shortFolder = () => join(folder, '짤', '숏츠');
const shorts = () => (existsSync(shortFolder()) ? readdirSync(shortFolder()).sort() : []);

describe('편집 시작', () => {
  beforeEach(async () => {
    await start();
    await find();
  });
  afterEach(stop);

  it('고른 장면이 방송 순서대로 깔리고, 처음부터 끝까지 이어서 재생된다', async () => {
    expect(await button('편집하기').isDisabled()).toBe(true);
    expect(await button('편집하기').getAttribute('title')).toContain('먼저 장면을');
    await link(1, whole);
    await pickAll(1, 2);
    await button('방송 목록').click();
    await openFound();
    await button('편집하기').click();
    await until(async () => expect(await placed().count()).toBe(2));
    const [first, second] = await placed().allInnerTexts();
    expect(first).toContain('0:19:40');
    expect(second).toContain('0:49:40');

    await until(async () => expect(await shownAt()).toBe(1_180));
    await button('재생').click();
    await until(async () => expect(await shownAt()).toBeGreaterThan(2_980));
    expect(await placed().nth(1).getAttribute('aria-current')).toBe('true');
    await until(async () => expect(await isPlaying()).toBe(false));
    expect(await page.getByText('0:04.0', { exact: true }).count()).toBe(1);

    // 돌아갔다가 다시 누르면 하던 편집본이 열린다.
    await button('돌아가기').click();
    await button('편집하기').click();
    await until(async () => expect(await placed().count()).toBe(2));
    await button('돌아가기').click();
    await button('방송 목록').click();
    await until(async () => expect(await edits().count()).toBe(1));
  });

  it('지난 방송의 짤을 찾아 오늘 방송의 숏츠에 끼워 넣고 MP4로 뽑는다', async () => {
    await link(1, whole);
    await pickAll(1, 2);
    await page.evaluate(async () => {
      const { candidates } = (await window.lorecut.open(1))!;
      const c = candidates.find((one) => one.startMs === 2_980_000)!;
      const draft = { name: '이걸 이긴다고', tags: ['감탄'], ...c.scene! };
      await window.lorecut.saveMeme(1, c, draft);
    });

    server.videos[2] = {
      title: '솔로랭크',
      channel: '새벽곰',
      durationMs: HOUR,
      chats: broadcastChats,
    };
    await button('방송 목록').click();
    await enterLink('https://chzzk.naver.com/video/2');
    await until(async () => expect(await candidates().count()).toBe(2));
    await link(2, whole);
    await pickAll(2, 3);
    await button('방송 목록').click();
    await openFound();
    await button('편집하기').click();
    await until(async () => expect(await placed().count()).toBe(2));

    // 첫 장면을 보는 채로 짤을 넣으면 바로 뒤에 들어간다.
    await button('짤', true).click();
    await page.getByRole('searchbox', { name: '짤 찾기' }).fill('이긴');
    await material('넣을 짤').getByRole('button', { name: /넣기/ }).click();
    await until(async () => expect(await placed().count()).toBe(3));
    expect(await placed().nth(1).innerText()).toContain('이걸 이긴다고');
    await until(async () => expect(await shownAt()).toBe(0));

    await exportMp4();
    await until(async () => expect(await page.getByText('뽑았어요').count()).toBe(1));
    // 밝기는 7초마다 되풀이된다. 장면 1180초부터 3초, 짤 2980초부터 2초, 장면 2980초부터 3초다.
    const seconds = secondsShown(join(shortFolder(), '솔로랭크.mp4'));
    expect(seconds).toHaveLength(8 * 60);
    expect(Array.from({ length: 8 }, (_, i) => seconds[i * 60 + 45])).toEqual(
      [1_180, 1_181, 1_182, 2_980, 2_981, 2_980, 2_981, 2_982].map((s) => s % 7),
    );
  });

  it('영상 파일이 없으면 어느 방송인지 알려주고, 연결하면 보고 뽑을 수 있다', async () => {
    await pickAll(1, 2);
    await button('방송 목록').click();
    await openFound();
    await button('편집하기').click();
    await until(async () => expect(await page.getByText(/‘젤리컵’.*영상 파일/).count()).toBe(1));
    expect(await button('내보내기').isDisabled()).toBe(true);
    expect(await placed().count()).toBe(2);

    await choose(whole);
    await button('영상 파일 연결').click();
    await until(async () => expect(await shownAt()).toBe(1_180));
    expect(await button('내보내기').isDisabled()).toBe(false);
    expect(await page.getByText(/‘젤리컵’.*영상 파일/).count()).toBe(0);
  });
});

describe('편집', () => {
  beforeAll(async () => {
    await start();
    await find();
    await link(1, whole);
    await pickAll(1, 3);
    server.videos[2] = { title: '솔로랭크', durationMs: HOUR, chats: broadcastChats };
    await page.evaluate(() => window.lorecut.find('https://chzzk.naver.com/video/2'));
    await link(2, sloped);
  });
  afterAll(stop);

  it('보다가 시작과 끝을 정하고, 나누고, 뺀다. 모두 되돌릴 수 있다', async () => {
    const id = await openEdit([scene(1, 1_180, 1_190)]);
    await until(async () => expect(await shownAt()).toBe(1_180));
    await press('Shift+ArrowRight', 4);
    await until(async () => expect(await shownAt()).toBe(1_184));
    await press('KeyI');
    await until(async () => expect(await spans(id)).toEqual([[1_184, 1_190]]));

    // 1186초부터 1187초까지 덜어낸다. 나누면 앞쪽을 보고 있어서 바로 뺄 수 있다.
    await press('Shift+ArrowRight', 2);
    await press('KeyS');
    await press('Shift+ArrowRight');
    await press('KeyS');
    expect(await placed().count()).toBe(3);
    expect(await placed().nth(1).getAttribute('aria-current')).toBe('true');
    await press('Backspace');
    const cut = [
      [1_184, 1_186],
      [1_187, 1_190],
    ];
    await until(async () => expect(await spans(id)).toEqual(cut));
    await until(async () => expect(await shownAt()).toBe(1_187));

    await press('Shift+ArrowRight', 2);
    await press('KeyO');
    await until(async () => expect((await spans(id))[1]).toEqual([1_187, 1_189]));
    await press('Meta+KeyZ', 2);
    await until(async () => expect(await placed().count()).toBe(3));
    await press('Shift+Meta+KeyZ');
    await until(async () => expect(await spans(id)).toEqual(cut));
    await button('되돌리기').click({ clickCount: 5 });
    await until(async () => expect(await spans(id)).toEqual([[1_180, 1_190]]));
    expect(await button('되돌리기').isDisabled()).toBe(true);
  });

  it('손잡이를 끌어 늘리고 줄인다. 끄는 동안 자를 곳이 보이고, 놓을 때 고쳐진다', async () => {
    const id = await openEdit([scene(1, 1_180, 1_190), scene(2, 2_980, 2_990)]);
    const [first, second] = [
      (await placed().nth(0).boundingBox())!,
      (await placed().nth(1).boundingBox())!,
    ];
    const box = (await handle('끝').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 4 * (first.width / 10), y, { steps: 4 });
    await until(async () => expect(await shownAt()).toBeCloseTo(1_186, 1));
    expect((await placed().nth(1).boundingBox())!.x).toBe(second.x);
    expect((await spans(id))[0]).toEqual([1_180, 1_190]);
    await page.mouse.up();
    await until(async () => expect((await spans(id))[0]![1]).toBeCloseTo(1_186, 1));
    expect((await placed().nth(1).boundingBox())!.x).toBeLessThan(second.x);

    await handle('시작').press('Shift+ArrowLeft');
    await until(async () => expect((await spans(id))[0]![0]).toBe(1_179));
    await until(async () => expect(await shownAt()).toBe(1_179));
  });

  it('클립을 끌어 순서를 바꾸고, 목록에서 끌어다 넣는다', async () => {
    const id = await openEdit([scene(1, 100, 103), scene(2, 200, 203), scene(3, 300, 303)]);
    const { width } = (await placed().nth(2).boundingBox())!;
    await placed()
      .nth(0)
      .dragTo(placed().nth(2), { targetPosition: { x: width - 6, y: 12 } });
    await until(async () => expect(await order(id)).toEqual([2, 3, 1]));

    await material('넣을 장면')
      .nth(1)
      .dragTo(placed().nth(0), { targetPosition: { x: 4, y: 12 } });
    await until(async () => expect((await spans(id))[0]).toEqual([2_980, 2_983]));
    expect(await order(id)).toEqual([4, 2, 3, 1]);

    await button('뒤로').click();
    await until(async () => expect(await order(id)).toEqual([2, 4, 3, 1]));
    await button('앞으로').click();
    await until(async () => expect(await order(id)).toEqual([4, 2, 3, 1]));
  });

  it('넣은 장면을 표시하고, 누를 때마다 보고 있는 클립 뒤에 차례로 넣는다', async () => {
    const id = await openEdit([scene(1, 1_180, 1_183), scene(2, 300, 303)]);
    const second = material('넣을 장면').nth(1);
    expect(await material('넣을 장면').nth(0).innerText()).toContain('넣음');
    expect(await second.innerText()).not.toContain('넣음');
    await second.getByRole('button', { name: /넣기/ }).click();
    await until(async () => expect(await order(id)).toEqual([1, 3, 2]));
    expect(await placed().nth(1).getAttribute('aria-current')).toBe('true');
    expect(await second.innerText()).toContain('넣음');
  });

  it('화면을 끌어 고른 곳이 뽑은 영상에 그대로 남는다', async () => {
    const id = await openEdit([scene(1, 0, 1, 2)], '화면');
    await until(async () => expect(await shownAt()).toBe(0));
    const { x, y, width, height } = (await page.locator('.short').boundingBox())!;
    const [cx, cy] = [x + width / 2, y + height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 90, cy, { steps: 5 });
    await page.mouse.up();
    // 화면을 오른쪽으로 끌면 왼쪽이 더 보인다.
    await until(async () => expect((await savedClips(id))[0]!.framing.x).toBeLessThan(0.45));
    expect(await isPlaying()).toBe(false);

    const preview = async () => {
      const file = join(videos, '미리보기.png');
      writeFileSync(file, await page.locator('.short').screenshot());
      return firstPicture(file, 9, 16);
    };
    const exported = async (file: string) => {
      await exportMp4();
      await until(async () => expect(shorts()).toContain(file));
      return firstPicture(join(shortFolder(), file), 9, 16);
    };
    const expectSame = (a: number[][], b: number[][]) => {
      const gaps = a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!)));
      expect(Math.max(...gaps)).toBeLessThan(10);
    };
    const filled = await preview();
    expect(filled[8]![8]! - filled[8]![0]!).toBeGreaterThan(30);
    expectSame(filled, await exported('화면.mp4'));

    await button('전체 보이기').click();
    await until(async () => expect((await savedClips(id))[0]!.framing.fit).toBe('whole'));
    const all = await preview();
    expect(all[0]![4]).toBeLessThan(25);
    expect(all[8]![8]! - all[8]![0]!).toBeGreaterThan(100);
    expectSame(all, await exported('화면 2.mp4'));
  });

  it('한 장면에 맞춘 화면을 같은 방송 장면에 모두 옮긴다', async () => {
    const id = await openEdit([scene(1, 0, 1, 2), scene(2, 2, 3, 2), scene(3, 100, 103)]);
    await page.getByRole('slider', { name: '남길 곳' }).press('Home');
    await button('같은 방송 장면에 모두 적용').click();
    await until(async () =>
      expect((await savedClips(id)).map((c) => c.framing.x)).toEqual([0, 0, 0.5]),
    );
  });

  it('이름을 고치면 저장되고 그 이름으로 뽑힌다. 이름을 쓰는 동안 단축키는 듣지 않는다', async () => {
    const id = await openEdit([scene(1, 1_180, 1_182)]);
    await page.getByLabel('편집본 이름').fill('');
    await page.getByLabel('편집본 이름').pressSequentially('sio 한타');
    await press('Backspace');
    expect(await spans(id)).toEqual([[1_180, 1_182]]);
    const asked = await watchShell();
    await exportMp4();
    await until(async () => expect(await page.getByText('뽑았어요').count()).toBe(1));
    await button('Finder에서 보기').click();
    await until(async () =>
      expect(await asked()).toEqual([`보기 ${join(shortFolder(), 'sio 한.mp4')}`]),
    );
    await button('돌아가기').click();
    await until(async () => {
      const listed = await edits().first().innerText();
      for (const text of ['sio 한', '젤리컵', '클립 1개', '2초', 'MP4로 뽑음']) {
        expect(listed).toContain(text);
      }
    });
  });

  it('뽑은 뒤에 고치면 뽑았다는 말이 사라지고, 되돌리면 다시 나온다', async () => {
    const made = () => page.getByText('뽑았어요').count();
    await openEdit([scene(1, 1_180, 1_182)], '고칠 편집본');
    await exportMp4();
    await until(async () => expect(await made()).toBe(1));
    await handle('끝').press('ArrowRight');
    await until(async () => expect(await made()).toBe(0));
    await press('Meta+KeyZ');
    await until(async () => expect(await made()).toBe(1));

    await button('돌아가기').click();
    await edits().filter({ hasText: '고칠 편집본' }).getByRole('button').first().click();
    await until(async () => expect(await made()).toBe(1));
    await handle('끝').press('ArrowRight');
    await until(async () => expect(await made()).toBe(0));
  });

  it('뽑다가 그만두면 만들던 파일이 남지 않는다', async () => {
    await openEdit([scene(1, 0, 600)], '긴 편집본');
    const before = shorts();
    await exportMp4();
    await until(() => expect(shorts()).toContain('긴 편집본.mp4.part'));
    await until(async () => expect(await page.getByText(/뽑는 중 \d+%/).count()).toBe(1));
    await button('그만두기').click();
    await until(async () => expect(await button('내보내기').isDisabled()).toBe(false));
    expect(shorts()).toEqual(before);
  });

  it('눈금의 글자가 타임라인 밖으로 잘리지 않는다', async () => {
    const overflow = () =>
      page.locator('.ruler').evaluate((ruler) => {
        const label = document.createRange();
        label.selectNodeContents(ruler.lastElementChild!);
        return label.getBoundingClientRect().right - ruler.getBoundingClientRect().right;
      });
    for (const seconds of [3, 9, 10, 18, 27, 55, 59, 100]) {
      await openEdit([scene(1, 0, seconds)]);
      expect(await overflow()).toBeLessThanOrEqual(0);
    }
  });

  it('3분이 넘으면 쇼츠에 올릴 수 없는 길이라고 알려준다', async () => {
    await openEdit([scene(1, 0, 180)]);
    expect(await page.getByText(/3분까지/).count()).toBe(0);
    await handle('끝').press('Shift+ArrowRight');
    await until(async () => expect(await page.getByText(/3분까지/).count()).toBe(1));
  });

  it('쓴 짤을 지우려 하면 어느 편집본인지 알려주고, 지우면 편집본에서도 빠진다', async () => {
    const memeId = await page.evaluate(async () => {
      const [c] = (await window.lorecut.open(1))!.candidates;
      const saved = await window.lorecut.saveMeme(1, c!, { name: '이걸', tags: [], ...c!.scene! });
      return saved.ok ? saved.id : 0;
    });
    const { framing } = scene(0, 0, 0);
    const meme: Clip = { id: 2, kind: 'meme', memeId, startMs: 0, endMs: 3_000, framing };
    const id = await openEdit([scene(1, 1_180, 1_182), meme], '짤 쓴 편집본');
    await placed().nth(0).getByRole('button').first().click();
    await press('KeyS');
    await until(async () => expect(await placed().count()).toBe(3));

    await watchShell();
    await button('짤 보관함').click();
    const card = page.getByRole('list', { name: '짤' }).getByRole('listitem');
    await until(async () => expect(await card.innerText()).toContain('짤 쓴 편집본'));
    await card.getByRole('button', { name: '지우기' }).click();
    expect(await card.innerText()).toContain('편집본에서도 빠져요');
    await card.getByRole('button', { name: '휴지통으로 보내기' }).click();
    await until(async () => expect(await card.count()).toBe(0));
    await button('돌아가기').click();
    await until(async () => expect(await placed().count()).toBe(2));
    // 되돌리기로 나누기 전까지 가도 지운 짤은 돌아오지 않는다.
    await press('Meta+KeyZ');
    await until(async () => expect(await spans(id)).toEqual([[1_180, 1_182]]));
  });

  it('첫 화면에서 편집본을 지운다', async () => {
    await openEdit([scene(1, 0, 3)], '지울 편집본');
    await button('돌아가기').click();
    const row = edits().filter({ hasText: '지울 편집본' });
    await row.getByRole('button', { name: '지우기' }).click();
    await row.getByRole('button', { name: '그대로 두기' }).click();
    expect(await row.count()).toBe(1);
    await row.getByRole('button', { name: '지우기' }).click();
    await row.getByRole('button', { name: '편집본 지우기' }).click();
    await until(async () => expect(await row.count()).toBe(0));
  });

  it('새 편집본은 비어 있고, 고른 장면을 한 번에 넣을 수 있다', async () => {
    await openEdit([scene(1, 0, 3)]);
    await button('새 편집본').click();
    await until(async () => expect(await placed().count()).toBe(0));
    expect(await button('내보내기').isDisabled()).toBe(true);
    await button(/고른 장면 2개/).click();
    await until(async () => expect(await placed().count()).toBe(2));
  });

  it('앱을 껐다 켜도 편집본이 남아 있다', async () => {
    await openEdit([scene(1, 1_180, 1_190)], '남는 편집본');
    await press('Shift+ArrowRight', 5);
    await press('KeyS');
    await relaunch();
    await edits().first().getByRole('button').first().click();
    await until(async () => expect(await placed().count()).toBe(2));
    expect(await page.getByLabel('편집본 이름').inputValue()).toBe('남는 편집본');
  });
});
