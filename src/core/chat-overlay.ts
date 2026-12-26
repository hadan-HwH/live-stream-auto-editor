import { t } from './language';
import { patchClips } from './board';
import type { Board, Clip } from './edit';
import type { MemeCard } from './meme';
import { replayOf } from './said';
import { widthOf } from './spoken';
import { scaleOf, type Box, type Size } from './stage';
import { SWEAR } from './swear';
import { layOut, sourceMsAt, type PlacedClip } from './timeline';
import type { ChatMessage, Span } from './types';

// 그때 올라온 채팅을 화면 위에 띄운다. 누가 썼는지는 알려주지 않는다. 기준값은 모두 임시다.

/** 채팅이 몰려도 읽을 수 있게 이만큼 띄운다 */
const GAP_MS = 350;
/** 새 채팅이 없으면 이만큼 보이고 사라진다 */
const STAY_MS = 12_000;
/** 이보다 긴 글은 세 줄을 넘겨서 다 읽기 어렵다 */
const MAX_WIDTH = 30;
/** 같은 글자를 길게 늘이면 이만큼만 남긴다 */
const STRETCHED = /(.)\1{9,}/gu;
const EMOTE = /\{:[^:]+:\}/g;
const SKIP = /@|https?:/;

/** 띄울 수 있는 채팅 한 줄. 시각은 방송의 시각이다 */
export interface ChatLine {
  atMs: number;
  text: string;
}
/** 방송마다 띄울 수 있는 채팅 */
export type Chats = Record<number, ChatLine[]>;

/** 클립 위에 띄운 채팅의 모양. 띄운 클립은 모두 같은 모양이다 */
export interface ChatLook {
  /** 채팅 칸의 가운데. 화면의 너비와 높이에 대한 비율이다 */
  x: number;
  y: number;
  /** 글자 크기. 화면의 짧은 쪽이 1080픽셀일 때의 픽셀이다 */
  size: number;
  /** 한 번에 보이는 줄 수 */
  rows: number;
  /** 이만큼 앞당겨 띄운다. 채팅은 장면이 지나고 몇 초 뒤에 올라온다 */
  earlyMs: number;
  /** 숨긴 줄이 올라온 시각 */
  hidden?: number[];
}

/** 채팅 칸의 너비와 한 줄의 높이. 글자 크기에 대한 비율이다 */
const WIDTH = 13;
export const ROW = 1.72;

/** 방송의 채팅에서 띄울 만한 것만 남긴다. messages는 올라온 순서다. */
export function chatLines(messages: ChatMessage[]): ChatLine[] {
  const lines: ChatLine[] = [];
  for (const { kind, atMs, text: typed } of messages) {
    const last = lines.at(-1);
    if (kind !== 'chat' || (last && atMs - last.atMs < GAP_MS)) continue;
    const text = typed
      .replace(EMOTE, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(STRETCHED, (letters) => letters.slice(0, 10 * letters.match(/./u)![0].length));
    if (!text || widthOf(text) > MAX_WIDTH || text === last?.text) continue;
    if (!SKIP.test(text) && !SWEAR.test(text)) lines.push({ atMs, text });
  }
  return lines;
}

/** 방송의 그 시각에 보이는 줄. 오래된 것부터 */
export function linesAt(lines: ChatLine[], look: ChatLook, atMs: number): ChatLine[] {
  const nowMs = atMs + look.earlyMs;
  const seen: ChatLine[] = [];
  for (let i = countUntil(lines, nowMs) - 1; i >= 0 && seen.length < look.rows; i--) {
    const line = lines[i]!;
    if (line.atMs <= nowMs - STAY_MS) break;
    if (!look.hidden?.includes(line.atMs)) seen.push(line);
  }
  return seen.reverse();
}

/** 그 시각까지 올라온 줄의 수. 몇만 줄이 될 수 있어서 반씩 좁혀 찾는다 */
function countUntil(lines: ChatLine[], ms: number): number {
  let [low, high] = [0, lines.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle]!.atMs <= ms) low = middle + 1;
    else high = middle;
  }
  return low;
}

