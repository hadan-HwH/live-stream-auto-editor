import { chatBox, ROW, type ChatLook } from '@/core/chat-overlay';
import { scaleOf, type Size } from '@/core/stage';
import { wordsIn } from '@/core/text';
import { partsOf, type Brush } from './draw-text';

// 그때의 채팅을 캔버스에 그린다. 미리보기와 뽑을 그림이 같은 함수를 쓴다.

// 모두 글자 크기에 대한 비율이다.
/** 두 줄이 넘는 글의 줄 사이 */
const LINE = 1.28;
/** 말풍선의 안쪽 여백 */
const PAD = 0.5;
/** 말풍선 사이 */
const GAP = 0.2;

/** texts는 오래된 것부터다. 새 글이 맨 아래에 붙고, 칸을 넘으면 오래된 글부터 빠진다. */
export function drawChat(ctx: Brush, look: ChatLook, texts: string[], stage: Size) {
  const { left, top, width, height } = chatBox(look, stage);
  const px = look.size * scaleOf(stage);
  ctx.save();
  ctx.font = `600 ${px}px "Apple SD Gothic Neo", sans-serif`;
  ctx.textBaseline = 'alphabetic';
  let bottom = top + height;
  for (const text of texts.toReversed()) {
    const lines = rowsOf(ctx, text, width - 2 * PAD * px);
    const tall = (ROW + (lines.length - 1) * LINE) * px;
    if (bottom - tall < top - 1) break;
    bottom -= tall;
    const wide = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 2 * PAD * px;
    // 오른쪽에 놓으면 오른쪽에 맞춰 붙인다.
    const x = look.x > 0.5 ? left + width - wide : left;
    const y = bottom + (GAP / 2) * px;
    ctx.fillStyle = 'rgb(0 0 0 / 55%)';
    ctx.beginPath();
    ctx.roundRect(x, y, wide, tall - GAP * px, 0.5 * px);
    ctx.fill();
    ctx.fillStyle = '#fff';
    const base = y + ((ROW - GAP) / 2 + 0.35) * px;
    lines.forEach((line, i) => ctx.fillText(line, x + PAD * px, base + i * LINE * px));
  }
  ctx.restore();
}

/** 너비를 넘지 않게 낱말에서 줄을 바꾼다. */
function rowsOf(ctx: Brush, text: string, most: number): string[] {
  const rows: string[] = [];
  for (const part of wordsIn(text).flatMap((word) => partsOf(ctx, word, most))) {
    const joined = `${rows.at(-1)} ${part}`;
    if (rows.length > 0 && ctx.measureText(joined).width <= most) rows[rows.length - 1] = joined;
    else rows.push(part);
  }
  return rows;
}
