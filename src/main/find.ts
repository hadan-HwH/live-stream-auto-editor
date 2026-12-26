import { analyze } from '@/core/analyze';
import type { BroadcastView, FindProgress } from '@/core/api';
import type { Replay } from '@/core/replay-link';
import { openReplay, type FetchOptions } from './replay-chat';
import { sourceOf } from './source';
import type { Store } from './store';

export interface FindOptions extends FetchOptions {
  onProgress?: (progress: FindProgress) => void;
}

/** 방송의 채팅을 받아 저장하고 방송 id를 돌려준다. 이미 끝까지 받은 방송이면 바로 돌려준다. */
export async function findBroadcast(
  store: Store,
  replay: Replay,
  { onProgress, ...options }: FindOptions = {},
): Promise<number> {
  const saved = store.find(replay);
  if (saved?.chatStatus === 'ready') return saved.id;

  const { info, receiveChat } = await openReplay(replay, options);
  const report = (untilMs: number) =>
    onProgress?.({ title: info.title, untilMs, durationMs: info.durationMs });
  report(0);
  const chat = await receiveChat(report);

  const isShorter = saved && chat.stoppedAtMs !== null && chat.stoppedAtMs < saved.chatUntilMs;
  return isShorter ? saved.id : store.saveBroadcast(replay, info, chat);
}

/** 찾기 화면에 필요한 것. 받아쓴 글은 Transcriber가 알고 있어서 여기서 넣지 않는다. */
export function openBroadcast(
  store: Store,
  id: number,
): Omit<BroadcastView, 'transcript'> | undefined {
  const broadcast = store.broadcast(id);
  if (!broadcast) return undefined;
  const messages = store.messages(id);
  return {
    broadcast,
    chatCount: messages.length,
    chatterCount: new Set(messages.map((m) => m.userNo)).size,
    source: sourceOf(store, id),
    hasEdit: store.edits.of(id).length > 0,
    ...analyze(messages, broadcast.chatUntilMs, store.judged(id), broadcast.language),
  };
}
