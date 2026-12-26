import type { ChatLook } from './chat-overlay';
import type { Effect } from './effect';
import type { Meme } from './meme';
import type { Pane } from './panes';
import type { Motion, Ratio, Transition } from './stage';
import type { TextBlock } from './text';
import type { Tone } from './tone';
import type { Span } from './types';

/** 화면에 영상을 놓는 법 */
export interface Framing {
  /** fill은 넘치는 곳을 잘라 꽉 채우고, whole은 전체를 보이고 남는 곳을 비운다 */
  fit: 'fill' | 'whole';
  /** 옆으로 놓을 곳. 0이면 왼쪽 끝, 1이면 오른쪽 끝을 맞춘다 */
  x: number;
  /** 위아래로 놓을 곳. 0이면 위쪽 끝, 1이면 아래쪽 끝을 맞춘다. 적지 않으면 가운데다 */
  y?: number;
  /** fit으로 맞춘 크기에서 몇 배로 할지 */
  zoom?: number;
  /** 시계 방향으로 돌린 각도 */
  turn?: 90 | 180 | 270;
  /** 좌우를 뒤집을지 */
  mirror?: boolean;
}

export const CENTER: Framing = { fit: 'fill', x: 0.5 };

/** 클립의 모습과 소리. 적지 않은 것은 원본 그대로라는 뜻이다. 그래서 전에 만든 편집본도 그대로 읽힌다 */
export interface Look {
  framing: Framing;
  /** 게임과 캠을 나눠 놓은 조각. 있으면 framing 대신 쓴다. 이어진 화면에만 쓴다 */
  panes?: Pane[];
  /** 빠르기. 2면 두 배 빠르다 */
  speed?: number;
  /** 소리 크기. 1이 원본이고 0이면 껐다 */
  volume?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  /** 소리 대신 삐 소리를 낼 구간. 시각은 클립의 시각이다 */
  bleeps?: Span[];
  tone?: Tone;
  motion?: Motion;
  /** 앞 클립에서 넘어오는 모습. 맨 앞 클립이면 쓰지 않는다 */
  transition?: Transition;
  /** 위에 띄운 그때의 채팅. 이어진 화면에만 쓴다 */
  chat?: ChatLook;
  /** 비치는 정도. 1이면 비치지 않는다. 얹은 화면에만 쓴다 */
  opacity?: number;
  /** 화면이 서서히 나타나고 사라지는 데 걸리는 시간. 얹은 화면에만 쓴다 */
  appearMs?: number;
  vanishMs?: number;
}

interface Placed extends Span, Look {
  /** 편집본 안에서만 쓰는 번호 */
  id: number;
  /** 멈춘 화면이면 보여 줄 원본의 시각. 이때 시작과 끝은 길이만 나타낸다 */
  still?: number;
}

/** 방송의 장면. 시각은 방송의 시각이다 */
export interface SceneClip extends Placed {
  kind: 'scene';
  broadcastId: number;
}

/** 보관함의 짤. 시각은 짤 파일의 시각이다 */
export interface MemeClip extends Placed {
  kind: 'meme';
  memeId: number;
}

/** 컴퓨터에서 가져온 영상, 그림, 소리. 시각은 그 파일의 시각이다 */
export interface FileClip extends Placed {
  kind: 'file';
  fileId: number;
}

/** 편집본에 놓은 장면, 짤, 가져온 파일 하나 */
export type Clip = SceneClip | MemeClip | FileClip;
/** 아직 놓지 않아서 번호가 없는 클립 */
export type NewClip = Omit<SceneClip, 'id'> | Omit<MemeClip, 'id'> | Omit<FileClip, 'id'>;
/** 이어진 화면과 따로, 편집본의 그 시각에 놓은 클립 */
export type LaidClip = Clip & { atMs: number };

export interface Canvas {
  ratio: Ratio;
  /** 영상이 채우지 못한 곳. blur는 같은 화면을 흐리게 깐다. 그 밖에는 색이다 */
  background: 'blur' | (string & {});
}
export const CANVAS: Canvas = { ratio: '9:16', background: '#000000' };

