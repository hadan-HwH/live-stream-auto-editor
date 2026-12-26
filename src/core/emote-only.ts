import { reactionsIn } from './reactions';
import type { ChatMessage, Span } from './types';

const MIN_LENGTH_MS = 10 * 60_000;
const MIN_EMOTES_PER_MINUTE = 5;

/** 글 없이 이모티콘만 올라온 구간. 대회 중에 채팅을 이모티콘만 치게 막으면 생긴다. */
export function emoteOnlySpans(messages: ChatMessage[], durationMs: number): Span[] {
  const chats = messages.filter((m) => m.kind === 'chat').sort((a, b) => a.atMs - b.atMs);
  const spans: Span[] = [];
  let startMs = 0;
  let emotes = 0;

  const close = (endMs: number) => {
    const lengthMs = endMs - startMs;
    const enough = (lengthMs / 60_000) * MIN_EMOTES_PER_MINUTE;
    if (lengthMs >= MIN_LENGTH_MS && emotes >= enough) spans.push({ startMs, endMs });
    startMs = endMs;
    emotes = 0;
  };
  for (const { atMs, text } of chats) {
    if (reactionsIn(text).includes('emote')) emotes++;
    else close(atMs);
  }
  close(durationMs);
  return spans;
}
