import type { EditView, Speech } from './api';
import { boardMs, placeOf } from './board';
import type { ChatLine } from './chat-overlay';
import { CENTER, type Board, type Clip } from './edit';
import { EFFECTS } from './effect';
import { isFileMeme, MEME_KINDS, type ShelvedMeme } from './meme';
import { splitOf, SPLITS } from './panes';
import { heardIn, wordsHeard } from './said';
import { MOTIONS } from './stage';
import { layOut, sourceMsAt, type PlacedClip } from './timeline';
import type { Word } from './transcript';
import type { Span } from './types';

// 언어 모델이 읽는 재료와 편집본. 영상과 소리는 읽지 못하고, 글로 적은 것만 읽는다.

/** 언어 모델이 부탁을 하는 동안 볼 수 있는 것 */
export interface AiState {
  view: EditView;
  /** 방송마다 받아쓴 말 */
  speeches: Record<number, Speech>;
  /** 방송마다 띄울 수 있는 채팅 */
  chats: Record<number, ChatLine[]>;
}

/** 한 번에 읽는 말의 길이 */
const READ_SEC = 600;

/** 다른 방송인의 것과 파일이 없는 것을 뺀다. 이미 편집본에 놓은 것은 남긴다. */
export function visibleTo(board: Board, state: AiState): AiState {
  const { view } = state;
  const own = view.broadcasts[0]!;
  const placed = [...board.clips, ...board.over, ...board.sounds];
  const uses = (kind: Clip['kind'], id: number) =>
    placed.some(
      (c) =>
        (c.kind === 'scene' && kind === 'scene' && c.broadcastId === id) ||
        (c.kind === 'meme' && kind === 'meme' && c.memeId === id) ||
        (c.kind === 'file' && kind === 'file' && c.fileId === id),
    );
  const isOurs = ({ channel }: ShelvedMeme) => channel === null || channel === own.channel;
  const memes = view.memes.filter((m) => uses('meme', m.id) || (isOurs(m) && !m.missing));
  const isUsable = (id: number, missing: boolean) => uses('file', id) || !missing;
  const theirs = view.fileMemes.filter((m) => !isOurs(m)).map((m) => m.media.id);
  return {
    ...state,
    view: {
      ...view,
      broadcasts: view.broadcasts.filter((b) => b === own || uses('scene', b.id)),
      memes,
      fileMemes: view.fileMemes.filter((m) => isOurs(m) && isUsable(m.media.id, m.media.missing)),
      files: view.files.filter(
        (f) => isUsable(f.id, f.missing) && (uses('file', f.id) || !theirs.includes(f.id)),
      ),
    },
  };
}

export const sec = (ms: number) => String(Math.round(ms / 100) / 10);
export const toMs = (seconds: number) => Math.round(seconds * 1_000);

/** AI에게 까닭을 알려주고 건너뛸 일 */
export class StepError extends Error {}
export const fail = (text: string): never => {
  throw new StepError(text);
};

// ── 읽기 ────────────────────────────────────────────────

/** 쉬는 곳에서 끊은 말. 시각은 원본의 시각이다 */
const phrases = (words: Word[]) => {
  const out: Word[] = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last && w.startMs - last.endMs < 350) {
      last.text += ` ${w.text}`;
      last.endMs = w.endMs;
    } else out.push({ ...w });
  }
  return out;
};
const saidText = (words: Word[]) =>
  phrases(words)
    .map((p) => `[${sec(p.startMs)}–${sec(p.endMs)}] ${p.text}`)
    .join(' ') || '(말 없음)';

/** 놓인 클립에서 들리는 낱말. 시각은 클립의 시각이다 */
export function wordsOn(placed: PlacedClip, { view, speeches }: AiState): Word[] {
  const heard = heardIn(placed.clip, view.memes);
  if (!heard) return [];
  return wordsHeard(placed, heard, speeches[heard.broadcastId]?.words ?? []).map((w) => ({
    text: w.text,
    startMs: sourceMsAt(placed, w.startMs),
    endMs: sourceMsAt(placed, w.endMs),
  }));
}
/** 방송의 구간에서 들리는 낱말 */
export const wordsBetween = (state: AiState, broadcastId: number, span: Span): Word[] =>
  wordsOn(
    {
      clip: { id: 0, kind: 'scene', broadcastId, ...span, framing: CENTER },
      fromMs: 0,
      toMs: span.endMs - span.startMs,
    },
    state,
  );

