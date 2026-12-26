import {
  fail,
  readEdit,
  sec,
  StepError,
  toMs,
  wordsBetween,
  wordsOn,
  type AiState,
} from './ai-look';
import { joinSpans } from './bleep';
import {
  addClips,
  addEffects,
  addLaid,
  addText,
  boardMs,
  clipOf,
  idsOn,
  keepParts,
  OVER_FRAMING,
  patchClips,
  patchEffects,
  patchTexts,
  placeOf,
  putClips,
  removeItems,
  setCanvas,
  trackOf,
} from './board';
import { captionsFor } from './captions';
import { showChat } from './chat-overlay';
import {
  CENTER,
  fileClip,
  layoutLike,
  memeClip,
  moveClip,
  type Board,
  type Canvas,
  type Clip,
  type NewClip,
} from './edit';
import { EFFECTS, partFor, type EffectKind } from './effect';
import { splitPanes, SPLITS, type Split } from './panes';
import { cutScript, scriptOf } from './script';
import { MOTIONS, RATIOS, sizeOf, TRANSITIONS, type Motion, type TransitionKind } from './stage';
import { TEXT_LOOKS } from './text';
import { layOut, type PlacedClip } from './timeline';
import { FILTERS, type FilterName } from './tone';
import type { Word } from './transcript';
import type { Span } from './types';

// 언어 모델이 시킨 일을 앱의 편집 기능으로 한다. 어떤 모델이 무엇을 적어 보낼지 모르니 값을 모두 확인하고 쓴다.

type Ratio = Canvas['ratio'];

export const STEP_NAMES = [
  'put',
  'keep',
  'cut',
  'pauses',
  'move',
  'remove',
  'set',
  'text',
  'captions',
  'rewrite',
  'effect',
  'over',
  'sound',
  'chat',
  'canvas',
] as const;

const NUMBERS = ['from', 'to', 'at', 'longer', 'speed', 'volume', 'amount'] as const;
const IDS = ['clip', 'toClip', 'id', 'after'] as const;
const ID_LISTS = ['clips', 'ids'] as const;
const FLAGS = ['highlight', 'on', 'again', 'asked'] as const;
const keysOf = (list: readonly (readonly [string, string])[]) => list.map(([key]) => key);
/** 정해진 말 가운데 하나를 적는 것 */
export const WORDS = {
  layout: ['fill', 'whole', ...keysOf(SPLITS)],
  motion: [...keysOf(MOTIONS), 'none'],
  filter: [...FILTERS.map((f) => f.name), 'none'],
  enter: [...keysOf(TRANSITIONS), 'none'],
  style: TEXT_LOOKS.map((l) => l.name),
  place: ['top', 'middle', 'bottom'],
  entrance: ['fade', 'pop', 'rise'],
  kind: EFFECTS.map((e) => e.kind as string),
  ratio: keysOf(RATIOS),
};

type Fields<K extends readonly string[], T> = { [key in K[number]]?: T };
type Step = {
  do: (typeof STEP_NAMES)[number];
  source?: string;
  text?: string;
  spans?: [number, number][];
} & Fields<typeof NUMBERS, number> &
  Fields<typeof IDS, number> &
  Fields<typeof ID_LISTS, number[]> &
  Fields<typeof FLAGS, boolean> & { [key in keyof typeof WORDS]?: string };

