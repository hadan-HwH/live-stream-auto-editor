import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyBoard, type Board } from '@/core/edit';
import {
  app,
  button,
  choose,
  find,
  folder,
  page,
  programs,
  start,
  stop,
  until,
} from '../support/app';
import { scene } from '../support/board';
import { KEY, startFakeAi, type FakeAi } from '../support/fake-ai';
import { makeVideo } from '../support/video';
import { fakeYap, say } from '../support/yap';

// 글로 부탁하는 편집(~)을 진짜 앱에서 확인한다. AI 회사의 서버만 가짜다.

let ai: FakeAi;
let videos: string;
let edit = 0;
beforeAll(async () => {
  ai = await startFakeAi();
  process.env.LORECUT_AI_URL = ai.url;
  videos = mkdtempSync(join(tmpdir(), 'lorecut-ai-'));
  makeVideo(join(videos, '방송.mp4'), { seconds: 60, size: '640x360' });
  await start();
  // 0.8배로 늦춘 소리를 듣는다. 방송으로는 5초부터 한 말이다.
  fakeYap(programs, say(['파는', 6.25, 6.75], ['이겼다', 6.75, 7.5]));
  await find();
  await choose(join(videos, '방송.mp4'));
  await page.evaluate(() => window.lorecut.linkSource(1));
  await until(async () =>
    expect(await page.evaluate(async () => (await window.lorecut.speech(1)).words.length)).toBe(2),
  );
});
afterAll(async () => {
  await stop();
  await ai.close();
  delete process.env.LORECUT_AI_URL;
  rmSync(videos, { recursive: true });
});

const list = (name: string) => page.getByRole('list', { name, exact: true }).getByRole('listitem');
const saved = () =>
  page.evaluate(async (id) => {
    const { clips, texts, effects } = (await window.lorecut.openEdit(id))!.edit;
    return { clips, texts, effects };
  }, edit);
const panel = () => page.getByRole('region', { name: 'AI 편집' });
const result = () => panel().getByRole('status');
const dialog = () => page.getByRole('dialog', { name: 'AI 설정' });
const box = () => page.getByLabel('AI에게 부탁할 것');
const press = (name: string) => panel().getByRole('button', { name, exact: true });
const asked = () => ai.requests.filter((r) => r.body.model);

const open = async () => {
  edit = await page.evaluate(
    async (board: Board) => {
      const id = await window.lorecut.startNewEdit(1);
      await window.lorecut.saveEdit(id, { name: `편집 ${id}`, ...board });
      return id;
    },
    { ...emptyBoard(), clips: [scene(1, 0, 10), scene(2, 20, 30)] },
  );
  await page.reload();
  await page
    .getByRole('list', { name: '편집본' })
    .getByText(`편집 ${edit}`, { exact: true })
    .click();
  await until(async () => expect(await list('타임라인').count()).toBe(2));
  await button('AI 편집', true).click();
};
const ask = async (prompt: string) => {
  await box().fill(prompt);
  await box().press('Enter');
};
const edits = (...steps: object[]) => ({ calls: [{ name: 'edit', input: { steps } }] });

beforeEach(async () => {
  Object.assign(ai, { script: [], failures: [], isStuck: false });
  ai.requests.length = 0;
  await open();
});