/** 편집본에 담긴 것. 고칠 때마다 통째로 새로 만들고, 되돌리기도 통째로 한다 */
export interface Board {
  /** 이어진 화면. 놓인 순서대로 빈틈없이 이어진다 */
  clips: Clip[];
  /** 위에 얹은 화면. 뒤의 것이 위에 보인다 */
  over: LaidClip[];
  /** 소리만 쓰는 클립 */
  sounds: LaidClip[];
  /** 장면과 얹은 화면에 씌운 효과 */
  effects: Effect[];
  texts: TextBlock[];
  canvas: Canvas;
}

export const emptyBoard = (clips: Clip[] = []): Board => ({
  clips,
  over: [],
  sounds: [],
  effects: [],
  texts: [],
  canvas: CANVAS,
});

export interface Edit extends Board {
  id: number;
  /** 어느 방송에서 시작했는지 */
  broadcastId: number;
  name: string;
}

/** 첫 화면에 보여 주는 편집본 */
export interface EditSummary {
  id: number;
  name: string;
  /** 시작한 방송의 제목 */
  title: string;
  clipCount: number;
  lengthMs: number;
  /** 뽑은 숏츠의 수 */
  shortCount: number;
  /** 마지막으로 고친 시각(ISO 8601) */
  changedAt: string;
}

/** 편집본에서 뽑은 MP4 */
export interface Short {
  id: number;
  editId: number;
  /** 숏츠 폴더 안의 파일 이름 */
  file: string;
  durationMs: number;
  /** 뽑은 시각(ISO 8601) */
  createdAt: string;
  /** 뽑을 때의 모습. 그 뒤로 편집본을 고쳤는지 알아낸다 */
  board: Board;
}

/** 클립은 타임라인에서 이보다 짧을 수 없다 */
export const MIN_CLIP_MS = 200;
export const MIN_SPEED = 0.1;
export const MAX_SPEED = 10;
export const MAX_VOLUME = 3;

/** 앱의 재생기는 이보다 느리거나 빠르면 소리를 끈다. 뽑을 때도 똑같이 끈다 */
export const isHeard = (speed: number) => speed >= 0.5 && speed <= 4;

export const sceneClip = (broadcastId: number, { startMs, endMs }: Span): NewClip => ({
  kind: 'scene',
  broadcastId,
  startMs,
  endMs,
  framing: CENTER,
});

/** 방송 전체 */
export const wholeClip = ({ id, durationMs }: { id: number; durationMs: number }): NewClip =>
  sceneClip(id, { startMs: 0, endMs: durationMs });

export const memeClip = ({ id, startMs, endMs }: Pick<Meme, 'id' | keyof Span>): NewClip => ({
  kind: 'meme',
  memeId: id,
  startMs: 0,
  endMs: endMs - startMs,
  framing: CENTER,
});

/** 그 장면을 이미 넣었는지. 다듬은 뒤에도 알아보도록 조금이라도 겹치면 넣은 것으로 본다. */
export const hasScene = (clips: Clip[], broadcastId: number, scene: Span): boolean =>
  clips.some(
    (c) =>
      c.kind === 'scene' &&
      c.still === undefined &&
      c.broadcastId === broadcastId &&
      c.startMs < scene.endMs &&
      scene.startMs < c.endMs,
  );

/** 새 클립을 넣을 자리: 보고 있는 클립 바로 뒤. 보는 것이 없으면 맨 뒤다. */
export const gapAfter = (clips: Clip[], id: number | undefined): number =>
  clips.findIndex((c) => c.id === id) + 1 || clips.length;

// 아래 함수는 모두 새 목록을 돌려준다. 바뀐 것이 없으면 받은 목록을 그대로 돌려준다.

/** gap번째 클립 앞에 끼운다. 0이면 맨 앞이다. */
export function insertClips(clips: Clip[], gap: number, added: NewClip[]): Clip[] {
  const firstId = nextId(clips);
  const placed = added.map((clip, i): Clip => ({ ...clip, id: firstId + i }));
  return clips.toSpliced(gap, 0, ...placed);
}