/** 적어 보낸 할 일의 값을 확인한다. 쓰지 않는 값은 버린다. */
function checkedStep(given: unknown): Step {
  if (typeof given !== 'object' || given === null) return fail('할 일은 {do: ...} 모양이어야 한다');
  const raw = given as Record<string, unknown>;
  if (!STEP_NAMES.some((name) => name === raw.do)) return fail(`${raw.do}라는 일은 없다`);
  const step: Record<string, unknown> = { do: raw.do };
  const number = (key: string, value: unknown) => {
    const text = typeof value === 'string' ? value.replace('#', '').trim() : value;
    const made = typeof text === 'string' && text !== '' ? Number(text) : text;
    return typeof made === 'number' && Number.isFinite(made)
      ? made
      : fail(`${key}에는 숫자를 적어야 한다`);
  };
  const list = (key: string, value: unknown) =>
    Array.isArray(value) ? value : fail(`${key}에는 목록을 적어야 한다`);
  const read = (keys: readonly string[], to: (key: string, value: unknown) => unknown) => {
    for (const key of keys)
      if (raw[key] !== undefined && raw[key] !== null) step[key] = to(key, raw[key]);
  };
  read([...NUMBERS, ...IDS], number);
  read(ID_LISTS, (key, value) => list(key, value).map((one) => number(key, one)));
  read(FLAGS, (_, value) => value === true || value === 'true');
  read(['source', 'text'], (key, value) =>
    typeof value === 'string' ? value : fail(`${key}에는 글을 적어야 한다`),
  );
  read(['spans'], (key, value) =>
    list(key, value).map((span) => {
      const [from, to] = list(key, span);
      return [number(key, from), number(key, to)];
    }),
  );
  read(Object.keys(WORDS), (key, value) => {
    const words = WORDS[key as keyof typeof WORDS];
    return words.includes(value as string)
      ? value
      : fail(`${key}는 ${words.join(', ')} 가운데 하나다`);
  });
  return step as Step;
}

/** 사람이 고친 자막은 사람이 부탁했을 때만 건드린다 */
function guard(board: Board, id: number, step: Step) {
  if (!board.texts.find((t) => t.id === id)?.byHand || step.asked) return;
  fail(
    `#${id}는 사람이 고친 자막이라 그대로 두었다. 받아쓴 말과 달라도 사람이 고친 글이 맞다. 사람이 이 자막을 바꾸거나 빼 달라고 부탁했을 때만 asked: true로 할 수 있다`,
  );
}

/** 자막이 이미 있는 말인지. 앞 자막의 끝이 조금 걸친 것은 있는 것으로 보지 않는다 */
const isCovered = (t: Span, by: Span[]) =>
  by.reduce(
    (ms, k) => ms + Math.max(0, Math.min(k.endMs, t.endMs) - Math.max(k.startMs, t.startMs)),
    0,
  ) >
  (t.endMs - t.startMs) / 2;

/** 말 중간을 자르지 않게, 낱말 안이면 가까운 낱말 끝으로 옮기고 조금 띄운다 */
const KEEP_MS = 100;
function tidyEdge(words: Word[], ms: number, side: 'start' | 'end', limit: Span): number {
  const inside = words.find((w) => w.startMs < ms && ms < w.endMs);
  const near = inside && (ms - inside.startMs < inside.endMs - ms ? inside.startMs : inside.endMs);
  const at = near ?? ms;
  const before = words.findLast((w) => w.endMs <= at)?.endMs ?? -Infinity;
  const after = words.find((w) => w.startMs >= at)?.startMs ?? Infinity;
  // 낱말에 딱 붙은 곳에서는 조금 띄운다. 옆의 낱말까지 들어가지는 않는다.
  const moved =
    side === 'start'
      ? after - at < KEEP_MS
        ? Math.max(after - KEEP_MS, before)
        : at
      : at - before < KEEP_MS
        ? Math.min(before + KEEP_MS, after)
        : at;
  return Math.round(Math.min(Math.max(moved, limit.startMs), limit.endMs));
}
const tidySpan = (words: Word[], from: number, to: number, limit: Span): Span => ({
  startMs: tidyEdge(words, from, 'start', limit),
  endMs: tidyEdge(words, to, 'end', limit),
});

const placedClip = (board: Board, id: unknown): PlacedClip =>
  layOut(board.clips).find(({ clip }) => clip.id === id) ?? fail(`이어진 화면에 #${id}가 없다`);