describe('AI 설정', () => {
  it('틀린 키는 저장하지 않고, 맞는 키는 잠가서 저장한다. 부탁하기 전에는 글을 보내지 않는다', async () => {
    await press('AI 설정').click();
    await dialog().getByLabel('API 키').fill('sk-wrong-key');
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await until(async () =>
      expect(await dialog().getByRole('alert').textContent()).toContain('키가 맞지 않아요'),
    );
    expect(await page.evaluate(() => window.lorecut.ai())).toMatchObject({ now: null });

    await dialog().getByLabel('API 키').fill(KEY);
    await dialog().getByRole('button', { name: '모델 목록 불러오기' }).click();
    await dialog().getByLabel('쓸 수 있는 모델').selectOption('b-모델');
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().waitFor({ state: 'detached' });
    expect(await panel().textContent()).toContain('b-모델');
    const written = readFileSync(join(folder, 'ai.json'), 'utf8');
    expect(written).toContain('b-모델');
    expect(written).not.toContain(KEY);
    expect(JSON.stringify(await page.evaluate(() => window.lorecut.ai()))).not.toContain(KEY);
    expect(asked()).toEqual([]);
    // 보내기 전에 무엇이 나가고 얼마쯤 드는지 보인다.
    expect(await panel().textContent()).toMatch(/닉네임 포함.*평균 40원/);
  });

  it('다른 회사로 바꾸면 그 회사의 방식으로 부른다', async () => {
    await press('AI 설정').click();
    await dialog().getByLabel('쓸 AI').selectOption('gemini');
    await dialog().getByLabel('API 키').fill(KEY);
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().waitFor({ state: 'detached' });
    await ask('안녕');
    await result().getByText('바꾼 것이 없어요').waitFor();
    expect(asked()[0]!.path).toBe('/v1beta/openai/chat/completions');

    // 앞에서 넣은 키가 남아 있어서 다시 넣지 않아도 된다.
    await press('AI 설정').click();
    await dialog().getByLabel('쓸 AI').selectOption('claude');
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().waitFor({ state: 'detached' });
  });

  it('주소를 직접 적으면 키나 모델 목록이 없어도 쓰고, 안전하지 않은 주소는 받지 않는다', async () => {
    await press('AI 설정').click();
    await dialog().getByLabel('쓸 AI').selectOption('custom');
    await dialog().getByLabel('모델', { exact: true }).fill('내 모델');
    await dialog().getByLabel('API 주소').fill('http://ai.example.com/v1');
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().getByText('https://로 시작해야 해요').waitFor();
    expect(ai.requests).toEqual([]);

    ai.failures = [{ status: 404, json: {} }];
    await dialog().getByLabel('API 주소').fill(`${ai.url}/v1/`);
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().waitFor({ state: 'detached' });
    ai.failures = [{ status: 200, json: { choices: [{ message: { content: '안녕하세요' } }] } }];
    await ask('안녕');
    await result().getByText('안녕하세요').waitFor();
    expect(asked()[0]!.path).toBe('/v1/chat/completions');
    expect(asked()[0]!.headers).not.toHaveProperty('authorization');

    await press('AI 설정').click();
    await dialog().getByRole('button', { name: '저장한 키 지우기' }).click();
    await panel().getByText('먼저 쓸 AI를 고르고').waitFor();
    await press('AI 설정').click();
    await dialog().getByLabel('쓸 AI').selectOption('claude');
    await dialog().getByRole('button', { name: '확인하고 저장' }).click();
    await dialog().waitFor({ state: 'detached' });
  });

  it('다른 주소로 돌려보내는 답은 따라가지 않는다. 키가 새지 않는다', async () => {
    const location = ai.url.replace('127.0.0.1', 'localhost') + '/v1/stolen';
    ai.failures = [{ status: 307, json: {}, headers: { location } }];
    await ask('안녕');
    await result().getByText('연결하지 못했어요').waitFor();
    expect(ai.requests.map((r) => r.path)).toEqual(['/v1/messages']);
  });
});

