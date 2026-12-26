import { scaleOf, type Box, type Size } from '@/core/stage';
import { entranceAt, statesOf, type TextBlock } from '@/core/text';

// 글자를 캔버스에 그린다. 미리보기와 뽑을 글자 그림이 같은 함수를 쓴다.

const LINE_HEIGHT = 1.25;
/** 글자 한 줄은 화면 너비의 이만큼까지 쓴다 */
const MAX_WIDTH = 0.92;
/** 글자 상자의 안쪽 여백. 글자 크기에 대한 비율이다 */
const PAD = { x: 0.35, y: 0.18 };

export type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Line {
  words: { text: string; at: number; index: number }[];
  width: number;
}
interface Layout extends Box {
  lines: Line[];
  px: number;
}

function layOutText(ctx: Brush, { text, style, x, y }: TextBlock, stage: Size): Layout {
  const px = style.size * scaleOf(stage);
  ctx.font = `${style.isBold ? 700 : 400} ${px}px "${style.font}", "Apple SD Gothic Neo", sans-serif`;
  const most = stage.width * MAX_WIDTH;
  const space = ctx.measureText(' ').width;
  const lines: Line[] = [];
  let index = 0;
  for (const typed of text.split('\n')) {
    let line: Line = { words: [], width: 0 };
    lines.push(line);
    for (const word of typed.split(/\s+/).filter(Boolean)) {
      for (const part of partsOf(ctx, word, most)) {
        const width = ctx.measureText(part).width;
        const at = line.words.length > 0 ? line.width + space : 0;
        if (at + width > most && line.words.length > 0) {
          line = { words: [{ text: part, at: 0, index }], width };
          lines.push(line);
        } else {
          line.words.push({ text: part, at, index });
          line.width = at + width;
        }
      }
      index += 1;
    }
  }
  const width = Math.max(...lines.map((l) => l.width)) + 2 * PAD.x * px;
  const height = lines.length * px * LINE_HEIGHT + 2 * PAD.y * px;
  const [left, top] = [x * stage.width - width / 2, y * stage.height - height / 2];
  return { lines, px, left, top, width, height };
}

/** 한 줄에 다 들어가지 않는 낱말은 글자에서 나눈다. */
export function partsOf(ctx: Brush, word: string, most: number): string[] {
  if (ctx.measureText(word).width <= most) return [word];
  const parts = [''];
  for (const letter of word) {
    if (ctx.measureText(parts.at(-1)! + letter).width > most && parts.at(-1)) parts.push('');
    parts[parts.length - 1] += letter;
  }
  return parts;
}

/** 글자 덩어리가 차지하는 자리. 기울이기 전이다 */
export const textBox = (ctx: Brush, block: TextBlock, stage: Size): Box =>
  layOutText(ctx, block, stage);

/** 외곽선, 그림자, 기울기, 움직임까지 모두 들어가는 자리 */
export function inkBox(ctx: Brush, block: TextBlock, stage: Size): Box {
  const { left, top, width, height, px } = layOutText(ctx, block, stage);
  const angle = Math.abs(((block.style.tilt ?? 0) * Math.PI) / 180);
  const w = width * Math.cos(angle) + height * Math.abs(Math.sin(angle));
  const h = width * Math.abs(Math.sin(angle)) + height * Math.abs(Math.cos(angle));
  const spare = px * 0.4 + (block.style.strokeWidth ?? 0) * px;
  const rise = block.style.entrance === 'rise' ? stage.height * 0.04 : 0;
  return {
    left: left + width / 2 - w / 2 - spare,
    top: top + height / 2 - h / 2 - spare,
    width: w + 2 * spare,
    height: h + 2 * spare + rise,
  };
}

export function drawText(ctx: Brush, block: TextBlock, stage: Size, atMs: number) {
  const { style } = block;
  const { opacity, scale, dy } = entranceAt(block, atMs);
  if (opacity === 0 || !block.text.trim()) return;
  const lit = statesOf(block).find((s) => s.startMs <= atMs && atMs < s.endMs)?.lit;
  ctx.save();
  const { lines, px, left, top, width, height } = layOutText(ctx, block, stage);
  ctx.globalAlpha = opacity;
  ctx.translate(left + width / 2, top + height / 2 + dy * stage.height);
  ctx.rotate(((style.tilt ?? 0) * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2);
  if (style.box) {
    ctx.fillStyle = style.box;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, px * 0.2);
    ctx.fill();
  }
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const words = lines.flatMap((line, i) => {
    const spare = width - 2 * PAD.x * px - line.width;
    const start = { left: 0, right: spare, center: spare / 2 }[style.align ?? 'center'];
    const y = PAD.y * px + (i + 0.5) * px * LINE_HEIGHT + px * 0.35;
    return line.words.map((word) => ({ ...word, x: PAD.x * px + start + word.at, y }));
  });
  const shade = () => {
    if (!style.hasShadow) return;
    ctx.shadowColor = 'rgb(0 0 0 / 75%)';
    ctx.shadowBlur = px * 0.12;
    ctx.shadowOffsetY = px * 0.06;
  };
  // 외곽선을 모두 그린 다음에 글자를 채운다. 그래야 옆 낱말의 외곽선이 글자를 덮지 않는다.
  if (style.stroke && style.strokeWidth) {
    ctx.save();
    shade();
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 2 * style.strokeWidth * px * 0.6;
    for (const { text, x, y } of words) ctx.strokeText(text, x, y);
    ctx.restore();
  } else shade();
  for (const { text, x, y, index } of words) {
    ctx.fillStyle = index === lit && style.highlight ? style.highlight : style.color;
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}
