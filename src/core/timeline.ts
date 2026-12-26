import type { Clip, Look } from './edit';
import type { Span } from './types';

// 편집본의 시각은 첫 클립이 시작하는 순간을 0으로 잰다.

/** 재생 위치. 어느 클립의 어디인지로 적어서, 다른 클립을 옮기거나 빼도 보던 곳이 그대로다. */
export interface Head {
  clipId: number;
  /** 클립의 시각. 클립의 끝에 서 있을 수도 있다 */
  atMs: number;
}

export interface PlacedClip<T extends Paced = Clip> {
  clip: T;
  /** 편집본에서 차지하는 자리 */
  fromMs: number;
  toMs: number;
}

type Paced = Span & Pick<Look, 'speed'>;

/** 타임라인에서 차지하는 길이. 두 배로 빨리 돌리면 원본의 절반이다 */
export const lengthOf = ({ startMs, endMs, speed = 1 }: Paced) =>
  Math.round((endMs - startMs) / speed);
export const totalMs = (clips: Paced[]) => clips.reduce((sum, c) => sum + lengthOf(c), 0);

/** 클립을 앞에서부터 빈틈없이 놓는다. */
export function layOut<T extends Paced>(clips: T[]): PlacedClip<T>[] {
  let fromMs = 0;
  return clips.map((clip) => {
    const placed = { clip, fromMs, toMs: fromMs + lengthOf(clip) };
    fromMs = placed.toMs;
    return placed;
  });
}

/** 편집본의 시각이 어느 클립의 어디인지. 편집본 밖이면 가까운 쪽 끝이다. */
export function headAt(clips: Clip[], editMs: number): Head | null {
  const placed = layOut(clips);
  const at = placed.find(({ toMs }) => editMs < toMs) ?? placed.at(-1);
  if (!at) return null;
  return { clipId: at.clip.id, atMs: within(at.clip, sourceMsAt(at, editMs)) };
}

/** 편집본의 그 시각에 보이는 원본의 시각 */
export const sourceMsAt = ({ clip, fromMs }: PlacedClip<Paced>, editMs: number) =>
  Math.round(clip.startMs + (editMs - fromMs) * (clip.speed ?? 1));

/** 따로 놓은 클립이 편집본에서 차지하는 자리 */
export const spanOf = (clip: Paced & { atMs: number }): Span => ({
  startMs: clip.atMs,
  endMs: clip.atMs + lengthOf(clip),
});

export function editMsOf(clips: Clip[], head: Head): number {
  const at = layOut(clips).find(({ clip }) => clip.id === head.clipId);
  if (!at) return 0;
  return at.fromMs + Math.round((head.atMs - at.clip.startMs) / (at.clip.speed ?? 1));
}

/** 그 클립이 끝나면 이어서 볼 곳. 마지막 클립이면 null이다. */
export function nextHead(clips: Clip[], clipId: number): Head | null {
  const next = clips[clips.findIndex((c) => c.id === clipId) + 1];
  return next ? { clipId: next.id, atMs: next.startMs } : null;
}

/** 재생을 시작할 곳. 클립의 끝에 서 있으면 다음 클립부터, 편집본의 끝이면 처음부터다. */
export function playFrom(clips: Clip[], head: Head | null): Head | null {
  const clip = clips.find((c) => c.id === head?.clipId);
  if (head && clip && head.atMs < clip.endMs) return head;
  return (clip && nextHead(clips, clip.id)) ?? headAt(clips, 0);
}

/** 편집하고 나서 볼 곳. 보던 클립을 뺐으면 그 자리에 온 클립의 처음이다. */
export function headAfter(before: Clip[], after: Clip[], head: Head | null): Head | null {
  const clip = after.find((c) => c.id === head?.clipId);
  if (head && clip) return { clipId: clip.id, atMs: within(clip, head.atMs) };
  const index = before.findIndex((c) => c.id === head?.clipId);
  const next = after[Math.max(0, index)];
  if (next) return { clipId: next.id, atMs: next.startMs };
  const last = after.at(-1);
  return last ? { clipId: last.id, atMs: last.endMs } : null;
}