describe('부탁하기', () => {
  it('바뀐 것을 보여주고, 되돌리기 한 번으로 모두 돌아간다', async () => {
    const before = await saved();
    ai.script = [
      { calls: [{ name: 'look', input: { what: 'material' } }] },
      edits(
        { do: 'remove', ids: [2] },
        { do: 'captions' },
        { do: 'effect', kind: 'mono', clip: 1, from: 5 },
      ),
      { text: '약 3초로 줄였어요.' },
    ];
    await ask('줄이고 흑백으로');
    await result().getByText('바뀐 것').waitFor();
    const lines = await list('바뀐 것').allTextContents();
    // 답에 적힌 길이가 틀려도 목록에는 편집본의 길이가 나온다.
    expect(lines).toEqual([
      '길이 0:20.0 → 0:10.0',
      '장면 1개를 뺐어요',
      '0:05.0끝까지 흑백',
      '자막 1개를 깔았어요',
    ]);
    await until(async () => expect((await saved()).effects).toHaveLength(1));

    await press('되돌리기').click();
    await until(async () => expect(await saved()).toEqual(before));
    await result().getByText('되돌렸어요').waitFor();
    expect(await press('되돌리기').count()).toBe(0);
  });

  it('채널 이름, 시청자 번호, 파일 위치, 키는 보내는 글에 없다', async () => {
    ai.script = [
      {
        calls: [
          { name: 'look', input: { what: 'material' } },
          { name: 'look', input: { what: 'edit' } },
        ],
      },
    ];
    await ask('읽어 봐');
    await result().getByText('바꾼 것이 없어요').waitFor();
    const sent = JSON.stringify(asked().map((r) => r.body));
    expect(sent).toContain('젤리컵');
    expect(sent).toContain('파는 이겼다');
    for (const part of ['새벽곰', 'userNo', videos, folder, KEY]) expect(sent).not.toContain(part);
  });

  it('손으로 고친 자막은 다음 부탁이 바꾸지 못하고, 그 뒤에 고치면 되돌리기 버튼이 없다', async () => {
    ai.script = [edits({ do: 'captions' })];
    await ask('자막 깔아줘');
    await result().getByText('자막 1개를 깔았어요').waitFor();

    await button('자막', true).click();
    const caption = list('자막 목록').getByRole('textbox');
    await caption.fill('판은 이겼다');
    await caption.press('Enter');
    await button('AI 편집', true).click();
    expect(await press('되돌리기').count()).toBe(0);

    const { id } = (await saved()).texts[0]!;
    ai.script = [
      edits(
        { do: 'rewrite', id, text: '파는 이겼다' },
        { do: 'remove', ids: [id] },
        { do: 'captions', again: true },
        { do: 'set', filter: 'mono' },
      ),
    ];
    await ask('흑백으로 해줘');
    await result().getByText('직접 고친 자막 1개는 그대로예요').waitFor();
    expect(await panel().textContent()).toContain('직접 고침 · 자막 ‘파는 이겼다’ → ‘판은 이겼다’');
    await until(async () => expect((await saved()).clips[0]!.tone).toEqual({ filter: 'mono' }));
    expect((await saved()).texts.map((t) => t.text)).toEqual(['판은 이겼다']);
  });

  it('고치는 동안에는 편집본을 잠그고, 멈추면 그대로다', async () => {
    const before = await saved();
    ai.isStuck = true;
    await ask('오래 걸리는 부탁');
    await result().getByText('고치고 있어요').waitFor();
    await until(() => expect(asked()).toHaveLength(1));
    await box().blur();
    await page.keyboard.press('Meta+KeyA');
    await page.keyboard.press('Backspace');
    expect(
      await page.getByRole('region', { name: '편집', exact: true }).getAttribute('inert'),
    ).not.toBeNull();
    expect(await button('내보내기').isDisabled()).toBe(true);
    await press('멈추기').click();
    await result().getByText('멈췄어요. 편집본은 그대로예요.').waitFor();
    expect(await saved()).toEqual(before);

    ai.isStuck = false;
    ai.script = [edits({ do: 'effect', kind: 'mono', clip: 1 })];
    await press('다시 하기').click();
    await result().getByText('끝까지').or(result().getByText('흑백')).first().waitFor();
    // 잠금이 풀려서 손으로 이어서 고칠 수 있다.
    await list('타임라인').nth(1).getByRole('button').first().click();
    await page.keyboard.press('Backspace');
    await until(async () => expect(await list('타임라인').count()).toBe(1));
  });

  it('실패하면 까닭을 알리고 편집본을 그대로 둔다', async () => {
    const before = await saved();
    ai.script = [edits({ do: 'remove', ids: [1] })];
    ai.failures = [];
    await box().fill('빼줘');
    // 첫 답은 잘 오고, 고친 다음에 돈이 떨어진다.
    const stop = setInterval(() => {
      if (asked().length === 1 && ai.failures.length === 0)
        ai.failures.push({ status: 402, json: { error: { message: 'no credit' } } });
    }, 0);
    await box().press('Enter');
    await result().getByText('충전한 돈').waitFor();
    clearInterval(stop);
    expect(await saved()).toEqual(before);
  });

  it('한글을 조합하는 중의 Enter와 Shift+Enter로는 보내지 않는다', async () => {
    await box().fill('흑백');
    await box().evaluate((e) =>
      e.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      ),
    );
    await box().press('Shift+Enter');
    expect(await box().inputValue()).toBe('흑백\n');
    expect(asked()).toEqual([]);
  });

  it('화면을 떠나면 하던 부탁을 멈춘다', async () => {
    const before = await saved();
    ai.isStuck = true;
    await ask('오래 걸리는 부탁');
    await until(() => expect(asked()).toHaveLength(1));
    await button('돌아가기').click();
    await page.getByRole('list', { name: '편집본' }).waitFor();
    expect(await saved()).toEqual(before);
    expect(await app.windows()).toHaveLength(1);
  });
});
