import {
  canSplit,
  canTrimTo,
  changeClips,
  halves,
  insertClips,
  isSameOrigin,
  MIN_CLIP_MS,
  removeClip,
  splitClip,
  STILL_FROM_MS,
  trimmed,
  type Board,
  type Canvas,
  type Clip,
  type Edge,
  type LaidClip,
  type Look,
  type NewClip,
} from './edit';
import {
  FIRST_AREA,
  infoOf,
  isBackdrop,
  isGradual,
  movedArea,
  partFor,
  type Effect,
  type EffectKind,
} from './effect';
import { wordsIn, type NewText, type TextBlock } from './text';
import { layOut, sourceMsAt, spanOf, totalMs } from './timeline';
import type { Span } from './types';

// 편집본을 통째로 고치는 일. 모두 새 편집본을 돌려주고, 바뀐 것이 없으면 받은 것을 그대로 돌려준다.

/** 타임라인의 줄. main은 이어진 화면이다 */
export type Track = 'main' | 'over' | 'sounds' | 'effects' | 'texts';
type Laid = 'over' | 'sounds';
const LAID: Laid[] = ['over', 'sounds'];

const all = ({ clips, over, sounds, effects, texts }: Board) => [
  ...clips,
  ...over,
  ...sounds,
  ...effects,
  ...texts,
];
/** 놓인 것의 번호 모두 */
export const idsOn = (board: Board) => all(board).map(({ id }) => id);
const nextId = (board: Board) => Math.max(0, ...idsOn(board)) + 1;

export function trackOf(board: Board, id: number): Track | undefined {
  const has = (list: { id: number }[]) => list.some((item) => item.id === id);
  if (has(board.clips)) return 'main';
  return (['over', 'sounds', 'effects', 'texts'] as const).find((track) => has(board[track]));
}

/** 그 번호의 클립. 효과나 글자이거나 없으면 undefined */
export const clipOf = ({ clips, over, sounds }: Board, id: number): Clip | undefined =>
  [...clips, ...over, ...sounds].find((c) => c.id === id);

/** 편집본에서 차지하는 자리 */
export function placeOf(board: Board, id: number): Span | undefined {
  const main = layOut(board.clips).find(({ clip }) => clip.id === id);
  if (main) return { startMs: main.fromMs, endMs: main.toMs };
  const laid = [...board.over, ...board.sounds].find((c) => c.id === id);
  return laid ? spanOf(laid) : [...board.effects, ...board.texts].find((item) => item.id === id);
}

const merge = (board: Board, patch: Partial<Board>): Board =>
  Object.entries(patch).every(([key, value]) => board[key as keyof Board] === value)
    ? board
    : { ...board, ...patch };

/** 이어진 화면을 바꾼다. 연결해 두었으면 위에 얹은 것이 아래 장면을 따라간다. */
export function putClips(board: Board, clips: Clip[], isLinked = true): Board {
  if (clips === board.clips) return board;
  if (!isLinked) return { ...board, clips };
  const left = (span: Span) => remains(board.clips, clips, span);
  /** 남은 화면만큼 줄인다. 거의 남지 않았으면 뺀다 */
  const follow = <T extends Span>(item: T): T[] => {
    const parts = left(item);
    const length = parts.reduce((sum, part) => sum + part.endMs - part.startMs, 0);
    if (length < MIN_CLIP_MS / 2) return [];
    const startMs = Math.round(parts[0]!.startMs);
    return [{ ...item, startMs, endMs: startMs + Math.round(length) }];
  };
  return {
    ...board,
    clips,
    effects: board.effects.flatMap(follow),
    texts: board.texts.flatMap((block) => {
      const [next] = follow(block);
      if (!next || !block.beats) return next ? [next] : [];
      // 잘려 나간 낱말은 그 뒤에 남은 화면에서 이미 지나간 것이 된다.
      const beats = block.beats.map((beat) => {
        const [rest] = left({ startMs: block.startMs + beat, endMs: block.endMs });
        const { startMs, endMs } = next;
        return rest ? Math.max(0, Math.round(rest.startMs) - startMs) : endMs - startMs;
      });
      return [{ ...next, beats }];
    }),
    over: board.over.flatMap((clip) => {
      const [first] = left(spanOf(clip));
      return first ? [{ ...clip, atMs: Math.round(first.startMs) }] : [];
    }),
    // 사람이 넣은 음악은 장면을 빼도 지우지 않는다. 처음부터 깔린 것은 움직이지도 않는다.
    sounds: board.sounds.map((clip) => {
      if (clip.atMs === 0) return clip;
      const [next] = left({ startMs: clip.atMs, endMs: Infinity });
      return { ...clip, atMs: Math.round(next!.startMs) };
    }),
  };
}