/** 클립의 원본 시각을 편집본의 자리로 옮긴다. 적지 않으면 클립 전체다 */
function spanOn(board: Board, step: Step): Span {
  if (step.clip === undefined) {
    const startMs = Math.max(0, toMs(step.from ?? 0));
    const endMs = Math.min(boardMs(board), toMs(step.to ?? boardMs(board) / 1_000));
    return startMs < endMs ? { startMs, endMs } : fail('시작이 끝보다 늦다');
  }
  const first = placedClip(board, step.clip);
  const last = step.toClip === undefined ? first : placedClip(board, step.toClip);
  const on = ({ clip, fromMs, toMs: end }: PlacedClip, seconds: unknown, other: number) => {
    if (seconds === undefined) return other;
    const ms = fromMs + (toMs(seconds as number) - clip.startMs) / (clip.speed ?? 1);
    if (ms < fromMs - 50 || ms > end + 50)
      fail(
        `#${clip.id}는 원본의 ${sec(clip.startMs)}–${sec(clip.endMs)}초만 담고 있다. ${seconds}초는 없다`,
      );
    return Math.round(Math.min(Math.max(ms, fromMs), end));
  };
  const span = { startMs: on(first, step.from, first.fromMs), endMs: on(last, step.to, last.toMs) };
  return span.startMs < span.endMs ? span : fail('시작이 끝보다 늦다');
}

function material(state: AiState, step: Step): { clip: NewClip; isSound: boolean } {
  const [kind, id] = String(step.source ?? '').split(':');
  const { view } = state;
  const cut = (clip: NewClip, words: Word[], limit: Span): NewClip => {
    const from = step.from === undefined ? clip.startMs : toMs(step.from);
    const to = step.to === undefined ? clip.endMs : toMs(step.to);
    if (from >= to) fail('시작이 끝보다 늦다');
    if (to <= limit.startMs || limit.endMs <= from)
      fail(`${step.source}는 ${sec(limit.startMs)}–${sec(limit.endMs)}초다`);
    return { ...clip, ...tidySpan(words, from, to, limit) };
  };
  if (kind === 'scene' || kind === 'broadcast') {
    const b =
      kind === 'scene'
        ? view.broadcasts.find((one) => one.scenes.some((s) => s.id === Number(id)))
        : view.broadcasts.find((one) => one.id === Number(id));
    if (!b) return fail(`${step.source}는 없다`);
    const whole = { startMs: 0, endMs: b.durationMs };
    const scene = kind === 'scene' ? b.scenes.find((s) => s.id === Number(id))! : whole;
    if (kind === 'broadcast' && (step.from === undefined || step.to === undefined))
      fail('broadcast는 from과 to를 적어야 한다');
    const clip: NewClip = {
      kind: 'scene',
      broadcastId: b.id,
      startMs: scene.startMs,
      endMs: scene.endMs,
      framing: CENTER,
    };
    return { clip: cut(clip, wordsBetween(state, b.id, whole), whole), isSound: false };
  }
  if (kind === 'meme') {
    const m = view.memes.find((one) => one.id === Number(id)) ?? fail(`${step.source}는 없다`);
    const limit = { startMs: 0, endMs: m.endMs - m.startMs };
    const words = wordsBetween(state, m.broadcastId, m).map((w) => ({
      ...w,
      startMs: w.startMs - m.startMs,
      endMs: w.endMs - m.startMs,
    }));
    return { clip: cut(memeClip(m), words, limit), isSound: false };
  }
  if (kind === 'file') {
    const f = view.files.find((one) => one.id === Number(id)) ?? fail(`${step.source}는 없다`);
    const clip = fileClip(f);
    return {
      clip: f.kind === 'image' ? clip : cut(clip, [], { startMs: 0, endMs: f.durationMs }),
      isSound: f.kind === 'sound',
    };
  }
  return fail(`source는 scene:번호, broadcast:번호, meme:번호, file:번호 가운데 하나다`);
}

