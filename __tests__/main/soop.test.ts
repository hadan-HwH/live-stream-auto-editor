import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/core/types';
import { openReplay } from '@/main/replay-chat';
import { MIN, SEC } from '../support/chat';
import { startFakeSites, VIDEO_NO, type FakeSites } from '../support/fake-sites';

let server: FakeSites;
beforeEach(async () => {
  server = await startFakeSites({ [VIDEO_NO]: { durationMs: 60 * MIN } });
});
afterEach(() => server.close());

const open = (respond?: (url: string) => Response | undefined) =>
  openReplay(
    { platform: 'soop', videoNo: VIDEO_NO },
    {
      fetch: async (url, init) => respond?.(String(url)) ?? server.fetch(url, init),
      pauseMs: 0,
      retryWaitsMs: [],
    },
  );
const say = (atMs: number, text: string, userNo = 1): ChatMessage => ({
  atMs,
  kind: 'chat',
  text,
  userNo,
});
/** 채팅 답을 이 내용으로 바꾼다 */
const withChat = (items: string) => (url: string) =>
  url.includes('startTime=0') ? new Response(`<root>${items}</root>`) : undefined;
/** 방송 정보를 이 내용으로 바꾼다 */
const withInfo = (body: unknown) => (url: string) =>
  url.endsWith('/view') ? Response.json(body) : undefined;

describe('SOOP 다시보기', () => {
  it('방송이 여러 파일로 나뉘어 있으면 앞 파일들의 길이를 더해 시각을 잰다', async () => {
    const chats = [say(MIN, '하나'), say(21 * MIN, '둘'), say(58 * MIN, '셋')];
    Object.assign(server.videos[VIDEO_NO]!, { partsMs: [20 * MIN, 30 * MIN, 10 * MIN], chats });
    const { messages } = await (await open()).receiveChat();
    expect(messages.map((m) => [m.atMs, m.text])).toEqual(chats.map((m) => [m.atMs, m.text]));
  });

  it('5분 넘게 아무도 채팅을 치지 않아도 이어서 받는다', async () => {
    server.videos[VIDEO_NO]!.chats = [say(10 * SEC, '처음'), say(40 * MIN, '한참 뒤')];
    const { messages, stoppedAtMs } = await (await open()).receiveChat();
    expect(messages.map((m) => m.text)).toEqual(['처음', '한참 뒤']);
    expect(stoppedAtMs).toBeNull();
  });

  it('두 번 접속해서 아이디 뒤에 번호가 붙어도 같은 사람으로 본다', async () => {
    const one = '<chat><m><![CDATA[ㅋㅋ]]></m><u>abc</u><t>1.000</t></chat>';
    const two = '<chat><m><![CDATA[ㅋㅋㅋ]]></m><u>abc(2)</u><t>2.000</t></chat>';
    const { messages } = await (await open(withChat(one + two))).receiveChat();
    expect(messages.map((m) => m.userNo)).toEqual([1, 1]);
  });

  it('글에 태그처럼 생긴 글자가 있어도 거기서 끊지 않는다', async () => {
    const chat = '<chat><m><![CDATA[</chat> <t>9</t>]]></m><u>abc</u><t>1.000</t></chat>';
    const { messages } = await (await open(withChat(chat))).receiveChat();
    expect(messages).toEqual([{ atMs: 1_000, kind: 'chat', text: '</chat> <t>9</t>', userNo: 1 }]);
  });

  it.each([
    ['/하이_s//하이_s/', '{:하이_s:}{:하이_s:}'],
    ['ㅋㅋㅋ/ㅋㅋ/', 'ㅋㅋㅋ{:ㅋㅋ:}'],
    ['2/3 확률', '2/3 확률'],
    ['https://a.com/b/c/d', 'https://a.com/b/c/d'],
    ['12/24/2024', '12/24/2024'],
  ])('빗금으로 싼 이모티콘만 알아본다: %s', async (text, expected) => {
    const chat = `<chat><m><![CDATA[${text}]]></m><u>abc</u><t>1.000</t></chat>`;
    const { messages } = await (await open(withChat(chat))).receiveChat();
    expect(messages.map((m) => m.text)).toEqual([expected]);
  });

  it('그림 이모티콘(OGQ)은 이모티콘 채팅으로 센다', async () => {
    const ogq = (text: string) =>
      `<ogq><ch>1</ch><m><![CDATA[${text}]]></m><s>abc</s><sn>닉네임</sn><t>1.500</t></ogq>`;
    const { messages } = await (await open(withChat(ogq('') + ogq('ㅋㅋ')))).receiveChat();
    expect(messages).toEqual([
      { atMs: 1_500, kind: 'chat', text: '{:OGQ:}', userNo: 1 },
      { atMs: 1_500, kind: 'chat', text: '{:OGQ:} ㅋㅋ', userNo: 1 },
    ]);
  });

  it.each([
    ['캐치', { result: 1, data: { file_type: 'CATCH', show_chat: 'N', files: [] } }, 'clip'],
    ['비공개 방송', { result: -1, data: { code: -6205, message: '비공개' } }, 'notFound'],
  ])('%s이면 이유를 알려준다', async (_, body, reason) => {
    await expect(open(withInfo(body))).rejects.toMatchObject({ reason });
  });
});