/** span에 보이던 장면이 바뀐 뒤에 남아 있는 자리. 잘려 나간 곳은 빠진다. */
function remains(before: Clip[], after: Clip[], span: Span): Span[] {
  const known = new Set(before.map((c) => c.id));
  const now = layOut(after);
  const parts: Span[] = [];
  for (const { clip, fromMs, toMs } of layOut(before)) {
    const [startMs, endMs] = [Math.max(span.startMs, fromMs), Math.min(span.endMs, toMs)];
    if (startMs >= endMs) continue;
    const speed = clip.speed ?? 1;
    const seenMs = (editMs: number) => clip.startMs + (editMs - fromMs) * speed;
    const same = after.find((c) => c.id === clip.id);
    for (const { clip: heir, fromMs: heirMs } of now) {
      // 나누면 뒤쪽에 새 번호가 붙는다. 하나 더 넣은 같은 장면은 원래 장면과 겹쳐서 가려낼 수 있다.
      const isBack =
        !known.has(heir.id) &&
        isSameOrigin(heir, clip) &&
        heir.still === clip.still &&
        !(same && same.startMs < heir.endMs && heir.startMs < same.endMs);
      if (heir.id !== clip.id && !isBack) continue;
      const from = Math.max(seenMs(startMs), heir.startMs);
      const to = Math.min(seenMs(endMs), heir.endMs);
      if (from >= to) continue;
      const editMs = (ms: number) => heirMs + (ms - heir.startMs) / (heir.speed ?? 1);
      parts.push({ startMs: editMs(from), endMs: editMs(to) });
    }
  }
  const [oldEnd, newEnd] = [totalMs(before), totalMs(after)];
  if (span.endMs > oldEnd) {
    const by = newEnd - oldEnd;
    parts.push({ startMs: Math.max(span.startMs, oldEnd) + by, endMs: span.endMs + by });
  }
  return parts;
}

export function removeItems(board: Board, ids: number[], isLinked = true): Board {
  const without = <T extends { id: number }>(list: T[]) => {
    const left = list.filter(({ id }) => !ids.includes(id));
    return left.length === list.length ? list : left;
  };
  const kept = merge(board, {
    over: without(board.over),
    sounds: without(board.sounds),
    effects: without(board.effects),
    texts: without(board.texts),
  });
  return putClips(kept, ids.reduce(removeClip, board.clips), isLinked);
}

