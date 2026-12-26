import { coverWords, joinSpans } from './bleep';
import { keepParts, patchClips } from './board';
import { MIN_CLIP_MS, type Board, type Clip } from './edit';
import type { MemeCard } from './meme';
import { heardIn, wordsHeard } from './said';
import { layOut, sourceMsAt, type PlacedClip } from './timeline';
import type { Word } from './transcript';
import type { Span } from './types';

// 편집본에서 한 말을 글로 펼쳐 놓고, 글을 지워 영상을 자른다. 기준값은 모두 임시다.

/** 쉬는 곳을 잘라도 말 앞뒤로 남기는 길이. 낱말의 시각이 조금 어긋나도 말이 잘리지 않는다 */
const KEEP_MS = 100;
/** 말하는 소리의 절반이 넘으면 크다고 본다 */
const LOUD = 0.5;
/** 쉬는 곳에서 이만큼은 조용해야 조용한 곳이다 */
const QUIET_SHARE = 0.9;
/** 받아쓴 시각보다 말이 길게 이어질 때 어디까지 따라가 볼지 */
const LATE_MS = 600;
const EARLY_MS = 1_000;
/** 말하는 중에도 소리가 이만큼은 끊긴다 */
const DIP_MS = 100;
const EACH_MS = 10;

/** 말을 한 낱말(word), 쉬는 곳(gap), 말을 적을 수 없는 클립이나 그 일부 */
export type ScriptKind = 'word' | 'gap' | 'silent' | 'waiting' | 'muted' | 'still' | 'file';

/** 대본의 한 조각. 시각은 편집본의 시각이다 */
export interface ScriptItem extends Span {
  kind: ScriptKind;
  /** 낱말이면 한 말 */
  text?: string;
  /** 쉬는 곳에서 웃음이나 게임 소리처럼 큰 소리가 나는지 */
  isLoud?: boolean;
  /** 낱말을 삐 소리로 덮었는지 */
  isBleeped?: boolean;
  /** 이 조각을 남길 때 여기서부터 남긴다 */
  fromMs: number;
}

/** 클립 하나의 대본 */
export interface ScriptPart extends Span {
  clipId: number;
  items: ScriptItem[];
}

/** 방송마다 받아쓴 말. 시각은 방송의 시각이고, untilMs까지 받아썼다 */
export type Speeches = Record<number, { words: Word[]; untilMs: number }>;

interface From {
  speeches: Speeches;
  memes: MemeCard[];
  /** 클립의 그 시각에 나는 소리의 크기. 아직 모르면 undefined */
  loudAt?: (clip: Clip, atMs: number) => number | undefined;
}

/** 이어진 화면에서 한 말을 클립마다 펼쳐 놓는다. gapMs보다 오래 쉬면 쉬는 곳으로 적는다. */
export const scriptOf = ({ clips }: Pick<Board, 'clips'>, from: From, gapMs = 500): ScriptPart[] =>
  layOut(clips).map((placed) => ({
    clipId: placed.clip.id,
    startMs: placed.fromMs,
    endMs: placed.toMs,
    items: itemsIn(placed, from, gapMs),
  }));

function itemsIn(placed: PlacedClip, { speeches, memes, loudAt }: From, gapMs: number) {
  const { clip, fromMs, toMs } = placed;
  const whole = (kind: ScriptKind): ScriptItem[] => [
    { kind, startMs: fromMs, endMs: toMs, fromMs },
  ];
  if (clip.still !== undefined) return whole('still');
  if (clip.kind === 'file') return whole('file');
  if (clip.volume === 0) return whole('muted');
  const heard = heardIn(clip, memes);
  const speech = heard && speeches[heard.broadcastId];
  if (!heard || !speech) return whole('waiting');
  const words = wordsHeard(placed, heard, speech.words);
  /** 여기까지 받아썼다 */
  const heardMs = Math.round(fromMs + (speech.untilMs - heard.startMs) / (clip.speed ?? 1));
  const untilMs = Math.min(Math.max(heardMs, words.at(-1)?.endMs ?? fromMs), toMs);
  if (words.length === 0) return whole(untilMs < toMs ? 'waiting' : 'silent');

  const loudness = (ms: number) => loudAt?.(clip, sourceMsAt(placed, ms)) ?? 0;
  const said = words.flatMap((w) => samples(w, loudness)).sort((a, b) => a - b);
  const loud = (said[said.length >> 1] ?? 0) * LOUD || Infinity;
  /** 말이 끝난 뒤나 시작하기 전에 소리가 어디까지 이어지는지 */
  const reach = (ms: number, direction: 1 | -1, limitMs: number) => {
    let length = 0;
    for (let past = 0; past < limitMs && past - length <= DIP_MS; past += EACH_MS) {
      const at = direction > 0 ? ms + past : ms - past - EACH_MS;
      if (loudness(at) >= loud) length = past + EACH_MS;
    }
    return ms + direction * length;
  };
  /** 쉬는 곳. 앞뒤로 말이 있으면 말에서 조금 떨어뜨린다 */
  const rest = (before: Word | undefined, after: Word | undefined): ScriptItem[] => {
    const startMs = before ? reach(before.endMs, 1, LATE_MS) + KEEP_MS : fromMs;
    const endMs = after ? reach(after.startMs, -1, EARLY_MS) - KEEP_MS : untilMs;
    if (endMs - startMs < gapMs) return [];
    const heardHere = samples({ startMs, endMs }, loudness).sort((a, b) => a - b);
    const isLoud = (heardHere[Math.floor(heardHere.length * QUIET_SHARE)] ?? 0) >= loud;
    return [{ kind: 'gap', startMs, endMs, fromMs: startMs, isLoud }];
  };

  const items = words.flatMap((word, i): ScriptItem[] => {
    const before = words[i - 1];
    const earlyMs = reach(word.startMs, -1, EARLY_MS) - KEEP_MS;
    const keepMs = Math.min(Math.max(earlyMs, before?.endMs ?? fromMs), word.startMs);
    return [...rest(before, word), { kind: 'word', ...word, fromMs: keepMs }];
  });
  const waiting = whole('waiting').map((one) => ({ ...one, startMs: untilMs, fromMs: untilMs }));
  return [...items, ...rest(words.at(-1), undefined), ...(untilMs < toMs ? waiting : [])];
}