/** 끌어온 클립을 놓을 자리. 몇 번째 클립 앞에 끼울지 돌려준다. */
export const gapAt = (clips: Clip[], editMs: number): number =>
  layOut(clips).filter(({ fromMs, toMs }) => (fromMs + toMs) / 2 < editMs).length;

/** 겹치지 않게 놓을 줄. 앞의 것부터 비어 있는 가장 낮은 줄에 놓는다. 0이 맨 아래다 */
export function lanesOf(spans: Span[]): number[] {
  const lanes: Span[][] = [];
  return spans.map((span) => {
    const isFree = (lane: Span[]) =>
      lane.every((s) => s.endMs <= span.startMs || span.endMs <= s.startMs);
    const found = lanes.findIndex(isFree);
    const lane = found < 0 ? lanes.length : found;
    (lanes[lane] ??= []).push(span);
    return lane;
  });
}

/** 끄는 것의 시작이나 끝을 가장 가까운 곳에 붙인다. 붙을 곳이 없으면 atMs가 null이다 */
export function snap(
  edges: number[],
  points: number[],
  withinMs: number,
): { byMs: number; atMs: number | null } {
  let best: { byMs: number; atMs: number | null } = { byMs: 0, atMs: null };
  let nearest = withinMs;
  for (const edge of edges) {
    for (const point of points) {
      const gap = Math.abs(point - edge);
      if (gap > nearest || (gap === nearest && best.atMs !== null)) continue;
      nearest = gap;
      best = { byMs: point - edge, atMs: point };
    }
  }
  return best;
}

/** 오른쪽 끝에 비워 두는 자리. 마지막 클립을 늘리거나 뒤에 놓을 때 쓴다 */
const EMPTY_TAIL = 0.1;
const MIN_SCALE = 8;
const MAX_SCALE = 100;

/** 타임라인에서 1초가 차지할 픽셀. 편집본이 다 보이게 맞추되, 클립을 잡을 수 없을 만큼 줄이지 않는다. */
export function pixelsPerSecond(lengthMs: number, width: number): number {
  const fit = (width * (1 - EMPTY_TAIL)) / (lengthMs / 1_000);
  return Math.min(Math.max(fit, MIN_SCALE), MAX_SCALE);
}

const RULER_STEPS_MS = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000, 300_000];
/** 눈금 하나가 차지해야 하는 너비 */
const RULER_PX = 70;

/** 타임라인의 눈금. seen은 지금 보이는 구간이다 */
export function rulerOf(seen: Span, pxPerMs: number): number[] {
  const step = RULER_STEPS_MS.find((ms) => ms * pxPerMs >= RULER_PX) ?? 600_000;
  const first = Math.ceil(seen.startMs / step);
  const count = Math.floor(seen.endMs / step) - first + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, i) => (first + i) * step);
}

/** 그림 하나의 가장 넓은 너비. 높이 46픽셀인 16:9 그림이다 */
const FRAME_PX = 82;
const FRAME_STEPS_MS = [
  100, 200, 500, 1_000, 1_500, 2_000, 3_000, 4_000, 5_000, 7_000, 10_000, 20_000, 40_000,
];

/**
 * 클립에 필름처럼 이어 붙일 그림. startMs부터 endMs까지의 자리에 atMs의 장면을 놓는다.
 * 자리는 영상의 정해진 시각에 맞춘다. 그래야 클립을 자르거나 타임라인이 조금 늘고 줄어도 새로 꺼낼 그림이 적다.
 * headMs는 첫 그림의 시각이다. 손잡이를 끄는 동안에는 끌기 전의 시작을 준다.
 */
export function filmstrip(
  clip: Span,
  pxPerMs: number,
  headMs: number,
): (Span & { atMs: number })[] {
  const step = FRAME_STEPS_MS.findLast((ms) => ms * pxPerMs <= FRAME_PX)!;
  const first = Math.floor(clip.startMs / step);
  const count = Math.ceil(clip.endMs / step) - first;
  return Array.from({ length: count }, (_, i) => {
    const startMs = (first + i) * step;
    const endMs = startMs + step;
    return { startMs, endMs, atMs: startMs < headMs && headMs < endMs ? headMs : startMs };
  });
}

const within = ({ startMs, endMs }: Span, ms: number) => Math.min(Math.max(ms, startMs), endMs);