type Memes = Pick<MemeCard, 'id' | 'broadcastId' | 'startMs'>[];

/** 클립을 보는 그 순간에 보이는 줄. atMs는 클립의 시각이다 */
export function linesOn(clip: Clip, atMs: number, memes: Memes, chats: Chats): ChatLine[] {
  const replay = replayOf(clip, memes);
  if (!clip.chat || !replay) return [];
  const shownMs = (clip.still ?? atMs) + replay.shiftMs;
  return linesAt(chats[replay.broadcastId] ?? [], clip.chat, shownMs);
}

/** 클립이 나오는 동안 보이는 줄 */
export interface PlacedLine extends ChatLine {
  /** 편집본의 어디에서 나오는지. 처음부터 떠 있는 줄은 클립보다 앞이다 */
  editMs: number;
  isHidden: boolean;
}

/** 클립에 나오는 줄을 늘어놓는다. 숨긴 줄도 다시 켤 수 있게 넣는다. */
export function chatIn(
  { clip, fromMs }: PlacedClip,
  memes: Memes,
  chats: Chats,
  { earlyMs, rows, hidden = [] }: ChatLook,
): PlacedLine[] {
  const replay = replayOf(clip, memes);
  if (!replay) return [];
  const lines = chats[replay.broadcastId] ?? [];
  const shiftMs = replay.shiftMs + earlyMs;
  const startMs = (clip.still ?? clip.startMs) + shiftMs;
  const endMs = clip.still === undefined ? clip.endMs + shiftMs : startMs + 1;

  let first = countUntil(lines, startMs);
  for (let left = rows; left > 0 && first > 0; first--) {
    const { atMs } = lines[first - 1]!;
    if (atMs <= startMs - STAY_MS) break;
    if (!hidden.includes(atMs)) left--;
  }
  return lines.slice(first, countUntil(lines, endMs - 1)).map((line) => ({
    ...line,
    editMs: Math.round(fromMs + (line.atMs - startMs) / (clip.speed ?? 1)),
    isHidden: hidden.includes(line.atMs),
  }));
}

/** 보이는 줄이 같은 동안. 시각은 편집본의 시각이다 */
export interface ChatShown extends Span {
  look: ChatLook;
  texts: string[];
}

/** 이어진 화면에 띄운 채팅을, 보이는 줄이 바뀔 때마다 나눈다. 뽑을 때 하나마다 그림을 한 장 그린다. */
export const chatShown = (
  { clips }: Pick<Board, 'clips'>,
  memes: Memes,
  chats: Chats,
): ChatShown[] =>
  layOut(clips).flatMap((placed) => {
    const { clip, fromMs, toMs } = placed;
    const { chat, speed = 1 } = clip;
    if (!chat) return [];
    const turns = chatIn(placed, memes, chats, chat)
      .flatMap(({ editMs }) => [editMs, editMs + Math.round(STAY_MS / speed)])
      .filter((ms) => fromMs < ms && ms < toMs);
    const points = [...new Set([fromMs, ...turns, toMs])].sort((a, b) => a - b);
    const shown: ChatShown[] = [];
    points.slice(0, -1).forEach((startMs, i) => {
      const endMs = points[i + 1]!;
      const atMs = sourceMsAt(placed, (startMs + endMs) / 2);
      const texts = linesOn(clip, atMs, memes, chats).map(({ text }) => text);
      const last = shown.at(-1);
      if (last?.endMs === startMs && last.texts.join('\n') === texts.join('\n')) last.endMs = endMs;
      else if (texts.length > 0) shown.push({ startMs, endMs, look: chat, texts });
    });
    return shown;
  });

