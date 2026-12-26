import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AiProvider } from '@/core/ai';
import type { AiState } from '@/core/ai-tools';
import { AiError, listModels, type AiTarget } from '@/main/ai-client';
import { AiSettings } from '@/main/ai-settings';
import { editByPrompt } from '@/main/prompt-edit';
import { board, scene } from '../support/board';
import { KEY, startFakeAi, type FakeAi } from '../support/fake-ai';

let ai: FakeAi;
beforeEach(async () => void (ai = await startFakeAi()));
afterEach(() => ai.close());

const on = board({ clips: [scene(1, 10, 30)] });
const state: AiState = {
  view: {
    edit: { ...on, id: 1, broadcastId: 1, name: '편집본' },
    broadcasts: [{ id: 1, title: '롤', channel: '두부', durationMs: 600_000, scenes: [] }],
    ...{ memes: [], fileMemes: [], files: [] },
  },
  ...{ speeches: {}, chats: {} },
};
const PATHS: Record<AiProvider, string> = {
  claude: '/v1/messages',
  openai: '/v1/responses',
  gemini: '/v1beta/openai/chat/completions',
  openrouter: '/api/v1/chat/completions',
  custom: '/v1/chat/completions',
};
const target = (provider: AiProvider, more: Partial<AiTarget> = {}): AiTarget => ({
  provider,
  model: '모델',
  key: KEY,
  ...(provider === 'custom' && { address: `${ai.url}/v1` }),
  ...more,
});
/** 회사의 주소를 가짜 서버로 바꾼다 */
const send = (url: string, init?: RequestInit) =>
  fetch(url.replace(/^https?:\/\/[^/]+/, ai.url), init);
const ask = (to: AiTarget, signal = new AbortController().signal) =>
  editByPrompt({
    target: to,
    prompt: '흑백으로 해줘',
    board: on,
    state,
    fetch: send,
    signal,
    waitMs: 1,
  });
const reasonOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: AiError) => error.reason,
  );

describe.each(Object.keys(PATHS) as AiProvider[])('%s', (provider) => {
  it('읽고, 고치고, 고친 결과를 다시 보고 끝낸다', async () => {
    let seen: string[] = [];
    ai.script = [
      {
        calls: [
          { name: 'look', input: { what: 'material' } },
          { name: 'look', input: { what: 'edit' } },
        ],
      },
      {
        text: '고칠게요',
        calls: [{ name: 'edit', input: { steps: [{ do: 'effect', kind: 'mono', clip: 1 }] } }],
      },
      (results) => ((seen = results), { text: '다 했어요.' }),
    ];
    const made = await ask(target(provider));
    expect(made.board!.effects).toMatchObject([{ kind: 'mono', startMs: 0, endMs: 20_000 }]);
    expect(made.reply).toBe('다 했어요.');
    expect(seen.at(-1)).toContain('mono');
    expect(ai.requests.map((r) => r.path)).toEqual(Array(3).fill(PATHS[provider]));
    expect(ai.requests[0]!.body.model).toBe('모델');
    expect(JSON.stringify(ai.requests[0]!.body)).toContain('흑백으로 해줘');
  });
  it('모델 이름을 가나다순으로 가져온다', async () => {
    expect(await listModels(target(provider), send, AbortSignal.timeout(5_000))).toEqual([
      'a-모델',
      'b-모델',
    ]);
  });
  it('키가 틀리면 알려주고, 받은 글에 섞인 키는 지운다', async () => {
    const wrong = target(provider, { key: 'sk-wrong-abcdef' });
    const failed = await ask(wrong).catch((error: AiError) => error);
    expect(failed).toMatchObject({ reason: 'badKey' });
    expect(JSON.stringify([failed, (failed as AiError).message])).not.toContain('sk-wrong');
    expect(await reasonOf(listModels(wrong, send, AbortSignal.timeout(5_000)))).toBe('badKey');
  });
});

