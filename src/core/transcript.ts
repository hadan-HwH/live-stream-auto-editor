import { isFromChat } from './candidates';
import { reachOf, toReplayMs, type Source } from './source';
import { widthOf } from './spoken';
import { formatTime } from './time';
import type { Candidate, JudgedCandidate, Span } from './types';

// 기준값은 모두 임시다.
/**
 * 한 번에 받아쓰는 길이. 저장한 조각의 번호가 이 길이로 센 것이다.
 * 그래서 바꿀 때는 transcript 표를 비우는 단계를 store.ts의 MIGRATIONS에 함께 더한다.
 */
const PIECE_MS = 5 * 60_000;
/** 조각이 끊기는 곳의 말을 놓치지 않으려고 앞뒤로 더 들려주는 길이 */
const MARGIN_MS = 10_000;
/** 같은 낱말도 조각마다 조금 다른 때에 들린다. 47번 재서 가장 큰 차이가 0.25초였다 */
const SLIP_MS = 500;
/** 들려주는 빠르기. 늦추면 빠진 낱말이 줄어든다 */
export const SPEED = 0.8;
/** 이보다 오래 쉬면 줄을 바꾼다 */
const PAUSE_MS = 1_000;
/** 한글 45자의 너비 */
const MAX_LINE_WIDTH = 45;
/** 후보마다 보여주는 말. 시청자는 장면을 보고 몇 초 뒤에 친다 */
const SAID_BEFORE_MS = 15_000;
const SAID_AFTER_MS = 5_000;
const SCENE_BEFORE_MS = 5_000;
const SCENE_AFTER_MS = 10_000;
/** 말로 찾은 곳을 한 번에 보여주는 수 */
export const MAX_FOUND = 200;

const LETTER = /[\p{L}\p{N}]/gu;
const NOT_LETTERS = /[^\p{L}\p{N}]+/gu;

export interface Word extends Span {
  text: string;
  /** 말소리의 크기(dBFS). 크기를 재기 전에 받아쓴 말에는 없다 */
  loudDb?: number;
}

/** 받아쓴 조각. 낱말의 시각은 연결한 파일의 시각이고, 첫 장면이 0이다 */
export interface TranscriptPiece {
  /** 몇 번째 조각인지. 파일의 처음이 0번이다 */
  piece: number;
  words: Word[];
}

/** 말을 글로 옮기지 못한 이유. noYap은 yap이, noTool은 FFmpeg가, noVoiceData는 macOS의 음성 자료가 없는 것이다 */
export type TranscriptProblem =
  'missing' | 'noSound' | 'noYap' | 'noVoiceData' | 'oldSystem' | 'noTool' | 'noSpace' | 'failed';

export interface TranscriptState {
  /** 지금 받아쓰는 중인지 */
  isRunning: boolean;
  /** 마지막으로 받아쓰지 못한 이유. 다시 시작하면 지운다 */
  problem?: TranscriptProblem;
}

/** 방송 하나에서 받아쓴 것 */
export interface Transcript extends TranscriptState {
  /** 파일의 처음부터 차례로 */
  pieces: TranscriptPiece[];
}

/** 받아쓰는 동안 화면에 알리는 소식 */
export interface TranscriptUpdate extends TranscriptState {
  broadcastId: number;
  /** 시작할 때나 다시 받아쓰다 멈췄을 때, 받아써 둔 조각 모두 */
  pieces?: TranscriptPiece[];
  /** 막 받아쓴 조각 */
  added?: TranscriptPiece;
}

/** 말 목록의 한 줄 */
export interface Line extends Span {
  text: string;
}

export const pieceCount = (durationMs: number) => Math.ceil(durationMs / PIECE_MS);

/** 파일의 그 구간에서 한 말이 들어 있는 조각. 끊기는 곳의 낱말은 앞뒤 어느 조각에나 있을 수 있다. */
export const piecesOver = ({ startMs, endMs }: Span) => ({
  first: Math.max(0, Math.floor((startMs - MARGIN_MS) / PIECE_MS)),
  last: Math.floor((endMs + MARGIN_MS) / PIECE_MS),
});

/** 얼마나 받아썼는지 */
export interface TranscriptProgress {
  /** 방송의 어디까지 받아썼는지 */
  untilMs: number;
  /** 방송의 어디까지 받아쓸 수 있는지. 파일이 방송보다 먼저 끝나면 거기까지다 */
  endMs: number;
  percent: number;
  isDone: boolean;
}

/** 조각은 파일의 앞에서부터 차례로 받아쓴다. 그래서 조각의 수로 어디까지인지 안다. */
export function progressOf(
  pieces: TranscriptPiece[],
  source: Pick<Source, 'offsetMs' | 'durationMs'>,
  broadcastMs: number,
): TranscriptProgress {
  const total = pieceCount(source.durationMs);
  const { startMs, endMs } = reachOf(broadcastMs, source);
  const untilMs = toReplayMs(source, pieces.length * PIECE_MS);
  return {
    untilMs: Math.min(Math.max(startMs, untilMs), endMs),
    endMs,
    percent: Math.floor((pieces.length / total) * 100),
    isDone: pieces.length >= total,
  };
}