/** 채팅 칸이 차지하는 자리 */
export function chatBox({ x, y, size, rows }: ChatLook, stage: Size): Box {
  const px = size * scaleOf(stage);
  const [width, height] = [WIDTH * px, rows * ROW * px];
  return { left: x * stage.width - width / 2, top: y * stage.height - height / 2, width, height };
}

/** 가장자리에서 이만큼 떨어뜨린다. 아래쪽은 자막과 쇼츠 앱의 버튼을 피한다 */
const EDGE = { side: 0.04, top: 0.06, bottom: 0.32 };

export const CORNERS = [
  ['left', 'top', t('왼쪽 위')],
  ['right', 'top', t('오른쪽 위')],
  ['left', 'bottom', t('왼쪽 아래')],
  ['right', 'bottom', t('오른쪽 아래')],
] as const;
type Side = (typeof CORNERS)[number][0];
type End = (typeof CORNERS)[number][1];

/** 네 귀퉁이 가운데 한 곳에 놓는다. */
export function placeChat(look: ChatLook, stage: Size, side: Side, end: End): ChatLook {
  const { width, height } = chatBox(look, stage);
  const x = EDGE.side + width / stage.width / 2;
  const half = height / stage.height / 2;
  const round = (ratio: number) => Math.round(ratio * 1_000) / 1_000;
  return {
    ...look,
    x: round(side === 'left' ? x : 1 - x),
    y: round(end === 'top' ? EDGE.top + half : 1 - EDGE.bottom - half),
  };
}

/** 놓인 귀퉁이. 끌어서 옮겼으면 없다 */
export const cornerOf = (look: ChatLook, stage: Size) =>
  CORNERS.find(([side, end]) => {
    const { x, y } = placeChat(look, stage, side, end);
    return x === look.x && y === look.y;
  });

/** 크기나 줄 수를 바꾼다. 귀퉁이에 놓았으면 그 귀퉁이에 그대로 붙인다. */
export function reshapeChat(
  look: ChatLook,
  to: Partial<Pick<ChatLook, 'size' | 'rows'>>,
  stage: Size,
): Partial<ChatLook> {
  const corner = cornerOf(look, stage);
  if (!corner) return to;
  const { x, y } = placeChat({ ...look, ...to }, stage, corner[0], corner[1]);
  return { ...to, x, y };
}

/** 처음 띄울 때의 모양. 세로 화면의 왼쪽 아래, 자막 바로 위다 */
export const CHAT_LOOK: ChatLook = placeChat(
  { x: 0.5, y: 0.5, size: 44, rows: 5, earlyMs: 3_000 },
  { width: 1_080, height: 1_920 },
  'left',
  'bottom',
);

/** 띄운 채팅의 모양. 한 편집본에서는 모두 같다 */
export const chatLookOf = ({ clips }: Board): ChatLook | undefined =>
  clips.find((clip) => clip.chat)?.chat;

/** 이어진 화면의 장면과 짤에 채팅을 띄우거나 끈다. 가져온 파일에는 채팅이 없다. */
export function showChat(board: Board, ids: number[], isOn: boolean, first = CHAT_LOOK): Board {
  const look = chatLookOf(board) ?? first;
  const can = board.clips.filter((c) => ids.includes(c.id) && c.kind !== 'file').map((c) => c.id);
  return patchClips(board, can, () => ({ chat: isOn ? look : undefined }));
}

export const styleChat = (board: Board, patch: Partial<ChatLook>): Board =>
  patchClips(
    board,
    board.clips.filter((clip) => clip.chat).map((clip) => clip.id),
    ({ chat }) => ({ chat: { ...chat!, ...patch } }),
  );

/** 한 줄을 숨기거나 다시 보여준다. */
export function hideLine(board: Board, atMs: number): Board {
  const { hidden = [] } = chatLookOf(board) ?? {};
  const next = hidden.includes(atMs) ? hidden.filter((ms) => ms !== atMs) : [...hidden, atMs];
  return styleChat(board, { hidden: next.length > 0 ? next : undefined });
}