/** 클립을 지금 목록의 gap번째 클립 앞으로 옮긴다. */
export function moveClip(clips: Clip[], id: number, gap: number): Clip[] {
  const from = clips.findIndex((c) => c.id === id);
  if (from < 0 || gap === from || gap === from + 1) return clips;
  return clips.toSpliced(from, 1).toSpliced(gap > from ? gap - 1 : gap, 0, clips[from]!);
}

export function removeClip(clips: Clip[], id: number): Clip[] {
  const left = clips.filter((c) => c.id !== id);
  return left.length === clips.length ? clips : left;
}

/** 클립의 그 시각에서 둘로 나눈다. 앞쪽이 원래 번호를 갖는다. */
export function splitClip(clips: Clip[], id: number, atMs: number, backId = nextId(clips)): Clip[] {
  const index = clips.findIndex((c) => c.id === id);
  const clip = clips[index];
  if (!clip || !canSplit(clip, atMs)) return clips;
  return clips.toSpliced(index, 1, ...halves(clip, atMs, backId));
}

/** 나눈 앞쪽과 뒤쪽. 시작할 때의 전환과 페이드는 앞쪽에, 끝날 때의 페이드는 뒤쪽에 남는다. */
export function halves<T extends Clip>(clip: T, atMs: number, backId: number): [T, T] {
  const { fadeOutMs: _, vanishMs: __, ...front } = clip;
  const { fadeInMs: ___, appearMs: ____, transition: _____, ...back } = clip;
  return [{ ...front, endMs: atMs } as T, { ...back, id: backId, startMs: atMs } as T];
}

type Paced = Span & Pick<Look, 'speed'>;
/** 타임라인에서 가장 짧은 길이만큼의 원본 */
const minMs = ({ speed = 1 }: Paced) => MIN_CLIP_MS * speed;

export const canSplit = (clip: Paced, atMs: number) =>
  atMs - clip.startMs >= minMs(clip) && clip.endMs - atMs >= minMs(clip);

export type Edge = 'start' | 'end';

/** 그 시각을 클립의 시작이나 끝으로 삼을 수 있는지. 이미 그곳이거나 너무 짧아지면 안 된다. */
export const canTrimTo = (clip: Paced, edge: Edge, atMs: number) =>
  edge === 'start'
    ? atMs !== clip.startMs && clip.endMs - atMs >= minMs(clip)
    : atMs !== clip.endMs && atMs - clip.startMs >= minMs(clip);

/** 클립의 시작이나 끝을 옮긴다. limits는 그 클립이 쓸 수 있는 영상의 범위다. */
export function trimClip(
  clips: Clip[],
  id: number,
  edge: Edge,
  toMs: number,
  limits: Span,
): Clip[] {
  return changeClips(clips, [id], (clip) => trimmed(clip, edge, toMs, limits));
}

/** 시작이나 끝을 옮긴 값 */
export const trimmed = (clip: Paced, edge: Edge, toMs: number, limits: Span): Partial<Span> =>
  edge === 'start'
    ? { startMs: clamp(toMs, limits.startMs, clip.endMs - minMs(clip)) }
    : { endMs: clamp(toMs, clip.startMs + minMs(clip), limits.endMs) };

export function reframe(clips: Clip[], id: number, framing: Framing): Clip[] {
  return changeClips(clips, [id], () => ({ framing }));
}

/** 화면에 놓은 법 */
export type Layout = Pick<Look, 'framing' | 'panes'>;
const layoutOf = ({ framing, panes }: Layout): Layout => ({ framing, ...(panes && { panes }) });
export const isSameLayout = (a: Layout, b: Layout) =>
  JSON.stringify(layoutOf(a)) === JSON.stringify(layoutOf(b));

/** 클립을 화면에 놓은 법을 같은 방송에서 온 클립에 모두 옮긴다. */
export function spreadFraming(clips: Clip[], id: number): Clip[] {
  const from = clips.find((c) => c.id === id);
  if (!from) return clips;
  const same = clips.filter((c) => isSameOrigin(c, from)).map((c) => c.id);
  return changeClips(clips, same, () => ({ framing: from.framing, panes: from.panes }));
}