const gapOf = (board: Board, after: unknown) => {
  if (after === undefined) return board.clips.length;
  if (after === 0) return 0;
  const i = board.clips.findIndex((c) => c.id === after);
  return i < 0 ? fail(`이어진 화면에 #${after}가 없다`) : i + 1;
};
const chosenClips = (board: Board, ids: unknown): number[] => {
  const list = ids === undefined ? board.clips.map((c) => c.id) : (ids as number[]);
  for (const id of list) if (!clipOf(board, id)) fail(`#${id}는 클립이 아니다`);
  return list;
};
const PLACES: Record<string, number> = { top: 0.14, middle: 0.5, bottom: 0.74 };
const pictureOf = (state: AiState, clip: Clip) => {
  const source =
    clip.kind === 'scene'
      ? state.view.broadcasts.find((b) => b.id === clip.broadcastId)?.source
      : undefined;
  const s = source as { width?: number; height?: number } | undefined;
  return { width: s?.width || 1280, height: s?.height || 720 };
};

export function applyStep(board: Board, step: Step, state: AiState): Board {
  switch (step.do) {
    case 'put': {
      const { clip, isSound } = material(state, step);
      if (isSound) fail('소리 파일은 sound로 깐다');
      return addClips(board, gapOf(board, step.after), [
        { ...clip, ...layoutLike(board.clips, clip) },
      ]);
    }
    case 'keep':
    case 'cut': {
      const at = placedClip(board, step.clip);
      const { clip } = at;
      if (clip.still !== undefined) fail('멈춘 화면은 자를 수 없다');
      const words = wordsOn(at, state);
      const spans = step.spans ?? [
        [step.from ?? clip.startMs / 1000, step.to ?? clip.endMs / 1000],
      ];
      const wanted = spans
        .map(([a, b]) => {
          if (!(a < b)) fail(`[${a}, ${b}]는 시작이 끝보다 늦다`);
          if (toMs(b) <= clip.startMs || clip.endMs <= toMs(a))
            fail(`#${clip.id}는 원본의 ${sec(clip.startMs)}–${sec(clip.endMs)}초만 담고 있다`);
          return { startMs: toMs(a), endMs: toMs(b) };
        })
        .sort((x, y) => x.startMs - y.startMs);
      const kept =
        step.do === 'keep'
          ? wanted
          : wanted.reduce<Span[]>(
              (left, out) =>
                left.flatMap((s) => [
                  ...(out.startMs > s.startMs
                    ? [{ startMs: s.startMs, endMs: Math.min(s.endMs, out.startMs) }]
                    : []),
                  ...(out.endMs < s.endMs
                    ? [{ startMs: Math.max(s.startMs, out.endMs), endMs: s.endMs }]
                    : []),
                ]),
              [{ startMs: clip.startMs, endMs: clip.endMs }],
            );
      const limit = { startMs: clip.startMs, endMs: clip.endMs };
      const tidy = joinSpans(
        kept
          .map((s) => tidySpan(words, s.startMs, s.endMs, limit))
          .filter((s) => s.endMs - s.startMs >= 200 * (clip.speed ?? 1)),
      );
      if (!tidy.length) fail('남는 곳이 없다. 클립을 빼려면 remove를 쓴다');
      return keepParts(board, clip.id, tidy);
    }
    case 'pauses': {
      const longer = Math.max(0.3, step.longer ?? 0.8);
      const only = step.clips;
      const parts = scriptOf(
        board,
        { speeches: state.speeches, memes: state.view.memes },
        toMs(longer),
      );
      const chosen = new Set(
        parts
          .filter((p) => !only || only.includes(p.clipId))
          .flatMap((p) => p.items.filter((i) => i.kind === 'gap')),
      );
      return chosen.size ? cutScript(board, parts, chosen) : board;
    }
    case 'move': {
      placedClip(board, step.clip);
      return putClips(board, moveClip(board.clips, step.clip!, gapOf(board, step.after ?? 0)));
    }
    case 'remove': {
      const ids = step.ids ?? fail('ids를 적어야 한다');
      for (const id of ids) {
        if (!trackOf(board, id)) fail(`#${id}가 없다`);
        guard(board, id, step);
      }
      return removeItems(board, ids);
    }
    case 'set': {
      const ids = chosenClips(board, step.clips);
      const stage = sizeOf(board.canvas, 1_080);
      return patchClips(board, ids, (clip) => ({
        ...(step.layout === 'fill' && { panes: undefined, framing: CENTER }),
        ...(step.layout === 'whole' && {
          panes: undefined,
          framing: { fit: 'whole' as const, x: 0.5 },
        }),
        ...(SPLITS.some(([k]) => k === step.layout) &&
          clip.kind === 'scene' && {
            panes: splitPanes(step.layout as Split, pictureOf(state, clip), stage, clip.panes),
          }),
        ...(step.speed !== undefined && { speed: Math.min(Math.max(step.speed, 0.5), 4) }),
        ...(step.volume !== undefined && { volume: Math.min(Math.max(step.volume, 0), 3) }),
        ...(step.motion !== undefined && {
          motion: step.motion === 'none' ? undefined : (step.motion as Motion),
        }),
        ...(step.filter !== undefined && {
          tone: step.filter === 'none' ? undefined : { filter: step.filter as FilterName },
        }),
        ...(step.enter !== undefined && {
          transition:
            step.enter === 'none' ? undefined : { kind: step.enter as TransitionKind, ms: 400 },
        }),
      }));
    }
    case 'text': {
      const span = spanOn(board, step);
      if (!step.text) fail('text를 적어야 한다');
      if (span.endMs - span.startMs < 200) fail('글자가 보이는 시간이 너무 짧다');
      const look = TEXT_LOOKS.find((l) => l.name === step.style) ?? TEXT_LOOKS[0]!;
      return addText(board, [
        {
          text: String(step.text),
          ...span,
          style: { ...look.style, ...(step.entrance ? { entrance: step.entrance as 'pop' } : {}) },
          x: 0.5,
          y: PLACES[String(step.place ?? 'top')] ?? 0.14,
        },
      ]);
    }
    case 'captions': {
      // 다시 깔라고 하지 않으면 자막이 없는 말에만 붙인다. 다시 깔아도 사람이 고친 자막은 남긴다.
      const old = board.texts.filter((t) => t.isCaption);
      const bare = step.again
        ? removeItems(
            board,
            old.filter((t) => !t.byHand).map((t) => t.id),
          )
        : board;
      const known = step.again ? old.filter((t) => t.byHand) : old;
      const made = captionsFor(bare, (id) => state.speeches[id]?.words ?? [], state.view.memes)
        .filter((t) => !isCovered(t, known))
        .map((t) => {
          // 옆 자막과 겹치지 않게 겹친 만큼만 줄인다.
          const startMs = Math.max(
            t.startMs,
            ...known
              .filter((k) => k.startMs <= t.startMs && t.startMs < k.endMs)
              .map((k) => k.endMs),
          );
          const endMs = Math.min(
            t.endMs,
            ...known
              .filter((k) => startMs < k.startMs && k.startMs < t.endMs)
              .map((k) => k.startMs),
          );
          return {
            ...t,
            startMs,
            endMs,
            beats: t.beats?.map((ms) => Math.max(0, ms - (startMs - t.startMs))),
          };
        });
      const look = TEXT_LOOKS.find((l) => l.name === step.style);
      return addText(
        bare,
        made.map((t) => ({
          ...t,
          style: {
            ...(look ? { ...look.style, size: Math.min(look.style.size, 84) } : t.style),
            ...(step.highlight ? { highlight: '#ffe14d' } : {}),
          },
        })),
      );
    }
    case 'rewrite': {
      const { id } =
        board.texts.find((t) => t.id === step.id) ?? fail(`#${step.id}는 글자가 아니다`);
      if (!step.text) fail('text를 적어야 한다');
      guard(board, id, step);
      return patchTexts(board, [id], () => ({ text: step.text! }));
    }
    case 'effect': {
      const kind = step.kind as EffectKind;
      if (!kind) fail('kind를 적어야 한다');
      const whole = spanOn(board, step);
      const isLoose =
        step.toClip === undefined && (step.from === undefined || step.to === undefined);
      const span = isLoose ? partFor(kind, whole) : whole;
      const made = addEffects(board, kind, [], span.startMs);
      return patchEffects(made.board, made.ids, () => ({
        ...span,
        ...(step.amount !== undefined && { amount: Math.min(Math.max(step.amount, 0.05), 1) }),
      }));
    }
    case 'over':
    case 'sound': {
      const { clip, isSound } = material(state, step);
      if (step.do === 'over' && isSound) fail('소리 파일은 sound로 깐다');
      const at = spanOn(board, { do: step.do, clip: step.clip, from: step.at }).startMs;
      const laid = step.do === 'over' ? { ...clip, framing: OVER_FRAMING } : clip;
      const next = addLaid(board, step.do === 'over' ? 'over' : 'sounds', laid as NewClip, at);
      return step.volume === undefined
        ? next
        : patchClips(next, [Math.max(...idsOn(next))], () => ({
            volume: Math.min(Math.max(step.volume!, 0), 3),
          }));
    }
    case 'chat':
      return showChat(board, chosenClips(board, step.clips), step.on !== false);
    case 'canvas':
      return setCanvas(board, { ratio: (step.ratio as Ratio) ?? fail('ratio를 적어야 한다') });
  }
}

