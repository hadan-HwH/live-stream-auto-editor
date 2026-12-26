import { setTimeout as sleep } from 'node:timers/promises';
import type { ReplayProblem } from '@/core/api';
import type { ChatMessage } from '@/core/types';

// 방송 사이트마다 채팅을 받는 코드(chzzk.ts, soop.ts, youtube.ts)가 함께 쓰는 것

const TIMEOUT_MS = 10_000;

export class ReplayError extends Error {
  constructor(
    readonly reason: ReplayProblem,
    options?: ErrorOptions,
  ) {
    super(`다시보기를 받지 못함: ${reason}`, options);
    this.name = 'ReplayError';
  }
}

export interface ReplayInfo {
  title: string;
  channel: string;
  /** 방송을 시작한 시각(ISO 8601). 모르면 null */
  startedAt: string | null;
  durationMs: number;
}

/** 사이트에서 막 받은 채팅 */
export interface SiteChat extends Omit<ChatMessage, 'userNo'> {
  /** 계정 ID. 같은 사람인지 볼 때만 쓰고 저장하지 않는다 */
  userId: string;
}

/** 한 번에 받은 채팅 */
export interface ChatPage {
  chats: SiteChat[];
  /** 방송의 어디까지 받았는지 */
  untilMs: number;
}

export interface FoundReplay {
  info: ReplayInfo;
  /** 채팅을 앞에서부터 나눠서 받는다 */
  chatPages: (ask: Ask) => AsyncIterable<ChatPage>;
}
/** 사이트마다 하나씩 만든다. 볼 수 없는 다시보기면 ReplayError를 던진다 */
export type FindReplay = (videoNo: string, ask: Ask) => Promise<FoundReplay>;

/** 주소에 묻고 답을 읽는다. 그런 것이 없다고 하면(404) null이다 */
export type Ask = <T>(
  url: string,
  read: (response: Response) => Promise<T>,
  init?: RequestInit,
) => Promise<T | null>;

export interface AskOptions {
  /** 사이트들은 node나 curl 같은 도구 이름으로 온 요청에 답하지 않기도 한다. 앱에서는 Electron의 fetch를 넣는다 */
  fetch?: typeof fetch;
  /** 요청 사이에 쉬는 시간. 서버에 부담을 주지 않으려고 둔다 */
  pauseMs?: number;
  signal?: AbortSignal;
}

/** 잠깐 막힌 것이면 waitsMs만큼 쉬었다가 다시 묻고, 그래도 안 되면 이유를 붙여 던진다. */
export function createAsk(options: AskOptions, waitsMs: number[]): Ask {
  const { fetch: request = fetch, pauseMs = 200, signal } = options;
  let isFirst = true;
  return async (url, read, init) => {
    if (!isFirst) await sleep(pauseMs, undefined, { signal });
    isFirst = false;
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      let status: number | null = null;
      let cause: unknown;
      try {
        const response = await request(url, {
          ...init,
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          credentials: 'omit',
        });
        status = response.status;
        if (response.ok) return await read(response);
      } catch (error) {
        signal?.throwIfAborted();
        cause = error;
      }
      if (status === 404) return null;
      const canRetry = status === null || status === 200 || status === 429 || status >= 500;
      const wait = waitsMs[attempt];
      if (!canRetry || wait === undefined) {
        throw new ReplayError(status === null ? 'offline' : 'blocked', { cause: cause ?? status });
      }
      await sleep(wait, undefined, { signal });
    }
  };
}
