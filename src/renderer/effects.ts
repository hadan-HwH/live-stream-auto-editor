import {
  areaBox,
  cellsOf,
  coverAt,
  coverColor,
  inOrder,
  isLens,
  isPattern,
  shrinkFor,
  sigmaOf,
  type Effect,
  type Lens,
  type Pattern,
} from '@/core/effect';
import { patternOf, patternSize, turnAt } from '@/core/pattern';
import type { Box, Size } from '@/core/stage';
import { layer, type Ctx } from './layers';

// 장면 위에 씌운 효과를 캔버스에 그린다.
// 뽑을 때(src/main/effect-graph.ts)와 같은 모습이어야 한다.

export function drawEffects(ctx: Ctx, stage: Size, effects: Effect[], editMs: number) {
  for (const effect of inOrder(effects)) {
    if (editMs < effect.startMs || effect.endMs <= editMs) continue;
    ctx.save();
    if (isLens(effect)) drawLens(ctx, stage, effect);
    else {
      ctx.globalAlpha = coverAt(effect, editMs);
      if (isPattern(effect)) {
        const picture = patternAt(effect.kind, stage, turnAt(effect, effect.kind, editMs));
        ctx.drawImage(picture, 0, 0, stage.width, stage.height);
      } else {
        ctx.fillStyle = coverColor(effect.kind);
        ctx.fillRect(0, 0, stage.width, stage.height);
      }
    }
    ctx.restore();
  }
}

function drawLens(ctx: Ctx, stage: Size, effect: Effect & { kind: Lens }) {
  const box = areaBox(effect.area, stage);
  const { left, top, width, height } = box;
  if (effect.kind === 'mono') {
    ctx.filter = `grayscale(${effect.amount})`;
    ctx.drawImage(ctx.canvas, 0, 0);
    return;
  }
  if (effect.kind === 'mosaic') {
    const { columns, rows } = cellsOf(effect, stage);
    const cells = shrunk(ctx, box, columns, rows);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cells, 0, 0, columns, rows, left, top, width, height);
    return;
  }

  const sigma = sigmaOf(effect, stage);
  const shrink = shrinkFor(sigma);
  const w = Math.max(1, Math.round(width / shrink));
  const h = Math.max(1, Math.round(height / shrink));
  // 바깥의 화면이 섞이지 않게, 네모의 가장자리를 바깥으로 늘여 놓고 흐린다.
  const edge = Math.ceil((3 * sigma) / shrink);
  const size = { width: w + 2 * edge, height: h + 2 * edge };
  const sharp = layer(5, size);
  sharp.imageSmoothingEnabled = false;
  sharp.drawImage(shrunk(ctx, box, w, h), 0, 0, w, h, edge, edge, w, h);
  const stretch = (...at: [number, number, number, number, number, number, number, number]) =>
    sharp.drawImage(sharp.canvas, ...at);
  stretch(edge, edge, 1, h, 0, edge, edge, h);
  stretch(edge + w - 1, edge, 1, h, edge + w, edge, edge, h);
  stretch(0, edge, size.width, 1, 0, 0, size.width, edge);
  stretch(0, edge + h - 1, size.width, 1, 0, edge + h, size.width, edge);
  const soft = layer(6, size);
  soft.filter = `blur(${sigma / shrink}px)`;
  soft.drawImage(sharp.canvas, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(soft.canvas, edge, edge, w, h, left, top, width, height);
}

/**
 * box를 columns×rows로 줄여 왼쪽 위에 그린 캔버스를 돌려준다.
 * 한 번에 줄이면 브라우저가 픽셀을 띄엄띄엄 읽는다. 반씩 줄여야 모든 픽셀이 평균에 들어간다.
 */
function shrunk(from: Ctx, box: Box, columns: number, rows: number): HTMLCanvasElement {
  const { left, top, width, height } = box;
  const times = Math.log2(Math.sqrt((width * height) / (columns * rows)));
  const halvings = Math.max(0, Math.round(times));
  let [w, h] = [columns * 2 ** halvings, rows * 2 ** halvings];
  let [now, next] = [layer(3, { width: w, height: h }), layer(4, { width: w, height: h })];
  now.drawImage(from.canvas, left, top, width, height, 0, 0, w, h);
  for (; w > columns; [w, h] = [w / 2, h / 2]) {
    next.drawImage(now.canvas, 0, 0, w, h, 0, 0, w / 2, h / 2);
    [now, next] = [next, now];
  }
  return now.canvas;
}

const patterns = new Map<string, HTMLCanvasElement>();
/** 무늬는 한 번만 그려 두고 늘려 쓴다. */
function patternAt(kind: Pattern, stage: Size, turn: number): HTMLCanvasElement {
  const size = patternSize(stage);
  const key = [kind, turn, size.width, size.height].join(' ');
  const known = patterns.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, size);
  const pixels = new Uint8ClampedArray(patternOf(kind, size, turn));
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, size.width, size.height), 0, 0);
  patterns.set(key, canvas);
  return canvas;
}
