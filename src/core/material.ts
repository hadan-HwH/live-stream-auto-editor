import type { EditView } from './api';
import { trimBy } from './board';
import { STILL_LIMITS, type Board, type Clip, type NewClip } from './edit';
import { holds, reachOf, toReplayMs } from './source';
import type { Size } from './stage';
import type { Span } from './types';

/**
 * 클립을 보거나 뽑을 수 없는 이유. 방송에 파일을 연결하지 않았거나(unlinked), 연결한 파일이 그 자리에 없거나(moved),
 * 연결한 파일에 없는 장면이거나(outside), 짤 파일이 그 자리에 없다(lost).
 */
export type ClipProblem = 'unlinked' | 'moved' | 'outside' | 'lost';

/** 클립이 쓰는 영상 */
export interface Material {
  /** 방송 제목이나 짤 이름 */
  name: string;
  /** 클립의 시작과 끝이 있을 수 있는 범위 */
  limits: Span;
  /** 방송에 연결한 파일. 짤이면 비어 있다 */
  path?: string;
  /** 클립의 시각에 더하면 파일의 시각이 된다 */
  offsetMs: number;
  /** 파일에 적힌 첫 장면의 시각 */
  firstMs: number;
  problem?: ClipProblem;
}

type From = Pick<EditView, 'broadcasts' | 'memes' | 'files'>;

export function materialOf(clip: Clip | NewClip, { broadcasts, memes, files }: From): Material {
  const isStill = clip.still !== undefined;
  if (clip.kind === 'meme') {
    const meme = memes.find((m) => m.id === clip.memeId);
    return {
      name: meme?.name ?? '',
      limits: isStill
        ? STILL_LIMITS
        : { startMs: 0, endMs: meme ? meme.endMs - meme.startMs : clip.endMs },
      offsetMs: 0,
      firstMs: 0,
      ...((!meme || meme.missing) && { problem: 'lost' }),
    };
  }
  if (clip.kind === 'file') {
    const file = files.find((f) => f.id === clip.fileId);
    return {
      name: file?.name ?? '',
      limits: isStill ? STILL_LIMITS : { startMs: 0, endMs: file?.durationMs ?? clip.endMs },
      offsetMs: 0,
      firstMs: file?.firstMs ?? 0,
      ...((!file || file.missing) && { problem: 'lost' }),
    };
  }
  const { title, durationMs, source } = broadcasts.find((b) => b.id === clip.broadcastId)!;
  const problem = !source
    ? 'unlinked'
    : source.status === 'missing'
      ? 'moved'
      : !holds(source, shownIn(clip)) && 'outside';
  return {
    name: title,
    limits: isStill ? STILL_LIMITS : reachOf(durationMs, source),
    ...(source && { path: source.path }),
    offsetMs: source?.offsetMs ?? 0,
    firstMs: source?.firstMs ?? 0,
    ...(problem && { problem }),
  };
}

/** 원본 화면의 크기. 모르는 짤은 방송이 거의 그렇듯 16:9로 본다. 소리나 그림이면 null이다 */
export function pictureSizeOf(clip: Clip | NewClip, from: From): Size | null {
  if (clip.kind === 'file') {
    const file = from.files.find((f) => f.id === clip.fileId);
    return file?.kind === 'video' ? { width: file.width, height: file.height } : null;
  }
  const { source } = broadcastOf(clip, from) ?? {};
  return source ? { width: source.width, height: source.height } : { width: 1_920, height: 1_080 };
}

/** 장면이나 짤이 나온 방송 */
export function broadcastOf(clip: Clip | NewClip, { broadcasts, memes }: From) {
  const id =
    clip.kind === 'scene'
      ? clip.broadcastId
      : clip.kind === 'meme'
        ? memes.find((m) => m.id === clip.memeId)?.broadcastId
        : undefined;
  return broadcasts.find((b) => b.id === id);
}

/** 원본에서 쓰는 구간. 멈춘 화면이면 그 순간뿐이다 */
export const shownIn = ({ still, startMs, endMs }: Clip | NewClip): Span =>
  still === undefined ? { startMs, endMs } : { startMs: still, endMs: still };

/** 다시보기보다 파일이 조금 일찍 끝나면 있는 데까지만 쓴다. 위에 얹은 것도 따라 당겨진다. */
export const fitToFiles = (board: Board, { broadcasts }: Pick<From, 'broadcasts'>): Board =>
  board.clips.reduce((now, clip) => {
    if (clip.kind !== 'scene' || clip.still !== undefined) return now;
    const source = broadcasts.find((b) => b.id === clip.broadcastId)?.source;
    if (!source || !holds(source, clip)) return now;
    const lastMs = toReplayMs(source, source.durationMs);
    if (clip.endMs <= lastMs) return now;
    const byMs = (lastMs - clip.endMs) / (clip.speed ?? 1);
    return trimBy(now, clip.id, 'end', byMs, () => ({ startMs: clip.startMs, endMs: lastMs }));
  }, board);

/** 뽑지 못하게 막는 방송이나 짤 */
export interface Blocker {
  problem: ClipProblem;
  name: string;
  broadcastId?: number;
}

/** 뽑으려면 풀어야 하는 것. 같은 방송이나 짤은 한 번만 적는다. */
export function blockersIn(clips: (Clip | NewClip)[], from: From): Blocker[] {
  const found = new Map<string, Blocker>();
  for (const clip of clips) {
    const { problem, name } = materialOf(clip, from);
    if (!problem) continue;
    if (clip.kind === 'meme') found.set(`meme ${clip.memeId}`, { problem, name });
    else if (clip.kind === 'file') found.set(`file ${clip.fileId}`, { problem, name });
    else {
      const { broadcastId } = clip;
      found.set(`${problem} ${broadcastId}`, { problem, name, broadcastId });
    }
  }
  return [...found.values()];
}