describe('실패', () => {
  const failWith = (status: number, message: string, more = {}) =>
    ai.failures.push({ status, json: { error: { message, ...more } } });

  it.each([
    [400, 'Your credit balance is too low to access the API', 'noCredit'],
    [402, 'Insufficient credits', 'noCredit'],
    [400, 'Please pass a valid API key', 'badKey'],
    [404, 'The model does not exist', 'badModel'],
    [400, 'model does not support tools', 'noTools'],
    [400, 'prompt is too long: 300000 tokens', 'tooLong'],
    [418, '알 수 없는 답', 'failed'],
  ])('%i %s → %s', async (status, message, reason) => {
    failWith(status, message);
    expect(await reasonOf(ask(target('custom')))).toBe(reason);
    expect(ai.requests).toHaveLength(1);
  });
  it('돈이 없어서 막힌 것은 다시 부르지 않는다', async () => {
    failWith(429, 'You exceeded your current quota', { code: 'insufficient_quota' });
    expect(await reasonOf(ask(target('openai')))).toBe('noCredit');
    expect(ai.requests).toHaveLength(1);
  });
  it('잠깐 바쁘면 두 번까지 다시 부른다', async () => {
    failWith(429, 'slow down');
    failWith(529, 'overloaded');
    expect(await reasonOf(ask(target('claude')))).toBe('ok');
    for (let i = 0; i < 3; i++) failWith(503, 'down');
    expect(await reasonOf(ask(target('claude')))).toBe('busy');
  });
  it('연결할 수 없으면 offline, 멈추면 stopped다', async () => {
    const nowhere = target('custom', { address: 'http://127.0.0.1:9/v1' });
    const work = editByPrompt({
      ...{ target: nowhere, prompt: '가', board: on, state, fetch, waitMs: 1 },
      signal: new AbortController().signal,
    });
    expect(await reasonOf(work)).toBe('offline');
    ai.isStuck = true;
    const stop = new AbortController();
    const asked = reasonOf(ask(target('claude'), stop.signal));
    setTimeout(() => stop.abort(), 100);
    expect(await asked).toBe('stopped');
  });
  it('끝내지 않고 계속 부르면 그만둔다', async () => {
    ai.script = Array(100).fill({ calls: [{ name: 'look', input: { what: 'edit' } }] });
    expect(await reasonOf(ask(target('claude')))).toBe('endless');
    expect(ai.requests.length).toBeLessThan(40);
  });
  it('답이 잘렸거나 거절했으면 고친 것으로 치지 않는다', async () => {
    const answer = (stop_reason: string) =>
      ai.failures.push({ status: 200, json: { stop_reason, content: [] } });
    answer('max_tokens');
    expect(await reasonOf(ask(target('claude')))).toBe('failed');
    answer('refusal');
    expect(await reasonOf(ask(target('claude')))).toBe('refused');
  });
  it('바꾼 것이 없으면 편집본을 돌려주지 않는다', async () => {
    ai.script = [{ text: '신나는 음악이 없어요.' }];
    expect(await ask(target('claude'))).toEqual({ reply: '신나는 음악이 없어요.' });
  });
});

describe('설정', () => {
  let folder: string;
  beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'lorecut-ai-'))));
  afterEach(() => rmSync(folder, { recursive: true }));
  const lock = {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from([...text].reverse().join('')),
    decryptString: (locked: Buffer) => [...locked.toString()].reverse().join(''),
  };
  const open = () => new AiSettings(join(folder, 'ai.json'), lock);
  const claude = { provider: 'claude', model: 'a', key: KEY } as const;

  it('처음에는 고른 AI가 없다', () => {
    expect(open().view()).toMatchObject({ now: null });
    expect(open().target()).toBeUndefined();
  });
  it('키를 잠가서 저장하고, 화면에는 있는지만 알린다', () => {
    open().save(claude);
    const written = readFileSync(join(folder, 'ai.json'), 'utf8');
    expect(written).not.toContain(KEY);
    expect(statSync(join(folder, 'ai.json')).mode & 0o777).toBe(0o600);
    expect(open().target()).toEqual(claude);
    expect(open().view()).toMatchObject({
      now: 'claude',
      saved: { claude: { model: 'a', hasKey: true } },
    });
    expect(JSON.stringify(open().view())).not.toContain(KEY);
  });
  it('키를 비워 두면 저장해 둔 키를 쓰고, 다른 AI로 바꿔도 남아 있다', () => {
    open().save(claude);
    open().save({ provider: 'openai', model: 'b', key: 'sk-other' });
    open().save({ provider: 'claude', model: 'c' });
    expect(open().target()).toEqual({ ...claude, model: 'c' });
  });
  it('직접 적은 주소를 바꾸면 앞의 주소에 쓰던 키를 새 주소로 보내지 않는다', () => {
    open().save({ provider: 'custom', model: 'a', key: KEY, address: 'https://a.example/v1' });
    const moved = { provider: 'custom', model: 'a', address: 'https://b.example/v1' } as const;
    expect(open().fill(moved)).toEqual(moved);
    open().save(moved);
    expect(open().target()).toEqual(moved);
  });
  it('키를 지운다', () => {
    open().save(claude);
    open().forget('claude');
    expect(open().target()).toBeUndefined();
    expect(readFileSync(join(folder, 'ai.json'), 'utf8')).not.toContain('key');
  });
  it('잠글 수 없는 컴퓨터에서는 키를 저장하지 않는다', () => {
    const open = new AiSettings(join(folder, 'ai.json'), {
      ...lock,
      isEncryptionAvailable: () => false,
    });
    expect(() => open.save(claude)).toThrow();
  });
});