/** 새로 넣을 클립을 화면에 놓는 법. 같은 방송은 화면 배치가 같아서 마지막에 맞춘 대로 따라간다. */
export const layoutLike = (clips: Clip[], added: NewClip): Layout =>
  layoutOf(clips.findLast((c) => isSameOrigin(c, added)) ?? { framing: CENTER });

/** 멈춘 화면과 그림은 길이를 마음대로 바꾼다. 앞으로도 늘릴 수 있게 시작을 여기서부터 센다 */
export const STILL_FROM_MS = 600_000;
export const STILL_LIMITS: Span = { startMs: 0, endMs: 2 * STILL_FROM_MS };
const IMAGE_MS = 3_000;

/** 컴퓨터에서 가져온 영상, 그림, 소리. 파일은 고치거나 옮기지 않고 위치만 안다 */
export interface MediaFile {
  id: number;
  kind: 'video' | 'image' | 'sound';
  name: string;
  path: string;
  /** 파일에 적힌 첫 장면의 시각 */
  firstMs: number;
  /** 그림이면 0 */
  durationMs: number;
  width: number;
  height: number;
  /** 파일을 옮겼거나 지웠는지 */
  missing: boolean;
  /** 이 파일을 쓴 편집본 */
  usedIn: number[];
}

export const fileClip = ({ id, kind, durationMs }: MediaFile): Omit<FileClip, 'id'> => ({
  kind: 'file',
  fileId: id,
  framing: CENTER,
  ...(kind === 'image'
    ? { still: 0, startMs: STILL_FROM_MS, endMs: STILL_FROM_MS + IMAGE_MS }
    : { startMs: 0, endMs: durationMs }),
});

/** 같은 방송이나 짤, 파일에서 왔는지 */
export const isSameOrigin = (a: NewClip, b: NewClip) =>
  a.kind === 'scene'
    ? b.kind === 'scene' && a.broadcastId === b.broadcastId
    : a.kind === 'meme'
      ? b.kind === 'meme' && a.memeId === b.memeId
      : b.kind === 'file' && a.fileId === b.fileId;

/** 뽑으면 같은 영상이 되는지. 번호는 달라도 된다. */
export const isSameVideo = (a: Board, b: Board) => a === b || gist(a) === gist(b);

/** 번호를 빼고, 적은 순서가 달라도 같은 글이 되게 적는다. */
const gist = ({ clips, over, sounds, effects = [], texts, canvas }: Board) =>
  JSON.stringify([clips, over, sounds, effects, texts, canvas], (key, value: unknown) =>
    key === 'id'
      ? undefined
      : value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)))
        : value,
  );

const nextId = (clips: Clip[]) => Math.max(0, ...clips.map((c) => c.id)) + 1;

/** 적지 않은 것과 같은 값 */
const AS_IS: Record<string, unknown> = {
  speed: 1,
  volume: 1,
  fadeInMs: 0,
  fadeOutMs: 0,
  opacity: 1,
  appearMs: 0,
  vanishMs: 0,
};

/** 고른 클립을 고친다. 원본과 같아진 값은 지운다. 바뀐 것이 없으면 받은 목록을 그대로 돌려준다. */
export function changeClips<T extends Clip>(
  clips: T[],
  ids: number[],
  to: (clip: T) => Partial<Look & Span & { still: number; atMs: number }>,
): T[] {
  let isChanged = false;
  const next = clips.map((clip) => {
    if (!ids.includes(clip.id)) return clip;
    const patch = Object.entries(to(clip)).filter(
      ([key, value]) => !isEqual(value, clip[key as keyof T] ?? AS_IS[key]),
    );
    if (patch.length === 0) return clip;
    isChanged = true;
    const entries = Object.entries({ ...clip, ...Object.fromEntries(patch) });
    return Object.fromEntries(
      entries.filter(([key, value]) => value !== undefined && value !== AS_IS[key]),
    ) as T;
  });
  return isChanged ? next : clips;
}

const isEqual = (a: unknown, b: unknown) =>
  a === b || (typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));

const clamp = (ms: number, min: number, max: number) =>
  Math.round(Math.min(Math.max(ms, min), max));
