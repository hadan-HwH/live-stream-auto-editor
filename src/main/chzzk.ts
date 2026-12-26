import type { ChatKind } from '@/core/types';
import { ReplayError, type Ask, type ChatPage, type FindReplay } from './site';

const API = 'https://api.chzzk.naver.com/service';
const KIND: Record<number, ChatKind> = {
  1: 'chat',
  10: 'donation',
  11: 'subscription',
  12: 'gift',
  30: 'system',
};

interface RawInfo {
  videoTitle: string;
  duration: number;
  liveOpenDate: string | null;
  adult: boolean;
  videoChatEnabled: boolean;
  channel: { channelName: string } | null;
}

interface RawPage {
  nextPlayerMessageTime: number | null;
  videoChats: {
    playerMessageTime: number;
    userIdHash: string;
    content: string | null;
    messageTypeCode: number;
  }[];
}

export const findChzzk: FindReplay = async (videoNo, ask) => {
  const raw = await askContent<RawInfo>(ask, `${API}/v2/videos/${videoNo}`);
  if (raw.adult) throw new ReplayError('adult');
  if (!raw.videoChatEnabled) throw new ReplayError('chatOff');
  const durationMs = raw.duration * 1_000;
  return {
    info: {
      title: raw.videoTitle,
      channel: raw.channel?.channelName ?? '',
      // 치지직은 한국 시각을 시간대 표시 없이 준다.
      startedAt: raw.liveOpenDate && `${raw.liveOpenDate.replace(' ', 'T')}+09:00`,
      durationMs,
    },
    chatPages: (askChat) => chatPages(videoNo, durationMs, askChat),
  };
};

/** 받은 마지막 시각부터 다시 달라고 해서 이어 받는다. 그래서 경계의 채팅은 두 번 온다. */
async function* chatPages(videoNo: string, durationMs: number, ask: Ask): AsyncGenerator<ChatPage> {
  let fromMs: number | null = 0;
  while (fromMs !== null) {
    const query = `playerMessageTime=${fromMs}&previousVideoChatSize=50`;
    const page: RawPage = await askContent(ask, `${API}/v1/videos/${videoNo}/chats?${query}`);
    const chats = page.videoChats.map((raw) => ({
      atMs: raw.playerMessageTime,
      kind: KIND[raw.messageTypeCode] ?? 'system',
      text: raw.content ?? '',
      userId: raw.userIdHash,
    }));
    const next = page.nextPlayerMessageTime;
    fromMs = next === null ? null : Math.max(next, fromMs + 1);
    yield { chats, untilMs: fromMs ?? durationMs };
  }
}

async function askContent<T>(ask: Ask, url: string): Promise<T> {
  const answer = await ask(url, (response) => response.json() as Promise<{ content: T }>);
  if (!answer) throw new ReplayError('notFound');
  return answer.content;
}
