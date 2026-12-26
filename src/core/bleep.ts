import type { Look } from './edit';
import type { Span } from './types';

// 거친 말을 덮는 삐 소리. 미리보기와 뽑은 영상이 같은 값을 쓴다. 기준값은 임시다.

export const BLEEP = { hz: 1_000, level: 0.15 };
/** 낱말의 시각이 조금 어긋나도 말이 새지 않게 앞뒤로 이만큼 더 덮는다 */
const COVER_MS = 50;

/** 그 순간의 소리를 덮었는지. 시각은 원본의 시각이다 */
export const isBleeped = ({ bleeps = [] }: Pick<Look, 'bleeps'>, atMs: number) =>
  bleeps.some(({ startMs, endMs }) => startMs <= atMs && atMs < endMs);

/**
 * 클립에서 덮을 낱말을 새로 정한다. 낱말의 시각은 원본의 시각이다.
 * 잘라 내서 지금은 보이지 않는 곳에 덮어 둔 것은 그대로 둔다. 다시 늘이면 나온다.
 */
export function coverWords(clip: Span & Pick<Look, 'bleeps'>, words: Span[]): Span[] | undefined {
  const { startMs, endMs, bleeps = [] } = clip;
  const unseen = bleeps.filter((b) => b.endMs <= startMs || b.startMs >= endMs);
  const covers = words.map((word) => ({
    startMs: Math.max(startMs, word.startMs - COVER_MS),
    endMs: Math.min(endMs, word.endMs + COVER_MS),
  }));
  const all = joinSpans([...unseen, ...covers].sort((a, b) => a.startMs - b.startMs));
  return all.length > 0 ? all : undefined;
}

/** 겹치거나 맞닿은 구간을 하나로 잇는다. 시작한 순서대로 받는다. */
export function joinSpans(spans: Span[]): Span[] {
  const list: Span[] = [];
  for (const span of spans) {
    const last = list.at(-1);
    if (last && span.startMs <= last.endMs) last.endMs = Math.max(last.endMs, span.endMs);
    else list.push({ ...span });
  }
  return list;
}
