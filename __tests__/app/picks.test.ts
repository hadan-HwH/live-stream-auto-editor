import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CENTER, emptyBoard, type Clip } from '@/core/edit';
import { button, choose, find, page, startWith, stop, until } from '../support/app';
import { crowd, MIN } from '../support/chat';
import { makeVideo } from '../support/video';

// 놓은 장면에 유행어가 같은 지난 짤을 잇고, 추천에서 바로 넣는 일을 진짜 앱에서 확인한다.
// 가짜 방송에서는 20분과 40분에 같은 유행어가 쏟아진다.

let videos: string;
beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-picks-'));
  const output = ['-an'];
  makeVideo(join(videos, '방송.mp4'), { seconds: 3_600, framesPerSecond: 2, output });
  makeVideo(join(videos, '이걸 이긴다고.m4a'), { seconds: 1, output: ['-vn'] });
});
afterAll(() => rmSync(videos, { recursive: true }));

let editId: number;
beforeEach(async () => {
  await startWith(crowd('이걸 이긴다고', 40 * MIN, 25));
  await find(3);
  await choose(join(videos, '방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
});
afterEach(stop);

/** 이 시각(분)의 후보에서 앞 3초를 짤로 저장한다. */
const save = (minute: number, name: string) =>
  page.evaluate(
    async ([ms, label]) => {
      const { candidates } = (await window.lorecut.open(1))!;
      const found = candidates.find((c) => Math.abs(c.peakMs - ms) < 60_000)!;
      const span = { startMs: found.startMs, endMs: found.startMs + 3_000 };
      await window.lorecut.saveMeme(1, found, { name: label, tags: [], ...span });
    },
    [minute * MIN, name] as const,
  );
/** 이 시각(분)의 후보를 앞 30초씩 고르고, 고른 장면을 모두 놓은 편집본을 연다. */
const edit = async (...minutes: number[]) => {
  editId = await page.evaluate(
    async ([all, board, framing]) => {
      const { candidates } = (await window.lorecut.open(1))!;
      const clips: Clip[] = [];
      for (const minute of all) {
        const c = candidates.find((one) => Math.abs(one.peakMs - minute * 60_000) < 60_000)!;
        const span = { startMs: c.startMs, endMs: c.startMs + 30_000 };
        await window.lorecut.trim(1, c, span);
        const from = { id: clips.length + 1, kind: 'scene', broadcastId: 1 } as const;
        clips.push({ ...from, ...span, framing });
      }
      const id = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(id, { ...board, name: '새 편집본', clips });
      return id;
    },
    [minutes, emptyBoard(), CENTER] as const,
  );
  await page.reload();
  await page.getByRole('list', { name: '편집본' }).getByRole('button').first().click();
  await until(async () => expect(await placed().count()).toBe(minutes.length));
};
const placed = () => page.getByRole('list', { name: '타임라인' }).getByRole('listitem');
const saved = () => page.evaluate(async (id) => (await window.lorecut.openEdit(id))!.edit, editId);
const scenes = () => page.getByRole('list', { name: '장면마다 이은 짤' }).locator('> li');
const picks = () => page.getByRole('list', { name: '추천한 짤' }).getByRole('listitem');
const openPicks = () => button(/^추천/).click();

describe('짤 추천', () => {
  it('유행어가 같은 지난 짤을 까닭과 함께 보여주고, 누르면 그 자리에 얹는다', async () => {
    await save(20, '역전 한타');
    await save(50, '상관없는 짤');
    await edit(40, 50);
    // 열기 전에도 추천이 몇 개인지 보인다.
    expect(await button('추천 1').count()).toBe(1);
    await openPicks();
    await until(async () => expect(await scenes().count()).toBe(2));
    // 무슨 일이 있었는지와 왜 어울리는지
    expect(await scenes().nth(0).innerText()).toContain('‘이걸 이긴다고’ 25명');
    expect(await picks().count()).toBe(1);
    const text = await picks().innerText();
    expect(text).toContain('역전 한타');
    expect(text).toContain('그때도 채팅에 ‘이걸 이긴다고’가 쏟아졌어요');

    await button('‘역전 한타’ 얹기').click();
    await until(async () =>
      expect((await saved()).over).toMatchObject([{ kind: 'meme', atMs: 0 }]),
    );
    // 놓은 짤은 추천에서 빠지고, 되돌리면 다시 나온다.
    expect(await picks().count()).toBe(0);
    await page.keyboard.press('Meta+KeyZ');
    await until(async () => expect(await picks().count()).toBe(1));

    await button('‘역전 한타’ 넣기').click();
    await until(async () =>
      expect((await saved()).clips.map((c) => c.kind)).toEqual(['scene', 'meme', 'scene']),
    );
  });

  it('다른 장면을 누르면 유행어가 나온 곳으로 가서 펼친다', async () => {
    await save(20, '역전 한타');
    await edit(50, 40);
    await openPicks();
    // 보고 있는 장면에는 이을 짤이 없다.
    expect(await scenes().nth(0).innerText()).toContain('유행어');
    expect(await picks().count()).toBe(0);
    expect(await scenes().nth(1).innerText()).toContain('1개');
    await scenes().nth(1).getByRole('button').first().click();
    await until(async () => expect(await picks().count()).toBe(1));
    const seen = page.getByLabel('미리보기 화면');
    const spoken = await page.evaluate(async () => {
      const { candidates } = (await window.lorecut.open(1))!;
      const c = candidates.find((one) => Math.abs(one.peakMs - 2_400_000) < 60_000)!;
      return c.reasons.find((r) => r.reaction === 'word')!.atMs / 1_000;
    });
    await until(async () =>
      expect(
        await seen.evaluate((canvas) => Number((canvas as HTMLElement).dataset.at)),
      ).toBeCloseTo(spoken, 0),
    );
  });

  it('×를 누르면 다시 추천하지 않고, 바로 되돌리거나 보관함에서 되돌린다', async () => {
    await save(20, '역전 한타');
    await edit(40);
    await openPicks();
    await button('‘역전 한타’ 이제 추천 안 함').click();
    await until(async () => expect(await picks().count()).toBe(0));
    await button('다시 추천').click();
    await until(async () => expect(await picks().count()).toBe(1));

    await button('‘역전 한타’ 이제 추천 안 함').click();
    await until(async () => expect(await picks().count()).toBe(0));
    await button('짤 보관함').click();
    const card = page.getByRole('list', { name: '새벽곰의 짤' }).getByRole('listitem');
    await until(async () => expect(await card.innerText()).toContain('추천에서 뺐어요'));
    await card.getByRole('button', { name: '다시 추천' }).click();
    await until(async () => expect(await card.innerText()).not.toContain('추천에서 뺐어요'));
    await button('돌아가기').click();
    await until(async () => expect(await picks().count()).toBe(1));
  });

  it('공용 밈도 잇고, 이 방송인의 짤만 보거나 공용 밈만 볼 수 있다. 소리는 깐다', async () => {
    await save(20, '역전 한타');
    await page.evaluate(
      (path) => window.lorecut.addFileMemes({ channel: null }, [path]),
      join(videos, '이걸 이긴다고.m4a'),
    );
    await edit(40);
    await openPicks();
    await until(async () => expect(await picks().count()).toBe(2));
    await button('새벽곰 짤만').click();
    expect(await picks().innerText()).toContain('역전 한타');
    await button('공용 밈만').click();
    expect(await picks().count()).toBe(1);
    expect(await picks().innerText()).toContain('이름에 ‘이걸 이긴다고’가 있어요');
    await button('‘이걸 이긴다고’ 깔기').click();
    await until(async () => expect((await saved()).sounds).toMatchObject([{ kind: 'file' }]));
  });

  it('보관함이 비었으면 무엇을 하면 되는지 알려준다', async () => {
    await edit(40);
    await openPicks();
    const panel = page.getByRole('region', { name: '넣을 것' });
    expect(await panel.innerText()).toContain('아직 저장한 짤이 없어요');
    await panel.getByRole('button', { name: '짤 보관함' }).click();
    const heading = page.getByRole('heading', { name: '짤 보관함' });
    await until(async () => expect(await heading.count()).toBe(1));
  });
});