/** 고른 것을 편집본의 그 시각에서 둘로 나눈다. */
export function splitItems(board: Board, ids: number[], editMs: number): Board {
  return ids.reduce((now, id) => {
    const track = trackOf(now, id);
    const backId = nextId(now);
    if (track === 'main') {
      const at = layOut(now.clips).find(({ clip }) => clip.id === id)!;
      return putClips(now, splitClip(now.clips, id, sourceMsAt(at, editMs), backId));
    }
    if (track === 'texts') {
      const texts = now.texts.flatMap((block) =>
        block.id === id && canSplit(block, editMs) ? cutText(block, editMs, backId) : [block],
      );
      return texts.length === now.texts.length ? now : { ...now, texts };
    }
    if (track === 'effects') {
      const effects = now.effects.flatMap((effect) =>
        effect.id === id && !isGradual(effect.kind) && canSplit(effect, editMs)
          ? cutSpan(effect, editMs, backId)
          : [effect],
      );
      return effects.length === now.effects.length ? now : { ...now, effects };
    }
    if (!track) return now;
    const list = now[track].flatMap((clip) => {
      const atMs = sourceMsAt({ clip, ...place(clip) }, editMs);
      if (clip.id !== id || !canSplit(clip, atMs)) return [clip];
      const [front, back] = halves(clip, atMs, backId);
      return [front, { ...back, atMs: Math.round(editMs) }];
    });
    return list.length === now[track].length ? now : { ...now, [track]: list };
  }, board);
}

/**
 * 이어진 클립에서 kept에 적은 구간만 남긴다. 시각은 클립의 시각이고, 비어 있으면 클립을 뺀다.
 * 첫 조각이 원래 번호와 전환을 갖는다. 자막에서는 빠진 구간에 한 말도 지운다.
 */
export function keepParts(board: Board, id: number, kept: Span[], isLinked = true): Board {
  const at = layOut(board.clips).find(({ clip }) => clip.id === id);
  if (!at) return board;
  const { clip } = at;
  const isWhole = kept.some((s) => s.startMs === clip.startMs && s.endMs === clip.endMs);
  if (isWhole) return board;
  const backId = nextId(board);
  const { transition, fadeInMs, fadeOutMs, ...plain } = clip;
  const pieces = kept.map((span, i) => ({
    ...plain,
    ...span,
    ...(i === 0 ? { transition, fadeInMs } : { id: backId + i - 1 }),
    ...(i === kept.length - 1 && { fadeOutMs }),
  }));
  const index = board.clips.indexOf(clip);
  const clips = board.clips.toSpliced(index, 1, ...pieces.map((piece) => filled(piece) as Clip));
  const isGone = (editMs: number) => {
    const ms = sourceMsAt(at, editMs);
    const isOn = at.fromMs <= editMs && editMs < at.toMs;
    return isOn && !kept.some((s) => s.startMs <= ms && ms < s.endMs);
  };
  const texts = isLinked ? board.texts.flatMap((t) => withoutWords(t, isGone)) : board.texts;
  return putClips({ ...board, texts }, clips, isLinked);
}

/** 값이 없는 칸을 지운다. */
const filled = (clip: object) =>
  Object.fromEntries(Object.entries(clip).filter(([, value]) => value !== undefined));

/** 낱말이 시작한 뒤 이만큼 지난 때로 그 낱말이 빠졌는지 본다 */
const INTO_WORD_MS = 80;

/** 자막에서 빠진 말을 지운다. 사람이 고쳐서 낱말 수가 달라졌으면 어느 낱말인지 알 수 없어 그대로 둔다. */
function withoutWords(block: TextBlock, isGone: (editMs: number) => boolean): TextBlock[] {
  const { beats, text } = block;
  if (!block.isCaption || beats?.length !== wordsIn(text).length) return [block];
  const lengthMs = block.endMs - block.startMs;
  const isLeft = beats.map((beat, i) => {
    const heardMs = (beats[i + 1] ?? lengthMs) - beat;
    return !isGone(block.startMs + beat + Math.min(INTO_WORD_MS, heardMs / 2));
  });
  if (isLeft.every(Boolean)) return [block];
  if (!isLeft.some(Boolean)) return [];
  const isKept = (_: unknown, i: number) => isLeft[i]!;
  const lines = text.split('\n');
  let count = 0;
  const left = lines.flatMap((line) => {
    const words = wordsIn(line).filter(() => isLeft[count++]);
    return words.length > 0 ? [words.join(' ')] : [];
  });
  return [{ ...block, text: left.join('\n'), beats: beats.filter(isKept) }];
}

