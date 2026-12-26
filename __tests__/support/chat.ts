import type { ChatKind, ChatMessage } from '@/core/types';

export const SEC = 1_000;
export const MIN = 60 * SEC;

/** 여러 사람이 같은 글을 10초에 걸쳐 쓴 채팅. 사람 번호는 firstUser부터 매긴다. */
export function crowd(
  text: string,
  atMs: number,
  people: number,
  { firstUser = 1_000, kind = 'chat' as ChatKind } = {},
): ChatMessage[] {
  return Array.from({ length: people }, (_, i) => ({
    atMs: atMs + Math.floor((i * 10 * SEC) / people),
    kind,
    text,
    userNo: firstUser + i,
  }));
}

/** 방송 내내 10초마다 같은 사람들이 같은 글을 쓰는 채팅 */
export function steady(text: string, durationMs: number, people = 1): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let t = 0; t < durationMs; t += 10 * SEC) {
    out.push(...crowd(text, t, people, { firstUser: 1 }));
  }
  return out;
}