const memeKey = (m: ShelvedMeme) => (isFileMeme(m) ? `file:${m.media.id}` : `meme:${m.id}`);
const lengthMs = (m: ShelvedMeme) => (isFileMeme(m) ? m.media.durationMs : m.endMs - m.startMs);

const NAMES: Record<string, string> = {
  laugh: '웃김 ㅋㅋ',
  wow: '감탄',
  what: '황당 ??',
  pity: '아쉬움 ㅠㅠ',
  emote: '이모티콘',
};
export function readMaterial(state: AiState): string {
  const { view, chats } = state;
  const main = view.broadcasts[0]!;
  const lines = [
    `방송 broadcast:${main.id} "${main.title}" (${sec(main.durationMs)}초)`,
    '',
    '## 사람이 고른 장면 (시각은 방송의 초)',
  ];
  for (const s of main.scenes) {
    const why = s.reasons.flatMap((r) =>
      r.reaction === 'voice'
        ? [`목소리 ${r.louderDb}dB 크게`]
        : r.reaction === 'all'
          ? [`채팅 ${r.people}명(평소 ${r.usual}명)`]
          : [`${r.reaction === 'word' ? `‘${r.word}’` : NAMES[r.reaction]} ${r.people}명`],
    );
    const chat = [
      ...new Set(
        (chats[main.id] ?? [])
          .filter((c) => s.startMs <= c.atMs && c.atMs < s.endMs + 8_000)
          .map((c) => c.text),
      ),
    ].slice(0, 8);
    lines.push(
      `scene:${s.id} ${sec(s.startMs)}–${sec(s.endMs)} | ${why.join(', ') || '사람이 찾은 장면'}`,
      `  말: ${saidText(wordsBetween(state, main.id, s))}`,
      `  채팅: ${chat.join(' / ') || '(없음)'}`,
    );
  }
  const shelf = (title: string, memes: ShelvedMeme[]) => {
    lines.push('', `## ${title}`);
    if (memes.length === 0) lines.push('(없음)');
    for (const m of memes) {
      const kind = MEME_KINDS.find((k) => k.kind === m.kind)?.label;
      const what = isFileMeme(m)
        ? { video: '영상', image: '그림', sound: '소리' }[m.media.kind]
        : '영상';
      lines.push(
        `${memeKey(m)} "${m.name}" ${what} ${sec(lengthMs(m))}초${kind ? `, ${kind}` : ''}${m.line ? ` | ${m.line}` : ''}${m.when ? ` | 언제 쓰나: ${m.when}` : ''}${!isFileMeme(m) && m.said ? ` | 한 말: ${m.said}` : ''}`,
      );
    }
  };
  const all: ShelvedMeme[] = [...view.memes, ...view.fileMemes].filter((m) => !m.isMuted);
  shelf(
    '이 방송인의 지난 짤 (시각은 짤의 초)',
    all.filter((m) => m.channel === main.channel),
  );
  shelf(
    '공용 밈',
    all.filter((m) => m.channel === null),
  );
  const known = new Set(view.fileMemes.map((m) => m.media.id));
  const files = view.files.filter((f) => !known.has(f.id));
  lines.push(
    '',
    '## 사람이 가져온 파일',
    ...(files.length
      ? files.map((f) => `file:${f.id} "${f.name}" ${f.kind} ${sec(f.durationMs)}초`)
      : ['(없음)']),
  );
  return lines.join('\n');
}

const nameOf = (clip: Clip, { view }: AiState) => {
  if (clip.kind === 'scene') return `방송 ${clip.broadcastId}`;
  if (clip.kind === 'meme')
    return `meme:${clip.memeId} "${view.memes.find((m) => m.id === clip.memeId)?.name}"`;
  return `file:${clip.fileId} "${view.files.find((f) => f.id === clip.fileId)?.name}"`;
};
const lookOf = (c: Clip) => {
  const split = splitOf(c.panes);
  const parts = [
    split
      ? SPLITS.find(([k]) => k === split)![1]
      : c.framing.fit === 'fill'
        ? '꽉 채움'
        : '전체 보이기',
  ];
  if (c.speed) parts.push(`${c.speed}배속`);
  if (c.volume !== undefined) parts.push(`소리 ${Math.round(c.volume * 100)}%`);
  if (c.motion) parts.push(MOTIONS.find(([k]) => k === c.motion)![1]);
  if (c.tone?.filter) parts.push(`필터 ${c.tone.filter}`);
  if (c.transition) parts.push(`앞에서 ${c.transition.kind} ${c.transition.ms / 1000}초`);
  if (c.chat) parts.push('채팅 띄움');
  return parts.join(', ');
};