const place = (clip: LaidClip) => {
  const { startMs, endMs } = spanOf(clip);
  return { fromMs: startMs, toMs: endMs };
};

function cutText({ beats: _, ...block }: TextBlock, atMs: number, backId: number): TextBlock[] {
  return cutSpan(block, atMs, backId);
}

function cutSpan<T extends Span & { id: number }>(item: T, atMs: number, backId: number): T[] {
  const cut = Math.round(atMs);
  return [
    { ...item, endMs: cut },
    { ...item, id: backId, startMs: cut },
  ];
}

/** 재생 위치의 왼쪽(start)이나 오른쪽(end)을 잘라 낸다. */
export function cutSide(
  board: Board,
  ids: number[],
  side: Edge,
  editMs: number,
  isLinked = true,
): Board {
  return ids.reduce((now, id) => {
    const span = placeOf(now, id);
    if (!span) return now;
    const clip = clipOf(now, id);
    const atMs = clip
      ? sourceMsAt({ clip, fromMs: span.startMs, toMs: span.endMs }, editMs)
      : Math.round(editMs);
    if (!canTrimTo(clip ?? span, side, atMs)) return now;
    const isInside = span.startMs <= editMs && editMs <= span.endMs;
    const byMs = editMs - (side === 'start' ? span.startMs : span.endMs);
    return isInside ? trimBy(now, id, side, byMs, () => clip ?? span, isLinked) : now;
  }, board);
}

/**
 * 시작이나 끝을 타임라인에서 byMs만큼 옮긴다. limitsOf는 그 클립이 쓸 수 있는 원본의 범위다.
 * 이어진 화면은 뒤의 것이 당겨지고, 따로 놓은 것은 옮기지 않은 쪽이 제자리에 있다.
 */
export function trimBy(
  board: Board,
  id: number,
  edge: Edge,
  byMs: number,
  limitsOf: (clip: Clip) => Span,
  isLinked = true,
): Board {
  const track = trackOf(board, id);
  const pulled = ({ startMs, endMs }: Span): Partial<Span> =>
    edge === 'end'
      ? { endMs: Math.round(Math.max(endMs + byMs, startMs + MIN_CLIP_MS)) }
      : { startMs: Math.round(Math.min(Math.max(startMs + byMs, 0), endMs - MIN_CLIP_MS)) };
  if (track === 'effects') return patchEffects(board, [id], pulled);
  if (track === 'texts') {
    return patchTexts(board, [id], (block) => {
      const to = pulled(block);
      const lateMs = block.startMs - (to.startMs ?? block.startMs);
      const beats = to.startMs !== undefined && block.beats;
      return { ...to, ...(beats && { beats: beats.map((beat) => Math.max(0, beat + lateMs)) }) };
    });
  }
  const trim = <T extends Clip>(clip: T) => {
    const from = edge === 'start' ? clip.startMs : clip.endMs;
    return trimmed(clip, edge, from + byMs * (clip.speed ?? 1), limitsOf(clip));
  };
  if (track === 'main') return putClips(board, changeClips(board.clips, [id], trim), isLinked);
  if (!track) return board;
  const list = changeClips(board[track], [id], (clip) => {
    const to = trim(clip);
    if (to.startMs === undefined) return to;
    const movedMs = Math.round((to.startMs - clip.startMs) / (clip.speed ?? 1));
    // 편집본의 처음보다 앞으로 나가면 거기서 멈춘다.
    if (clip.atMs + movedMs >= 0) return { ...to, atMs: clip.atMs + movedMs };
    return { startMs: Math.round(clip.startMs - clip.atMs * (clip.speed ?? 1)), atMs: 0 };
  });
  return merge(board, { [track]: list });
}