/** 고친 뒤에 앱이 스스로 살펴본 것 */
export function warnings(board: Board, state: AiState): string[] {
  const out: string[] = [];
  const total = boardMs(board);
  for (const part of scriptOf(
    board,
    { speeches: state.speeches, memes: state.view.memes },
    1_500,
  )) {
    for (const gap of part.items.filter((i) => i.kind === 'gap'))
      out.push(`#${part.clipId}의 편집본 ${sec(gap.startMs)}–${sec(gap.endMs)}초에 말이 없다`);
  }
  const captions = board.texts.filter((t) => t.isCaption);
  const said = captionsFor(board, (id) => state.speeches[id]?.words ?? [], state.view.memes);
  const missing = said.filter((s) => captions.length && !isCovered(s, captions));
  if (missing.length)
    out.push(
      `자막이 없는 말: ${missing.map((m) => `"${m.text}"`).join(', ')} (captions를 다시 하면 붙는다)`,
    );
  const main = board.clips.filter((c) => c.kind === 'scene' && c.still === undefined);
  main.forEach((a, i) =>
    main.slice(i + 1).forEach((b) => {
      if (
        a.startMs < b.endMs - 200 &&
        b.startMs < a.endMs - 200 &&
        a.kind === 'scene' &&
        b.kind === 'scene' &&
        a.broadcastId === b.broadcastId
      )
        out.push(`#${a.id}와 #${b.id}에 같은 장면이 겹친다`);
    }),
  );
  for (const c of [...board.over, ...board.sounds]) {
    const p = placeOf(board, c.id)!;
    if (p.endMs > total + 100) out.push(`#${c.id}가 편집본이 끝난 뒤까지 이어진다(뽑을 때 잘린다)`);
  }
  return out;
}

export function editBy(
  board: Board,
  steps: unknown[],
  state: AiState,
): { board: Board; text: string } {
  let next = board;
  const done: string[] = [];
  steps.forEach((given, i) => {
    const before = new Set(idsOn(next));
    const name = String((given as Step | null)?.do ?? '할 일');
    try {
      const step = checkedStep(given);
      const made = applyStep(next, step, state);
      const fresh = idsOn(made).filter((id) => !before.has(id));
      done.push(
        `${i + 1}. ${name}: ${made === next ? '바뀐 것 없음' : '됨'}${
          fresh.length
            ? ` (새 번호 ${fresh
                .slice(0, 12)
                .map((id) => `#${id}`)
                .join(', ')}${fresh.length > 12 ? ` 외 ${fresh.length - 12}개` : ''})`
            : ''
        }`,
      );
      next = made;
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      done.push(`${i + 1}. ${name}: 못 함. ${error.message}`);
    }
  });
  const alerts = warnings(next, state);
  return {
    board: next,
    text: [
      ...done,
      '',
      readEdit(next, state),
      ...(alerts.length ? ['', '## 살펴볼 것', ...alerts.map((a) => `- ${a}`)] : []),
    ].join('\n'),
  };
}
