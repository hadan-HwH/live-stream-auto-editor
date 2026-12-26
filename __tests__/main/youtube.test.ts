import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/core/types';
import { openReplay } from '@/main/replay-chat';
import { MIN } from '../support/chat';
import { startFakeSites, VIDEO_NO, type FakeSites } from '../support/fake-sites';

let server: FakeSites;
beforeEach(async () => {
  server = await startFakeSites({ [VIDEO_NO]: { durationMs: 60 * MIN } });
});
afterEach(() => server.close());

const open = (page?: string) =>
  openReplay(
    { platform: 'youtube', videoNo: VIDEO_NO },
    {
      fetch: async (url, init) =>
        page && String(url).includes('/watch') ? new Response(page) : server.fetch(url, init),
      pauseMs: 0,
      retryWaitsMs: [],
    },
  );
const say = (atMs: number, text: string): ChatMessage => ({ atMs, kind: 'chat', text, userNo: 1 });

describe('유튜브 다시보기', () => {
  it("'주요 채팅'이 아니라 모든 채팅을 받는다", async () => {
    server.videos[VIDEO_NO]!.chats = [say(1_000, '하나'), say(2_000, '둘'), say(3_000, '셋')];
    const { messages } = await (await open()).receiveChat();
    expect(messages.map((m) => m.text)).toEqual(['하나', '둘', '셋']);
  });

  it('방송을 시작하기 전에 쓴 채팅은 0초에 몰아넣지 않는다', async () => {
    server.videos[VIDEO_NO]!.chats = [
      say(-65_000, '언제 켜요'),
      say(0, '시작'),
      say(5_000, 'ㅎㅇ'),
    ];
    const { messages } = await (await open()).receiveChat();
    expect(messages.map((m) => m.atMs)).toEqual([-65_000, 0, 5_000]);
  });

  it('방송 중이거나 아직 시작하지 않았으면 알려준다', async () => {
    server.videos[VIDEO_NO]!.live = true;
    await expect(open()).rejects.toMatchObject({ reason: 'live' });
    const live = {
      playabilityStatus: { status: 'OK' },
      videoDetails: { title: 'a', isLive: true },
    };
    const page = `<script>var ytInitialPlayerResponse = ${JSON.stringify(live)};</script>`;
    await expect(open(page)).rejects.toMatchObject({ reason: 'live' });
  });

  it('로그인하라고 해도 제목조차 없으면 비공개 영상이다', async () => {
    const hidden = { playabilityStatus: { status: 'LOGIN_REQUIRED', reason: '비공개 동영상' } };
    const page = `<script>var ytInitialPlayerResponse = ${JSON.stringify(hidden)};</script>`;
    await expect(open(page)).rejects.toMatchObject({ reason: 'notFound' });
  });

  it('사람인지 확인하겠다고 하면 지워진 영상이 아니라 막힌 것으로 본다', async () => {
    const reason = '로그인하여 봇이 아님을 확인하세요';
    const asked = { playabilityStatus: { status: 'LOGIN_REQUIRED', reason } };
    const page = `<script>var ytInitialPlayerResponse = ${JSON.stringify(asked)};</script>`;
    await expect(open(page)).rejects.toMatchObject({ reason: 'blocked' });
  });

  it('페이지 모양이 달라져 읽을 수 없으면 막힌 것으로 본다', async () => {
    await expect(open('<html></html>')).rejects.toMatchObject({ reason: 'blocked' });
  });
});