/** 따로 놓은 것을 편집본의 그 시각으로 옮긴다. */
export function moveItem(board: Board, id: number, toMs: number): Board {
  const atMs = Math.max(0, Math.round(toMs));
  const track = trackOf(board, id);
  const moved = ({ startMs, endMs }: Span) => ({ startMs: atMs, endMs: atMs + endMs - startMs });
  if (track === 'effects') return patchEffects(board, [id], moved);
  if (track === 'texts') return patchTexts(board, [id], moved);
  if (track !== 'over' && track !== 'sounds') return board;
  return merge(board, { [track]: changeClips(board[track], [id], () => ({ atMs })) });
}

/** 고른 클립의 모습과 소리를 고친다. 이어진 화면의 빠르기를 바꾸면 위에 얹은 것도 맞춰진다. */
export function patchClips(
  board: Board,
  ids: number[],
  to: (clip: Clip) => Partial<Look>,
  isLinked = true,
): Board {
  const laid = merge(board, {
    over: changeClips(board.over, ids, to),
    sounds: changeClips(board.sounds, ids, to),
  });
  return putClips(laid, changeClips(board.clips, ids, to), isLinked);
}

export const patchTexts = (
  board: Board,
  ids: number[],
  to: (block: TextBlock) => Partial<Omit<TextBlock, 'id'>>,
): Board => merge(board, { texts: patched(board.texts, ids, to) });

export const patchEffects = (
  board: Board,
  ids: number[],
  to: (effect: Effect) => Partial<Omit<Effect, 'id'>>,
): Board => merge(board, { effects: patched(board.effects, ids, to) });

function patched<T extends { id: number }>(list: T[], ids: number[], to: (item: T) => Partial<T>) {
  let isChanged = false;
  const next = list.map((item) => {
    if (!ids.includes(item.id)) return item;
    const changed = { ...item, ...to(item) };
    if (JSON.stringify(changed) === JSON.stringify(item)) return item;
    isChanged = true;
    return changed;
  });
  return isChanged ? next : list;
}

export const setCanvas = (board: Board, patch: Partial<Canvas>): Board => {
  const canvas = { ...board.canvas, ...patch };
  const isSame =
    canvas.ratio === board.canvas.ratio && canvas.background === board.canvas.background;
  return isSame ? board : { ...board, canvas };
};

/** 이어진 화면의 gap번째 클립 앞에 끼운다. */
export function addClips(board: Board, gap: number, added: NewClip[], isLinked = true): Board {
  const firstId = nextId(board);
  const placed = insertClips(board.clips, gap, added).map((clip, i) =>
    i >= gap && i < gap + added.length ? { ...clip, id: firstId + i - gap } : clip,
  );
  return added.length > 0 ? putClips(board, placed, isLinked) : board;
}

/** 편집본의 그 시각에 화면을 얹거나 소리를 놓는다. */
export const addLaid = (board: Board, track: Laid, clip: NewClip, atMs: number): Board => ({
  ...board,
  [track]: [
    ...board[track],
    { ...clip, id: nextId(board), atMs: Math.max(0, Math.round(atMs)) } as LaidClip,
  ],
});

export function addText(board: Board, added: NewText[]): Board {
  const firstId = nextId(board);
  const texts = added.map((block, i) => ({ ...block, id: firstId + i }));
  return added.length > 0 ? { ...board, texts: [...board.texts, ...texts] } : board;
}

/** 고른 것이 없을 때 효과를 씌우는 길이 */
const EFFECT_MS = 3_000;
/** 일부만 가린 것을 하나 더할 때, 앞의 것과 겹치지 않게 내려 놓는 만큼 */
const NEXT_AREA = 0.1;

/**
 * 효과를 씌운다. ids는 씌운 효과다.
 * 고른 것이 있으면 그것이 차지한 자리에, 없으면 재생 위치부터 씌운다.
 * 같은 자리에 같은 효과가 있으면 더 씌우지 않는다. 일부만 가려 두었으면 다른 곳을 하나 더 가린다.
 */