/** 소식에 적힌 만큼 고친다. 이미 있는 조각이 또 오면 그 조각만 바꾼다. */
export const applyUpdate = (
  now: Transcript,
  { pieces = now.pieces, added, isRunning, problem }: TranscriptUpdate,
): Transcript => ({
  pieces: added
    ? [...pieces.slice(0, added.piece), added, ...pieces.slice(added.piece + 1)]
    : pieces,
  isRunning,
  ...(problem && { problem }),
});

/** 앞에서부터 말소리의 크기까지 잰 조각. 크기가 없는 조각을 만나면 거기서부터 다시 받아쓴다. */
export function measuredPieces(pieces: TranscriptPiece[]): TranscriptPiece[] {
  const old = pieces.findIndex(({ words }) => words.some((word) => word.loudDb === undefined));
  return old < 0 ? pieces : pieces.slice(0, old);
}

const heardFrom = (piece: number) => Math.max(0, piece * PIECE_MS - MARGIN_MS);

/** 조각을 받아쓸 때 들려주는 구간 */
export const heardSpan = (piece: number, durationMs: number): Span => ({
  startMs: heardFrom(piece),
  endMs: Math.min(durationMs, (piece + 1) * PIECE_MS + MARGIN_MS),
});

/**
 * 늦춘 소리에서 들은 낱말을 파일의 시각으로 바꾸고, 제 조각의 낱말만 남긴다.
 * 경계에서 낱말이 두 번 나오거나 빠지지 않도록, 앞 조각의 마지막 낱말이 끝난 다음부터 잇는다.
 */
export function ownWords(heard: Word[], piece: number, last?: Word): Word[] {
  const toFile = (ms: number) => Math.round(heardFrom(piece) + ms * SPEED);
  const edgeMs = piece * PIECE_MS;
  const fromMs = Math.min(Math.max(last?.endMs ?? 0, edgeMs - SLIP_MS), edgeMs + SLIP_MS);
  return heard
    .map((word) => ({ ...word, startMs: toFile(word.startMs), endMs: toFile(word.endMs) }))
    .filter(({ startMs, endMs }) => {
      const middleMs = (startMs + endMs) / 2;
      return middleMs >= fromMs && middleMs < edgeMs + PIECE_MS;
    });
}

/** 받아쓴 낱말을 방송의 시각으로 바꾼다. 방송이 시작하기 전과 끝난 뒤에 한 말은 뺀다. */
export const wordsInReplay = (
  pieces: TranscriptPiece[],
  source: Pick<Source, 'offsetMs'>,
  broadcastMs: number,
): Word[] =>
  pieces
    .flatMap(({ words }) => words)
    .map((word) => ({
      ...word,
      startMs: toReplayMs(source, word.startMs),
      endMs: toReplayMs(source, word.endMs),
    }))
    .filter(({ startMs }) => startMs >= 0 && startMs < broadcastMs);

export function toLines(words: Word[]): Line[] {
  const lines: Line[] = [];
  for (const { text, startMs, endMs } of words) {
    const line = lines.at(-1);
    const isPaused = line && startMs - line.endMs > PAUSE_MS;
    if (line && !isPaused && widthOf(`${line.text} ${text}`) <= MAX_LINE_WIDTH) {
      line.text += ` ${text}`;
      line.endMs = endMs;
    } else {
      lines.push({ text, startMs, endMs });
    }
  }
  return lines;
}

/** 받아쓴 글 전체. 줄마다 앞에 시각을 적는다. */
export const toText = (lines: Line[]) =>
  lines.map(({ startMs, text }) => `[${formatTime(startMs)}] ${text}`).join('\n');

/** 줄 안에서 글자 하나나 찾은 말이 있는 자리 */
interface Place {
  line: number;
  from: number;
  to: number;
}

/** 말로 찾기 쉽게, 띄어쓰기와 문장 부호를 빼고 글자만 이어 붙인 것 */
export interface LineIndex {
  lines: Line[];
  letters: string;
  /** letters의 글자마다 원래 있던 자리 */
  places: Place[];
}

/** 찾기 쉽게 글자만 남긴 글. 대문자와 소문자도 가리지 않는다. */
export const lettersOf = (text: string) =>
  text.normalize('NFC').toLowerCase().replace(NOT_LETTERS, '');

export function indexLines(lines: Line[]): LineIndex {
  let letters = '';
  const places: Place[] = [];
  lines.forEach(({ text }, line) => {
    for (const { 0: letter, index } of text.matchAll(LETTER)) {
      const small = letter.toLowerCase();
      letters += small;
      for (let i = 0; i < small.length; i++) {
        places.push({ line, from: index, to: index + letter.length });
      }
    }
  });
  return { lines, letters, places };
}

