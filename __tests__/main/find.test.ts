import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Replay } from '@/core/replay-link';
import { findBroadcast, openBroadcast, type FindOptions } from '@/main/find';
import { Store } from '@/main/store';
import { broadcastChats as chats, HOUR } from '../support/broadcast';
import { MIN, SEC } from '../support/chat';
import { startFakeSites, type FakeSites } from '../support/fake-sites';

const replay: Replay = { platform: 'chzzk', videoNo: '1' };
let server: FakeSites;
let store: Store;
let options: FindOptions;
beforeEach(async () => {
  server = await startFakeSites({ 1: { title: '젤리컵', durationMs: HOUR, chats } });
  store = new Store(':memory:');
  options = { fetch: server.fetch, pauseMs: 0, retryWaitsMs: [] };
});
afterEach(async () => {
  store.close();
  await server.close();
});

describe('findBroadcast', () => {
  it('처음 보는 방송이면 채팅을 받아 저장한다', async () => {
    const id = await findBroadcast(store, replay, options);
    expect(store.broadcast(id)).toMatchObject({ title: '젤리컵', chatStatus: 'ready' });
    expect(store.messages(id)).toHaveLength(chats.length);
  });

  it('받는 동안 제목과 어디까지 받았는지 알려준다', async () => {
    const seen: unknown[] = [];
    await findBroadcast(store, replay, { ...options, onProgress: (p) => seen.push(p) });
    expect(seen[0]).toEqual({ title: '젤리컵', untilMs: 0, durationMs: HOUR });
    expect(seen.length).toBeGreaterThan(1);
  });

  it('이미 끝까지 받은 방송은 다시 받지 않는다', async () => {
    const id = await findBroadcast(store, replay, options);
    const before = server.requests.length;
    expect(before).toBeGreaterThan(1);
    expect(await findBroadcast(store, replay, options)).toBe(id);
    expect(server.requests).toHaveLength(before);
  });

  it('번호가 같아도 다른 사이트의 방송이면 따로 받는다', async () => {
    const id = await findBroadcast(store, replay, options);
    const soopId = await findBroadcast(store, { ...replay, platform: 'soop' }, options);
    expect(soopId).not.toBe(id);
    expect(store.broadcast(soopId)).toMatchObject({ platform: 'soop', title: '젤리컵' });
    expect(store.messages(soopId)).toHaveLength(chats.length);
  });

  it('중간에 끊긴 방송은 다시 받는다', async () => {
    server.videos['1']!.brokenFromMs = 25 * MIN;
    const id = await findBroadcast(store, replay, options);
    expect(store.broadcast(id)?.chatStatus).toBe('partial');
    delete server.videos['1']!.brokenFromMs;
    expect(await findBroadcast(store, replay, options)).toBe(id);
    expect(store.broadcast(id)?.chatStatus).toBe('ready');
  });

  it('다시 받은 채팅이 전보다 짧으면 전에 받은 채팅을 남긴다', async () => {
    server.videos['1']!.brokenFromMs = 40 * MIN;
    const id = await findBroadcast(store, replay, options);
    const { chatUntilMs } = store.broadcast(id)!;
    server.videos['1']!.brokenFromMs = 10 * MIN;
    await findBroadcast(store, replay, options);
    expect(store.broadcast(id)?.chatUntilMs).toBe(chatUntilMs);
  });
});

describe('openBroadcast', () => {
  it('그래프와 이유가 붙은 후보, 보기 채팅을 준다', async () => {
    const view = openBroadcast(store, await findBroadcast(store, replay, options))!;
    expect(view.chatCount).toBe(chats.length);
    // 두 무리의 앞 20명은 같은 사람이다: 30명 + 늘 쓰는 1명
    expect(view.chatterCount).toBe(31);
    expect(view.graph.people.laugh).toHaveLength(360);
    expect(view.emoteOnly).toEqual([]);
    expect(
      view.candidates.map((c) => [
        c.peakMs,
        c.reasons.map((r) => r.reaction),
        c.verdict,
        c.samples,
      ]),
    ).toEqual([
      [
        20 * MIN,
        ['all', 'laugh', 'word'],
        'unseen',
        expect.arrayContaining(['ㅋㅋㅋ 이걸 이긴다고']),
      ],
      [50 * MIN, ['all', 'wow'], 'unseen', expect.arrayContaining(['ㄷㄷ 미쳤다'])],
    ]);
  });

  it('고르거나 버린 것을 후보에 붙여 준다', async () => {
    const id = await findBroadcast(store, replay, options);
    const [first] = openBroadcast(store, id)!.candidates;
    const candidateId = store.judge(id, { ...first!, verdict: 'dropped' });
    expect(openBroadcast(store, id)!.candidates.map((c) => [c.id, c.verdict])).toEqual([
      [candidateId, 'dropped'],
      [undefined, 'unseen'],
    ]);
  });

  it('중간까지만 받았으면 받은 데까지만 본다', async () => {
    server.videos['1']!.brokenFromMs = 25 * MIN;
    const view = openBroadcast(store, await findBroadcast(store, replay, options))!;
    const { chatUntilMs } = view.broadcast;
    expect(view.graph.people.laugh).toHaveLength(Math.ceil(chatUntilMs / (10 * SEC)));
    expect(view.candidates.map((c) => c.peakMs)).toEqual([20 * MIN]);
  });

  it('없는 방송이면 아무것도 주지 않는다', () => {
    expect(openBroadcast(store, 999)).toBeUndefined();
  });
});