export function addEffects(
  board: Board,
  kind: EffectKind,
  picked: number[],
  editMs: number,
): { board: Board; ids: number[] } {
  const isOverPicked = picked.some((id) => trackOf(board, id) === 'over');
  const spares = isBackdrop(kind) && !isOverPicked && { sparesOver: true };
  let next = board;
  const ids = spansFor(board, kind, picked, editMs).map(({ startMs, endMs }) => {
    const same = next.effects.filter(
      (e) => e.kind === kind && e.startMs === startMs && e.endMs === endMs,
    );
    const whole = same.find((e) => !e.area);
    if (whole) return whole.id;
    const { amount } = infoOf(kind);
    const effect: Effect = { id: nextId(next), kind, startMs, endMs, amount, ...spares };
    if (same.length > 0) effect.area = movedArea(FIRST_AREA, 0, NEXT_AREA * same.length);
    next = { ...next, effects: [...next.effects, effect] };
    return effect.id;
  });
  return { board: next, ids };
}

/** 효과를 씌울 자리. 고른 것이 붙어 있으면 하나로 잇는다. 고른 것이 없으면 페이드는 보고 있는 장면에 맞춘다 */
function spansFor(board: Board, kind: EffectKind, picked: number[], editMs: number): Span[] {
  const lengthMs = boardMs(board);
  if (lengthMs === 0) return [];
  const sceneAt = (atMs: number): Span => {
    const placed = layOut(board.clips);
    const { fromMs, toMs } = placed.find((at) => atMs < at.toMs) ?? placed.at(-1)!;
    return { startMs: fromMs, endMs: toMs };
  };
  const chosen = picked
    .flatMap((id) => {
      const effect = board.effects.find((e) => e.id === id);
      // 페이드나 번쩍은 짧다. 그것을 골랐으면 그 아래 장면에 씌운다.
      if (effect && isGradual(effect.kind)) return sceneAt((effect.startMs + effect.endMs) / 2);
      return placeOf(board, id) ?? [];
    })
    .map((span) => ({ startMs: span.startMs, endMs: Math.min(span.endMs, lengthMs) }))
    .filter(({ startMs, endMs }) => startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs)
    .reduce<Span[]>((list, span) => {
      const last = list.at(-1);
      if (last && span.startMs <= last.endMs) last.endMs = Math.max(last.endMs, span.endMs);
      else list.push(span);
      return list;
    }, []);
  if (chosen.length > 0) return chosen.map((span) => partFor(kind, span));
  if (kind === 'fadeOut' || kind === 'fadeIn') return [partFor(kind, sceneAt(editMs))];
  const startMs = Math.max(0, Math.min(Math.round(editMs), lengthMs - EFFECT_MS));
  return [partFor(kind, { startMs, endMs: Math.min(startMs + EFFECT_MS, lengthMs) })];
}

/** 복사해 둔 것. 따로 놓은 것의 시각은 그중 가장 먼저 시작하는 것을 0으로 센다 */
export interface Copied {
  clips: NewClip[];
  over: Omit<LaidClip, 'id'>[];
  sounds: Omit<LaidClip, 'id'>[];
  effects: Omit<Effect, 'id'>[];
  texts: NewText[];
}

export function copyItems(board: Board, ids: number[]): Copied {
  const take = <T extends { id: number }>(list: T[]) =>
    list.filter((item) => ids.includes(item.id)).map(({ id: _, ...rest }) => rest);
  const [over, sounds] = [take(board.over), take(board.sounds)];
  const [effects, texts] = [take(board.effects), take(board.texts)];
  const starts = [
    ...[...over, ...sounds].map((clip) => clip.atMs),
    ...[...effects, ...texts].map((item) => item.startMs),
  ];
  const firstMs = Math.min(...starts);
  const shift = <T extends { atMs: number }>(clip: T) => ({ ...clip, atMs: clip.atMs - firstMs });
  return {
    clips: take(board.clips) as NewClip[],
    over: over.map(shift) as Copied['over'],
    sounds: sounds.map(shift) as Copied['sounds'],
    effects: effects.map((effect) => later(effect, -firstMs)),
    texts: texts.map((block) => later(block, -firstMs)),
  };
}

