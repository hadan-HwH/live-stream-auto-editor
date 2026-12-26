import { afterEach, describe, expect, it } from 'vitest';
import type { Platform } from '@/core/replay-link';
import type { ChatMessage } from '@/core/types';
import { openReplay, type FetchOptions } from '@/main/replay-chat';
import { MIN, SEC, steady } from '../support/chat';
import { startFakeSites, VIDEO_NO, type FakeSites, type FakeVideo } from '../support/fake-sites';

let server: FakeSites;
let options: FetchOptions;
afterEach(() => server?.close());

const serve = async (video: FakeVideo) => {
  server = await startFakeSites({ [VIDEO_NO]: video });
  options = { fetch: server.fetch, pauseMs: 0, retryWaitsMs: [1, 1, 1] };
};
const open = (platform: Platform, videoNo = VIDEO_NO) => openReplay({ platform, videoNo }, options);

/** 1초에 한 명씩 돌아가며 쓴 채팅 */
const chatter = (count: number): ChatMessage[] =>
  Array.from({ length: count }, (_, i) => ({
    atMs: i * SEC,
    kind: 'chat',
    text: `채팅 ${i}`,
    userNo: i % 7,
  }));
const texts = (messages: ChatMessage[]) => messages.map((m) => m.text);

describe.each(['chzzk', 'soop', 'youtube'] as const)('%s 다시보기', (platform) => {
  it('제목, 채널, 시작 시각, 길이를 읽는다', async () => {
    const title = '27" 모니터 {1부';
    await serve({ title, channel: '새벽곰', durationMs: 90 * MIN });
    const { info } = await open(platform);
    expect(info).toMatchObject({ title, channel: '새벽곰', durationMs: 90 * MIN });
    expect(new Date(info.startedAt!).toISOString()).toBe('2024-12-23T09:00:21.000Z');
  });

  it.each([
    ['성인 방송', { adult: true }, 'adult'],
    ['채팅 다시보기가 없는 영상', { chatOn: false }, 'chatOff'],
  ])('%s이면 이유를 알려준다', async (_, video, reason) => {
    await serve({ durationMs: MIN, ...video });
    await expect(open(platform)).rejects.toMatchObject({ reason });
  });

  it('없는 방송이면 이유를 알려준다', async () => {
    await serve({ durationMs: MIN });
    await expect(open(platform, '99999999999')).rejects.toMatchObject({ reason: 'notFound' });
  });

  it('서버에 닿지 못하면 인터넷 문제로 보고, 진짜 원인을 함께 남긴다', async () => {
    await serve({ durationMs: MIN });
    await server.close();
    await expect(open(platform)).rejects.toMatchObject({
      reason: 'offline',
      cause: { cause: { code: 'ECONNREFUSED' } },
    });
  });

  it('첫 요청이 막히면 오래 붙잡지 않고 2초 안에 알려준다', async () => {
    await serve({ durationMs: MIN });
    await server.close();
    delete options.retryWaitsMs;
    const started = Date.now();
    await expect(open(platform)).rejects.toMatchObject({ reason: 'offline' });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('여러 번에 나눠 오는 채팅을 빠짐없이, 겹치지 않게 받는다', async () => {
    await serve({ durationMs: 20 * MIN, chats: chatter(950) });
    const { messages, stoppedAtMs } = await (await open(platform)).receiveChat();
    expect(stoppedAtMs).toBeNull();
    expect(texts(messages)).toEqual(texts(chatter(950)));
    expect(messages[3]).toEqual({ atMs: 3 * SEC, kind: 'chat', text: '채팅 3', userNo: 4 });
  });

  it('채팅과 후원과 구독을 구별한다', async () => {
    const kinds = ['chat', 'donation', 'subscription'] as const;
    const chats = kinds.map((kind, i) => ({ atMs: i * SEC, kind, text: '글', userNo: i }));
    await serve({ durationMs: MIN, chats });
    const { messages } = await (await open(platform)).receiveChat();
    expect(messages.map((m) => m.kind)).toEqual(kinds);
  });

  it('이모티콘을 같은 모양으로 적는다', async () => {
    const chats = ['{:웃음:}{:웃음:}', 'ㅋㅋ {:d_1:}'].map((text, i) => ({
      atMs: i * SEC,
      kind: 'chat' as const,
      text,
      userNo: i,
    }));
    await serve({ durationMs: MIN, chats });
    const { messages } = await (await open(platform)).receiveChat();
    expect(texts(messages)).toEqual(['{:웃음:}{:웃음:}', 'ㅋㅋ {:d_1:}']);
  });

  it('같은 사람은 같은 번호로 알아보되 닉네임과 계정 ID는 남기지 않는다', async () => {
    await serve({ durationMs: 20 * MIN, chats: chatter(500) });
    const { messages } = await (await open(platform)).receiveChat();
    expect(new Set(messages.map((m) => m.userNo)).size).toBe(7);
    expect(messages[0]?.userNo).toBe(messages[7]?.userNo);
    expect(JSON.stringify(messages)).not.toMatch(/닉네임|account|https:/);
  });

  it('잠깐 실패하면 다시 시도한다', async () => {
    await serve({ durationMs: 20 * MIN, chats: chatter(300), failFirst: 3 });
    const { messages, stoppedAtMs } = await (await open(platform)).receiveChat();
    expect([messages.length, stoppedAtMs]).toEqual([300, null]);
  });

  it('중간에 막히면 받은 데까지 돌려주고 어디까지인지 알려준다', async () => {
    const chats = chatter(1_000);
    await serve({ durationMs: 20 * MIN, chats, brokenFromMs: 500 * SEC });
    const { messages, stoppedAtMs } = await (await open(platform)).receiveChat();
    expect(stoppedAtMs).toBeGreaterThan(490 * SEC);
    expect(stoppedAtMs).toBeLessThan(700 * SEC);
    const before = (all: ChatMessage[]) => texts(all.filter((m) => m.atMs < stoppedAtMs!));
    expect(before(messages)).toEqual(before(chats));
  });

  it('처음부터 막히면 실패로 본다', async () => {
    await serve({ durationMs: MIN, chats: chatter(10), brokenFromMs: 0 });
    const { receiveChat } = await open(platform);
    await expect(receiveChat()).rejects.toMatchObject({ reason: 'blocked' });
  });

  it('어디까지 받았는지 계속 알려준다', async () => {
    const seen: number[] = [];
    await serve({ durationMs: 20 * MIN, chats: steady('ㅋㅋ', 20 * MIN, 5) });
    await (await open(platform)).receiveChat((untilMs) => seen.push(untilMs));
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
    expect(seen.at(-1)).toBeLessThanOrEqual(20 * MIN);
  });

  it('그만 받으라고 하면 멈춘다', async () => {
    const stop = new AbortController();
    await serve({ durationMs: 20 * MIN, chats: chatter(1_000) });
    options.signal = stop.signal;
    const { receiveChat } = await open(platform);
    let asked = 0;
    const receiving = receiveChat(() => {
      asked = server.requests.length;
      stop.abort();
    });
    await expect(receiving).rejects.toMatchObject({ name: 'AbortError' });
    expect(asked).toBeGreaterThan(0);
    expect(server.requests).toHaveLength(asked);
  });
});
