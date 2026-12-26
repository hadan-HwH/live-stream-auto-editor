import type { Span } from './types';

/** 장면은 이보다 짧을 수 없다 */
const MIN_SCENE_MS = 500;
/** 끝은 구간에 들어가지 않는다. 그래서 끝을 고칠 때는 이만큼 앞의 화면을 보여준다 */
export const JUST_BEFORE_MS = 40;
const AROUND_CANDIDATE_MS = 40_000;
const AROUND_SCENE_MS = 10_000;

/** 장면의 시작을 옮긴다. 끝을 넘어가면 끝도 밀려난다. */
export function withStart(scene: Span, toMs: number, durationMs: number): Span {
  const startMs = clamp(toMs, 0, durationMs - MIN_SCENE_MS);
  return { startMs, endMs: Math.max(scene.endMs, startMs + MIN_SCENE_MS) };
}

/** 장면의 끝을 옮긴다. 시작보다 앞으로 오면 시작도 당겨진다. */
export function withEnd(scene: Span, toMs: number, durationMs: number): Span {
  const endMs = clamp(toMs, MIN_SCENE_MS, durationMs);
  return { startMs: Math.min(scene.startMs, endMs - MIN_SCENE_MS), endMs };
}

/** 시작과 끝을 고치는 막대에 보여 줄 범위 */
export function viewAround(candidate: Span, scene: Span, durationMs: number): Span {
  return {
    startMs: Math.max(
      0,
      Math.min(candidate.startMs - AROUND_CANDIDATE_MS, scene.startMs - AROUND_SCENE_MS),
    ),
    endMs: Math.min(
      durationMs,
      Math.max(candidate.endMs + AROUND_CANDIDATE_MS, scene.endMs + AROUND_SCENE_MS),
    ),
  };
}

const TICK_STEPS_S = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1_800, 3_600];
const MAX_TICKS = 13;

/** 막대 아래에 시각을 적을 곳 */
export function ticksIn({ startMs, endMs }: Span): number[] {
  const steps = TICK_STEPS_S.map((seconds) => seconds * 1_000);
  const step = steps.find((ms) => (endMs - startMs) / ms <= MAX_TICKS - 1) ?? steps.at(-1)!;
  const first = Math.ceil(startMs / step);
  const last = Math.floor(endMs / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

const clamp = (ms: number, min: number, max: number) =>
  Math.min(Math.max(Math.round(ms), min), max);