const samples = ({ startMs, endMs }: Span, loudness: (ms: number) => number) =>
  Array.from({ length: Math.max(0, Math.floor((endMs - startMs) / EACH_MS)) }, (_, i) =>
    loudness(startMs + i * EACH_MS),
  );

/** 대본에서 고른 조각을 편집본에서 잘라 낸다. parts는 그 편집본의 대본이다. */
export function cutScript(
  board: Board,
  parts: ScriptPart[],
  chosen: ReadonlySet<ScriptItem>,
  isLinked = true,
): Board {
  const placed = new Map(layOut(board.clips).map((at) => [at.clip.id, at]));
  // 클립 하나씩 자른다. 같은 장면을 두 번 넣었어도 새 조각이 어느 것에서 나왔는지 헷갈리지 않는다.
  return parts.reduce((now, part) => {
    const at = placed.get(part.clipId);
    if (!at || !part.items.some((item) => chosen.has(item))) return now;
    const left = leftIn(part, chosen).map((span) => ({
      startMs: span.startMs === part.startMs ? at.clip.startMs : sourceMsAt(at, span.startMs),
      endMs: span.endMs === part.endMs ? at.clip.endMs : sourceMsAt(at, span.endMs),
    }));
    return keepParts(now, part.clipId, joinSpans(widened(left, at.clip)), isLinked);
  }, board);
}

/** 대본에서 고른 낱말을 삐 소리로 덮거나 푼다. parts는 그 편집본의 대본이다. */
export function bleepScript(
  board: Board,
  parts: ScriptPart[],
  chosen: ReadonlySet<ScriptItem>,
  isOn: boolean,
): Board {
  const placed = new Map(layOut(board.clips).map((at) => [at.clip.id, at]));
  /** 이번에 덮거나 풀 낱말인지 */
  const isTurned = (item: ScriptItem) =>
    item.kind === 'word' && chosen.has(item) && !item.isBleeped === isOn;
  const covered = new Map<number, Span[] | undefined>();
  for (const { clipId, items } of parts) {
    const at = placed.get(clipId);
    if (!at || !items.some(isTurned)) continue;
    const words = items
      .filter((item) => (isTurned(item) ? isOn : item.isBleeped))
      .map(({ startMs, endMs }) => ({
        startMs: sourceMsAt(at, startMs),
        endMs: sourceMsAt(at, endMs),
      }));
    covered.set(clipId, coverWords(at.clip, words));
  }
  return patchClips(board, [...covered.keys()], ({ id }) => ({ bleeps: covered.get(id) }));
}

/** 처음 잘라 낸 자리. 자른 뒤에도 그 앞은 그대로라서 여기부터 틀어 보면 된다 */
export function firstCutMs(parts: ScriptPart[], chosen: ReadonlySet<ScriptItem>): number {
  for (const { items, startMs } of parts) {
    const index = items.findIndex((item) => chosen.has(item));
    if (index >= 0) return index === 0 ? startMs : items[index]!.fromMs;
  }
  return 0;
}

/** 고른 것을 빼고 남는 자리. 말도 쉬는 곳도 아닌 자투리는 옆의 말과 함께 빠진다. */
function leftIn({ items, startMs, endMs }: ScriptPart, chosen: ReadonlySet<ScriptItem>): Span[] {
  const left: Span[] = [];
  let from: number | null = null;
  items.forEach((item, i) => {
    const isLeft = !chosen.has(item);
    if (isLeft) from ??= i === 0 ? startMs : item.fromMs;
    else if (from !== null) {
      left.push({ startMs: from, endMs: item.fromMs });
      from = null;
    }
  });
  if (from !== null) left.push({ startMs: from, endMs });
  return left;
}

/** 클립이 되기에 너무 짧은 조각은 앞뒤로 늘린다. */
const widened = (spans: Span[], clip: Clip): Span[] => {
  const least = MIN_CLIP_MS * (clip.speed ?? 1);
  return spans.map((span) => {
    const lackMs = least - (span.endMs - span.startMs);
    if (lackMs <= 0) return span;
    const wanted = Math.round(span.startMs - lackMs / 2);
    const startMs = Math.min(Math.max(wanted, clip.startMs), clip.endMs - least);
    return { startMs, endMs: startMs + least };
  });
};
