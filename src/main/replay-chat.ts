import type { Platform, Replay } from '@/core/replay-link';
import type { ChatMessage } from '@/core/types';
import { findChzzk } from './chzzk';
import {
  createAsk,
  ReplayError,
  type AskOptions,
  type ChatPage,
  type FindReplay,
  type ReplayInfo,
} from './site';
import { findSoop } from './soop';
import { findYoutube } from './youtube';

const SITES: Record<Platform, FindReplay> = {
  chzzk: findChzzk,
  soop: findSoop,
  youtube: findYoutube,
};

export interface ReplayChat {
  messages: ChatMessage[];
  /** 채팅을 끝까지 받았으면 null, 중간에 막혔으면 받은 마지막 시각 */
  stoppedAtMs: number | null;
}

export interface FetchOptions extends AskOptions {
  retryWaitsMs?: number[];
}

export interface OpenedReplay {
  info: ReplayInfo;
  receiveChat: (onProgress?: (untilMs: number) => void) => Promise<ReplayChat>;
}

/** 다시보기의 제목과 길이를 받는다. 채팅은 receiveChat을 불러야 받기 시작한다. */
export async function openReplay(
  { platform, videoNo }: Replay,
  { retryWaitsMs, ...options }: FetchOptions = {},
): Promise<OpenedReplay> {
  // 링크를 넣고 기다리는 첫 요청은 짧게, 한참 받던 채팅은 더 오래 다시 시도한다.
  const found = await SITES[platform](videoNo, createAsk(options, retryWaitsMs ?? [1_000]));
  const askChat = createAsk(options, retryWaitsMs ?? [1_000, 2_000, 4_000]);
  return {
    info: found.info,
    receiveChat: (onProgress) => collect(found.chatPages(askChat), onProgress),
  };
}

async function collect(
  pages: AsyncIterable<ChatPage>,
  onProgress?: (untilMs: number) => void,
): Promise<ReplayChat> {
  const messages: ChatMessage[] = [];
  const received = new Set<string>();
  // 계정 ID는 이 함수 안에서만 쓰고, 밖으로는 방송마다 새로 매긴 번호만 내보낸다.
  const userNos = new Map<string, number>();
  let receivedMs = 0;
  let stoppedAtMs: number | null = null;
  try {
    for await (const { chats, untilMs } of pages) {
      for (const { userId, ...chat } of chats) {
        const key = `${chat.atMs} ${userId} ${chat.text}`;
        if (received.has(key)) continue;
        received.add(key);
        if (!userNos.has(userId)) userNos.set(userId, userNos.size + 1);
        messages.push({ ...chat, userNo: userNos.get(userId)! });
      }
      receivedMs = untilMs;
      onProgress?.(untilMs);
    }
  } catch (error) {
    if (!(error instanceof ReplayError) || messages.length === 0) throw error;
    stoppedAtMs = receivedMs;
  }
  return { messages: messages.sort((a, b) => a.atMs - b.atMs), stoppedAtMs };
}