const later = <T extends Span>(item: T, ms: number): T => ({
  ...item,
  startMs: item.startMs + ms,
  endMs: item.endMs + ms,
});

/** 이어진 화면은 재생 위치의 클립 뒤에, 따로 놓은 것은 재생 위치에 붙인다. added는 새로 생긴 번호다 */
export function pasteItems(
  board: Board,
  copied: Copied,
  editMs: number,
  isLinked = true,
): { board: Board; added: number[] } {
  const known = new Set(all(board).map(({ id }) => id));
  const under = layOut(board.clips).findIndex(({ toMs }) => editMs < toMs);
  let next = addClips(board, under < 0 ? board.clips.length : under + 1, copied.clips, isLinked);
  next = addText(
    next,
    copied.texts.map((block) => later(block, Math.round(editMs))),
  );
  for (const effect of copied.effects) {
    const pasted = { ...later(effect, Math.round(editMs)), id: nextId(next) };
    next = { ...next, effects: [...next.effects, pasted] };
  }
  for (const track of LAID) {
    for (const clip of copied[track]) {
      next = addLaid(next, track, clip as NewClip, editMs + clip.atMs);
    }
  }
  const added = all(next).flatMap(({ id }) => (known.has(id) ? [] : [id]));
  return { board: next, added: added.sort((a, b) => a - b) };
}

/** 재생 위치의 화면을 ms만큼 멈춰서 끼운다. 이어진 화면에만 된다. */
export function freeze(board: Board, id: number, editMs: number, ms: number): Board {
  const at = layOut(board.clips).find(({ clip }) => clip.id === id);
  if (!at || at.clip.still !== undefined) return board;
  const atMs = Math.min(Math.max(sourceMsAt(at, editMs), at.clip.startMs), at.clip.endMs);
  const split = splitItems(board, [id], editMs);
  const isSplit = split !== board;
  const index = board.clips.findIndex((c) => c.id === id);
  const { framing, panes, tone, chat } = at.clip;
  const { id: _, startMs: __, endMs: ___, ...origin } = originOf(at.clip);
  const held = {
    ...origin,
    framing,
    ...(panes && { panes }),
    ...(tone && { tone }),
    ...(chat && { chat }),
    // 끝은 클립에 들어가지 않는다. 끝에서 멈추면 바로 앞의 화면이다.
    still: Math.min(atMs, at.clip.endMs - LAST_FRAME_MS),
    startMs: STILL_FROM_MS,
    endMs: STILL_FROM_MS + ms,
  } as NewClip;
  const isAtStart = !isSplit && atMs - at.clip.startMs < at.clip.endMs - atMs;
  return addClips(split, isAtStart ? index : index + 1, [held]);
}
const LAST_FRAME_MS = 40;

/** 어디서 온 클립인지만 남긴다. */
const originOf = (clip: Clip) =>
  clip.kind === 'scene'
    ? { ...bare(clip), kind: clip.kind, broadcastId: clip.broadcastId }
    : clip.kind === 'meme'
      ? { ...bare(clip), kind: clip.kind, memeId: clip.memeId }
      : { ...bare(clip), kind: clip.kind, fileId: clip.fileId };
const bare = ({ id, startMs, endMs }: Clip) => ({ id, startMs, endMs });

/** 소리만 떼어 같은 자리에 따로 놓는다. 원래 클립은 조용해진다. */
export function detachSound(board: Board, id: number): Board {
  const clip = clipOf(board, id);
  const span = placeOf(board, id);
  if (!clip || !span || clip.still !== undefined || clip.volume === 0) return board;
  if (trackOf(board, id) === 'sounds') return board;
  const { speed, volume, fadeInMs, fadeOutMs, bleeps, framing } = clip;
  const { id: _, ...origin } = originOf(clip);
  const sound = { ...origin, framing, speed, volume, fadeInMs, fadeOutMs, bleeps };
  const plain = Object.fromEntries(Object.entries(sound).filter(([, v]) => v !== undefined));
  const quiet = patchClips(board, [id], () => ({ volume: 0 }));
  return addLaid(quiet, 'sounds', plain as unknown as NewClip, span.startMs);
}