export interface FoundLine {
  /** 몇 번째 줄인지 */
  line: number;
  /** 찾은 말과 나머지로 나눈 글 */
  parts: { text: string; isMatch: boolean }[];
}

/**
 * 그 말을 한 줄을 찾는다. 두 줄에 걸친 말은 두 줄을 모두 보여주고 한 곳으로 센다.
 * 글자를 적지 않았으면 undefined다.
 */
export function findSpeech(
  { lines, letters, places }: LineIndex,
  typed: string,
): { rows: FoundLine[]; count: number } | undefined {
  const query = lettersOf(typed);
  if (!query) return undefined;

  const marks = new Map<number, Place[]>();
  let count = 0;
  let lastLine = -1;
  let at = letters.indexOf(query);
  while (at >= 0) {
    const { line } = places[at]!;
    if (line !== lastLine) count += 1;
    lastLine = line;
    if (count <= MAX_FOUND) {
      for (const mark of joinInLine(places.slice(at, at + query.length))) {
        marks.set(mark.line, [...(marks.get(mark.line) ?? []), mark]);
      }
    }
    at = letters.indexOf(query, at + query.length);
  }
  const rows = [...marks].map(([line, found]) => ({
    line,
    parts: split(lines[line]!.text, found),
  }));
  return { rows, count };
}

/** 같은 줄에 있는 글자들을 한 자리로 잇는다. 사이에 있는 띄어쓰기도 들어간다. */
function joinInLine(places: Place[]): Place[] {
  const joined: Place[] = [];
  for (const place of places) {
    const last = joined.at(-1);
    if (last?.line === place.line) last.to = place.to;
    else joined.push({ ...place });
  }
  return joined;
}

function split(text: string, marks: Place[]): FoundLine['parts'] {
  const parts: FoundLine['parts'] = [];
  let at = 0;
  for (const { from, to } of marks) {
    parts.push({ text: text.slice(at, from), isMatch: false });
    parts.push({ text: text.slice(from, to), isMatch: true });
    at = to;
  }
  parts.push({ text: text.slice(at), isMatch: false });
  return parts.filter((part) => part.text);
}

/** 글에서 찾은 낱말을 모두 가려낸다. 찾을 낱말은 lettersOf로 글자만 남긴 것이다. */
export function markWords(text: string, words: string[]): FoundLine['parts'] {
  const { letters, places } = indexLines([{ text, startMs: 0, endMs: 0 }]);
  const isFound = places.map(() => false);
  for (const word of words.filter(Boolean)) {
    for (let at = letters.indexOf(word); at >= 0; at = letters.indexOf(word, at + 1)) {
      isFound.fill(true, at, at + word.length);
    }
  }
  const marks: Place[] = [];
  places.forEach((place, i) => {
    if (!isFound[i]) return;
    if (isFound[i - 1]) marks.at(-1)!.to = place.to;
    else marks.push({ ...place });
  });
  return split(text, marks);
}

/**
 * 파일의 그 구간에서 들리는 말. 끝에 걸친 낱말은 절반 넘게 들어올 때만 넣는다.
 * 앞에 걸친 낱말은 모두 넣는다. 조용하다가 처음 한 말은 실제보다 일찍 적혀서, 빼면 첫 낱말을 잃는다.
 */
export const saidIn = (pieces: TranscriptPiece[], { startMs, endMs }: Span): string =>
  pieces
    .flatMap(({ words }) => words)
    .filter((word) => word.endMs > startMs && (word.startMs + word.endMs) / 2 < endMs)
    .map(({ text }) => text)
    .join(' ');

/** 그때 방송인이 한 말. 말이나 목소리로 찾은 장면이면 찾은 말부터 장면이 끝날 때까지다. */
export function saidFor(words: Word[], candidate: Candidate): string {
  const { peakMs, endMs } = candidate;
  const [from, to] = isFromChat(candidate)
    ? [peakMs - SAID_BEFORE_MS, peakMs + SAID_AFTER_MS]
    : [peakMs, endMs];
  return words
    .filter(({ startMs }) => startMs >= from && startMs < to)
    .map(({ text }) => text)
    .join(' ');
}

/** 그 시각에 시작하는 말로 만든 장면. 반응한 이유가 비어 있는 후보다. */
export const sceneFrom = (atMs: number, reach: Span): JudgedCandidate => ({
  startMs: Math.max(reach.startMs, atMs - SCENE_BEFORE_MS),
  endMs: Math.min(reach.endMs, atMs + SCENE_AFTER_MS),
  peakMs: atMs,
  reasons: [],
  verdict: 'picked',
});

/** 그 시각에 이미 있는 후보 */
export const candidateAt = <T extends JudgedCandidate>(candidates: T[], atMs: number) =>
  candidates.find((candidate) => {
    const { startMs, endMs } = candidate.scene ?? candidate;
    return candidate.peakMs === atMs || (startMs <= atMs && atMs < endMs);
  });