export function readEdit(board: Board, state: AiState): string {
  const lines = [
    `길이 ${sec(boardMs(board))}초, 화면 ${board.canvas.ratio}`,
    '## 이어진 화면 (#번호, 편집본의 자리 ← 원본의 시각)',
  ];
  for (const at of layOut(board.clips)) {
    const { clip, fromMs, toMs: end } = at;
    lines.push(
      `#${clip.id} ${sec(fromMs)}–${sec(end)} ← ${nameOf(clip, state)} ${clip.still !== undefined ? '멈춘 화면' : `${sec(clip.startMs)}–${sec(clip.endMs)}`} [${lookOf(clip)}]`,
    );
    const words = wordsOn(at, state);
    if (words.length) lines.push(`  말: ${saidText(words)}`);
  }
  if (!board.clips.length) lines.push('(비어 있음)');
  const laid = (title: string, list: Board['over']) => {
    if (list.length)
      lines.push(
        `## ${title}`,
        ...list.map((c) => {
          const p = placeOf(board, c.id)!;
          return `#${c.id} ${sec(p.startMs)}–${sec(p.endMs)} ← ${nameOf(c, state)}${c.volume !== undefined ? ` 소리 ${Math.round(c.volume * 100)}%` : ''}`;
        }),
      );
  };
  laid('얹은 화면', board.over);
  laid('따로 깐 소리', board.sounds);
  if (board.effects.length)
    lines.push(
      '## 효과',
      ...board.effects.map(
        (e) =>
          `#${e.id} ${sec(e.startMs)}–${sec(e.endMs)} ${e.kind}(${EFFECTS.find((i) => i.kind === e.kind)!.label}) ${Math.round(e.amount * 100)}%`,
      ),
    );
  if (board.texts.length)
    lines.push(
      '## 글자',
      ...board.texts.map(
        (t) =>
          `#${t.id} ${sec(t.startMs)}–${sec(t.endMs)} ${t.isCaption ? '자막' : '글자'} "${t.text.replace(/\n/g, ' / ')}"${t.byHand ? ' (사람이 고침)' : ''}`,
      ),
    );
  return lines.join('\n');
}

export function readSpeech(state: AiState, broadcastId: number, from: number, to: number): string {
  if (!state.speeches[broadcastId]) return fail(`broadcast:${broadcastId}는 없다`);
  const at = Math.max(0, from);
  const until = Math.min(to, at + READ_SEC);
  const text = saidText(
    wordsBetween(state, broadcastId, { startMs: toMs(at), endMs: toMs(until) }),
  );
  return to > until && until * 1000 < (state.speeches[broadcastId]!.words.at(-1)?.endMs ?? 0)
    ? `${text}\n(한 번에 ${READ_SEC / 60}분까지 읽는다. ${until}초부터는 다시 부른다)`
    : text;
}

/** 방송에서 그 말이 나온 곳. 띄어쓰기는 보지 않는다 */
export function findSpeech(state: AiState, broadcastId: number, text: string): string {
  const words = state.speeches[broadcastId]?.words ?? fail(`broadcast:${broadcastId}는 없다`);
  const bare = (t: string) => t.replace(/[\s.,!?~]/g, '');
  if (!bare(text)) return fail('찾을 말을 text에 적어야 한다');
  const list = phrases(words);
  const hits = list.flatMap((p, i) => (bare(p.text).includes(bare(text)) ? [i] : []));
  if (!hits.length)
    return `‘${text}’라고 받아쓴 곳이 없다. 잘못 받아썼을 수 있으니 더 짧은 말이나 비슷한 말로도 찾아본다`;
  const shown = hits.slice(0, 15).map((i) => saidText(list.slice(Math.max(0, i - 1), i + 2)));
  return [`‘${text}’ ${hits.length}곳 (앞뒤 말과 함께)`, ...shown].join('\n');
}
