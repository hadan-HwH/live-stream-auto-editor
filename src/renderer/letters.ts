import type { LetterPictures } from '@/core/api';
import { boardMs } from '@/core/board';
import { chatBox, chatShown, type Chats } from '@/core/chat-overlay';
import type { Board } from '@/core/edit';
import type { MemeCard } from '@/core/meme';
import { sizeOf } from '@/core/stage';
import { momentsOf } from '@/core/text';
import type { Span } from '@/core/types';
import { drawChat } from './draw-chat';
import { drawText, inkBox } from './draw-text';

/** 아무것도 나오지 않는 때 */
const NEVER = -1;

/** 뽑을 글자와 채팅을 그림으로 그린다. 그릴 것이 있는 자리만 잘라서 모두 같은 크기로 만든다. */
export async function paintLetters(
  board: Board,
  shortSide: number,
  { memes, chats }: { memes: MemeCard[]; chats: Chats },
): Promise<LetterPictures | undefined> {
  const stage = sizeOf(board.canvas, shortSide);
  const lengthMs = boardMs(board);
  const texts = board.texts.filter((t) => t.text.trim() && t.startMs < lengthMs);
  const talk = chatShown(board, memes, chats);
  if (texts.length === 0 && talk.length === 0) return undefined;

  const ruler = new OffscreenCanvas(1, 1).getContext('2d')!;
  const boxes = [
    ...texts.map((t) => inkBox(ruler, t, stage)),
    ...talk.map(({ look }) => chatBox(look, stage)),
  ];
  // 영상의 색은 두 픽셀씩 묶여 있어서 짝수에 맞춘다.
  const down = (px: number) => Math.max(0, 2 * Math.floor(px / 2));
  const left = down(Math.min(...boxes.map((b) => b.left)));
  const top = down(Math.min(...boxes.map((b) => b.top)));
  const right = Math.min(stage.width, Math.max(...boxes.map((b) => b.left + b.width)));
  const bottom = Math.min(stage.height, Math.max(...boxes.map((b) => b.top + b.height)));
  const width = Math.max(2, 2 * Math.ceil((right - left) / 2));
  const height = Math.max(2, 2 * Math.ceil((bottom - top) / 2));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const paint = async (atMs: number) => {
    const isNow = ({ startMs, endMs }: Span) => startMs <= atMs && atMs < endMs;
    ctx.reset();
    ctx.translate(-left, -top);
    for (const { look, texts: said } of talk.filter(isNow)) drawChat(ctx, look, said, stage);
    for (const block of texts.filter(isNow)) drawText(ctx, block, stage, atMs);
    return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  };
  const pictures = [];
  for (const span of momentsOf(texts, lengthMs, talk)) {
    pictures.push({ ...span, png: await paint((span.startMs + span.endMs) / 2) });
  }
  return { left, top, blank: await paint(NEVER), pictures };
}