/** 얹은 화면의 처음 크기와 자리 */
export const OVER_FRAMING = { fit: 'whole', x: 0.5, y: 0.12, zoom: 0.8 } as const;

/** 이어진 화면에서 빼서 편집본의 그 시각에 얹는다. */
export function liftClip(board: Board, id: number, atMs: number, isLinked = true): Board {
  const clip = board.clips.find((c) => c.id === id);
  if (!clip) return board;
  // 이어진 화면에만 쓰는 것은 두고 온다.
  const { transition: _, panes: __, chat: ___, ...rest } = clip;
  const left = removeItems(board, [id], isLinked);
  const laid = { ...rest, framing: OVER_FRAMING, atMs: Math.max(0, Math.round(atMs)) } as LaidClip;
  return { ...left, over: [...left.over, laid] };
}

/** 얹은 화면을 이어진 화면의 gap번째 클립 앞에 끼운다. */
export function settleClip(board: Board, id: number, gap: number, isLinked = true): Board {
  const laid = board.over.find((c) => c.id === id);
  if (!laid) return board;
  const { atMs: _, ...clip } = laid;
  const left = removeItems(board, [id]);
  const framing = { fit: 'fill', x: 0.5 } as const;
  return putClips(left, left.clips.toSpliced(gap, 0, { ...clip, framing } as Clip), isLinked);
}

interface Kept {
  memes: { id: number }[];
  files: { id: number }[];
}
const isGone = (clip: NewClip, { memes, files }: Kept) =>
  (clip.kind === 'meme' && !memes.some((m) => m.id === clip.memeId)) ||
  (clip.kind === 'file' && !files.some((f) => f.id === clip.fileId));

/** 복사해 둔 것에서 그 뒤에 지운 짤과 파일을 뺀다. */
export const keepCopied = (copied: Copied, kept: Kept): Copied => ({
  ...copied,
  clips: copied.clips.filter((c) => !isGone(c, kept)),
  over: copied.over.filter((c) => !isGone(c as NewClip, kept)),
  sounds: copied.sounds.filter((c) => !isGone(c as NewClip, kept)),
});

/** 보관함에 남아 있는 짤과 파일만 남긴다. */
export function keepMaterials(board: Board, kept: Kept): Board {
  const gone = [...board.clips, ...board.over, ...board.sounds].filter((c) => isGone(c, kept));
  return removeItems(
    board,
    gone.map((c) => c.id),
  );
}

/** 편집본의 길이. 이어진 화면이 끝나면 끝난다 */
export const boardMs = ({ clips }: Board) => totalMs(clips);

/** 자석이 붙는 곳: 클립과 효과, 글자의 시작과 끝, 편집본의 처음 */
export const edgesOf = (board: Board, except: number[] = []): number[] => {
  const spans = [
    ...layOut(board.clips).map(({ clip, fromMs, toMs }) => ({
      id: clip.id,
      startMs: fromMs,
      endMs: toMs,
    })),
    ...[...board.over, ...board.sounds].map((c) => ({ id: c.id, ...spanOf(c) })),
    ...board.effects,
    ...board.texts,
  ].filter(({ id }) => !except.includes(id));
  return [...new Set([0, ...spans.flatMap(({ startMs, endMs }) => [startMs, endMs])])];
};

/** 사람이 글을 고친다. 자막이면 AI가 바꾸지 못하게 표시해 둔다 */
export const retypeText = (board: Board, id: number, text: string): Board =>
  patchTexts(board, [id], ({ isCaption }) => ({ text, ...(isCaption && { byHand: true }) }));
