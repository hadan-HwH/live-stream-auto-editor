import { isBleeped } from './bleep';
import { boardMs } from './board';
import { isHeard, isSameOrigin, type Board, type Clip, type LaidClip } from './edit';
import { editMsOf, headAfter, headAt, layOut, lengthOf, sourceMsAt, spanOf } from './timeline';

/** 그 순간에 틀 클립 하나 */
export interface Playing {
  /** 같은 재생기로 이어서 틀 클립은 key가 같다 */
  key: number;
  /** main은 이어진 화면, tail은 전환하는 동안 더 보여 줄 앞 클립이다 */
  layer: 'main' | 'tail' | 'over' | 'sounds';
  clip: Clip;
  /** 원본의 시각 */
  atMs: number;
  /** 클립이 시작하고 지난 시간. 편집본의 시간이다 */
  passedMs: number;
  /** 원래 소리의 크기 */
  gain: number;
  /** 삐 소리의 크기. 덮은 곳에서는 원래 소리 대신 이것이 난다 */
  bleep: number;
}

/** 화면에 보여 줄 시각. 끝은 영상에 들어가지 않는다. 끝에 서 있으면 바로 앞을 보여준다 */
export const shownMs = (board: Board, editMs: number) => Math.min(editMs, boardMs(board) - 0.5);

export function playingAt(board: Board, editMs: number): Playing[] {
  const placed = layOut(board.clips);
  const found = placed.findIndex(({ toMs }) => editMs < toMs);
  const index = found < 0 ? placed.length - 1 : found;
  const main = placed[index];
  if (!main) return [];
  const { clip, fromMs } = main;
  const nowMs = shownMs(board, editMs);
  const passedMs = nowMs - fromMs;
  const keys = keysOf(board.clips);
  const playing: Playing[] = [];
  const before = placed[index - 1]?.clip;
  if (before && passedMs < blendMsOf(clip)) {
    playing.push({
      ...{ key: keys[index - 1]!, layer: 'tail', clip: before, gain: 0, bleep: 0 },
      atMs: Math.round(before.endMs + passedMs * (before.speed ?? 1)),
      passedMs: lengthOf(before) + passedMs,
    });
  }
  const atMs = Math.min(sourceMsAt(main, nowMs), clip.endMs - 1);
  playing.push({
    key: keys[index]!,
    layer: 'main',
    clip,
    atMs,
    passedMs,
    ...soundAt(clip, atMs, passedMs),
  });
  for (const layer of ['over', 'sounds'] as const) {
    for (const laid of board[layer]) {
      const { startMs, endMs } = spanOf(laid);
      if (startMs <= nowMs && nowMs < endMs) playing.push(laidAt(layer, laid, nowMs));
    }
  }
  return playing;
}

/** aheadMs 안에 새로 틀 것. 미리 열어 두면 끊기지 않는다. 시작하기 전이라 passedMs가 0보다 작다 */
export function comingUp(board: Board, editMs: number, aheadMs: number): Playing[] {
  const soon = (layer: Playing['layer'], key: number, clip: Clip, fromMs: number): Playing[] =>
    editMs < fromMs && fromMs <= editMs + aheadMs
      ? [{ key, layer, clip, atMs: clip.startMs, passedMs: editMs - fromMs, gain: 0, bleep: 0 }]
      : [];
  const keys = keysOf(board.clips);
  return [
    ...layOut(board.clips).flatMap(({ clip, fromMs }, i) =>
      keys[i] === keys[i - 1] ? [] : soon('main', keys[i]!, clip, fromMs),
    ),
    ...(['over', 'sounds'] as const).flatMap((layer) =>
      board[layer].flatMap((clip) => soon(layer, clip.id, clip, clip.atMs)),
    ),
  ];
}

/** 클립이 시작하기 이만큼 전부터 소리 없이 돌린다 */
const WARM_MS = 200;

/**
 * 곧 나올 재생기가 기다릴 곳과, 이제 틀어야 하는지.
 * 재생기는 틀고 나서 lagMs가 지나야 제 속도로 움직인다. 미리 돌려 두면 시작하는 순간 딱 맞는다.
 * headMs는 원본에서 클립보다 앞에 있는 길이다.
 */
export function warmUp(
  { clip, passedMs }: Playing,
  { rate, lagMs, headMs }: { rate: number; lagMs: number; headMs: number },
): { atMs: number; isDue: boolean } {
  const pace = (clip.speed ?? 1) * rate;
  const runMs = Math.min(WARM_MS, headMs / pace);
  return { atMs: clip.startMs - runMs * pace, isDue: -passedMs / rate <= runMs + lagMs };
}

/** 얹은 화면이 그 순간에 얼마나 진한지. 1이면 비치지 않는다. passedMs는 시작하고 지난 시간이다 */
export function alphaAt(clip: Clip, passedMs: number): number {
  const { opacity = 1, appearMs = 0, vanishMs = 0 } = clip;
  const part = (ms: number, ofMs: number) => (ofMs > 0 ? Math.min(Math.max(ms / ofMs, 0), 1) : 1);
  return opacity * part(passedMs, appearMs) * part(lengthOf(clip) - passedMs, vanishMs);
}

/** 앞 클립에서 넘어오는 데 걸리는 시간 */
export const blendMsOf = (clip: Clip) => Math.min(clip.transition?.ms ?? 0, lengthOf(clip));

const laidAt = (layer: 'over' | 'sounds', clip: LaidClip, editMs: number): Playing => {
  const passedMs = editMs - clip.atMs;
  const atMs = Math.round(clip.startMs + passedMs * (clip.speed ?? 1));
  return { key: clip.id, layer, clip, atMs, passedMs, ...soundAt(clip, atMs, passedMs) };
};

/** 원본에서도 붙어 있는 클립은 앞 클립의 재생기로 이어서 튼다. 그래야 나눈 곳에서 끊기지 않는다. */
function keysOf(clips: Clip[]): number[] {
  let key = 0;
  return clips.map((clip, i) => {
    const before = clips[i - 1];
    const isJoined =
      before &&
      isSameOrigin(before, clip) &&
      before.still === undefined &&
      clip.still === undefined &&
      !clip.transition &&
      before.endMs === clip.startMs;
    if (!isJoined) key = clip.id;
    return key;
  });
}

function soundAt(clip: Clip, atMs: number, passedMs: number): Pick<Playing, 'gain' | 'bleep'> {
  const gain = gainAt(clip, passedMs);
  return isBleeped(clip, atMs) ? { gain: 0, bleep: gain } : { gain, bleep: 0 };
}

function gainAt(clip: Clip, passedMs: number): number {
  const { volume = 1, speed = 1, fadeInMs = 0, fadeOutMs = 0 } = clip;
  if (clip.still !== undefined || !isHeard(speed)) return 0;
  const leftMs = lengthOf(clip) - passedMs;
  const fade = (ms: number, overMs: number) => (overMs > 0 ? Math.min(ms / overMs, 1) : 1);
  return volume * Math.max(0, fade(passedMs, fadeInMs) * fade(leftMs, fadeOutMs));
}

/** 이어진 화면을 고친 뒤에 볼 곳. 보던 장면을 그대로 본다 */
export const followTo = (before: Clip[], after: Clip[], editMs: number): number => {
  if (before === after) return editMs;
  const head = headAfter(before, after, headAt(before, editMs));
  return head ? editMsOf(after, head) : 0;
};
