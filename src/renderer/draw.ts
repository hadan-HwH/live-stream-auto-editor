import type { Board, Framing } from '@/core/edit';
import { paneBox } from '@/core/panes';
import { alphaAt, blendMsOf, shownMs, type Playing } from '@/core/play';
import { BLUR, boxOf, motionAt, type Box, type Size, type TransitionKind } from '@/core/stage';
import { lengthOf } from '@/core/timeline';
import { matrixOf } from '@/core/tone';
import { drawChat } from './draw-chat';
import { drawText } from './draw-text';
import { drawEffects } from './effects';
import { layer, type Ctx } from './layers';
import { toneFilter } from './tone-filter';

// 한 순간의 화면을 캔버스에 그린다. 뽑을 때(src/main/short-graph.ts)와 같은 모습이어야 한다.

export interface Picture extends Size {
  image: CanvasImageSource;
}

interface Sources {
  pictureOf: (item: Playing) => Picture | null;
  /** 그 순간에 떠 있는 채팅. 오래된 것부터 */
  chatOf: (item: Playing) => string[];
}

export function drawBoard(
  ctx: Ctx,
  stage: Size,
  board: Board,
  editMs: number,
  playing: Playing[],
  { pictureOf, chatOf }: Sources,
) {
  ctx.reset();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, stage.width, stage.height);
  const main = playing.find((p) => p.layer === 'main');
  const tail = playing.find((p) => p.layer === 'tail');
  const { background } = board.canvas;
  const base = (to: Ctx, item: Playing) => drawBase(to, stage, item, pictureOf(item), background);
  if (main && tail) {
    const [from, to] = [layer(0, stage), layer(1, stage)];
    for (const under of [from, to]) under.fillRect(0, 0, stage.width, stage.height);
    base(from, tail);
    base(to, main);
    const progress = main.passedMs / blendMsOf(main.clip);
    blend(ctx, stage, from.canvas, to, main.clip.transition!.kind, progress);
  } else if (main) base(ctx, main);
  const nowMs = shownMs(board, editMs);
  const cover = (isUnderOver: boolean) => {
    const effects = board.effects.filter((effect) => Boolean(effect.sparesOver) === isUnderOver);
    drawEffects(ctx, stage, effects, nowMs);
  };
  cover(true);
  for (const item of playing) {
    if (item.layer === 'over') drawOver(ctx, stage, item, pictureOf(item));
  }
  cover(false);
  if (main?.clip.chat) drawChat(ctx, main.clip.chat, chatOf(main), stage);
  for (const block of board.texts) {
    if (block.startMs <= nowMs && nowMs < block.endMs) drawText(ctx, block, stage, nowMs);
  }
}

/** 이어진 화면 한 장. 움직임은 배경까지 화면 전체에 준다 */
function drawBase(
  ctx: Ctx,
  stage: Size,
  { clip, passedMs }: Playing,
  picture: Picture | null,
  background: string,
) {
  if (!picture) return;
  const { framing, panes, tone, motion } = clip;
  const filter = toneFilter(matrixOf(tone));
  ctx.save();
  move(ctx, { left: 0, top: 0, ...stage }, motionAt(motion, passedMs, lengthOf(clip)));
  if (panes) {
    ctx.fillStyle = background === 'blur' ? '#000' : background;
    ctx.fillRect(0, 0, stage.width, stage.height);
    for (const pane of panes) {
      const { seen, box } = paneBox(pane, picture, stage);
      // 이은 곳에 배경이 비치지 않게 픽셀에 맞춘다.
      const [left, top] = [Math.round(seen.left), Math.round(seen.top)];
      const right = Math.round(seen.left + seen.width);
      const bottom = Math.round(seen.top + seen.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, right - left, bottom - top);
      ctx.clip();
      put(ctx, picture, box, {}, filter);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  const box = boxOf(framing, picture, stage);
  const isWhole =
    box.left <= 0.5 &&
    box.top <= 0.5 &&
    box.left + box.width >= stage.width - 0.5 &&
    box.top + box.height >= stage.height - 0.5;
  if (!isWhole && background === 'blur') drawBlur(ctx, stage, framing, picture, filter);
  else if (!isWhole) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, stage.width, stage.height);
  }
  put(ctx, picture, box, framing, filter);
  ctx.restore();
}

/** 얹은 화면. 움직임은 차지한 자리 안에서만 준다 */
function drawOver(ctx: Ctx, stage: Size, { clip, passedMs }: Playing, picture: Picture | null) {
  if (!picture) return;
  const { framing, tone, motion } = clip;
  const box = boxOf(framing, picture, stage);
  ctx.save();
  ctx.globalAlpha = alphaAt(clip, passedMs);
  if (motion) {
    const left = Math.max(0, box.left);
    const top = Math.max(0, box.top);
    const seen = {
      left,
      top,
      width: Math.min(stage.width, box.left + box.width) - left,
      height: Math.min(stage.height, box.top + box.height) - top,
    };
    ctx.beginPath();
    ctx.rect(seen.left, seen.top, seen.width, seen.height);
    ctx.clip();
    move(ctx, seen, motionAt(motion, passedMs, lengthOf(clip)));
  }
  put(ctx, picture, box, framing, toneFilter(matrixOf(tone)));
  ctx.restore();
}

function move(ctx: Ctx, box: Box, { zoom, dx, dy }: ReturnType<typeof motionAt>) {
  if (zoom === 1 && dx === 0 && dy === 0) return;
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  ctx.translate(x + dx * box.width, y + dy * box.height);
  ctx.scale(zoom, zoom);
  ctx.translate(-x, -y);
}

/** 뒤집고 돌려서 자리에 놓는다. */
function put(
  ctx: Ctx,
  picture: Picture,
  box: Box,
  { turn, mirror }: Pick<Framing, 'turn' | 'mirror'>,
  filter: string,
) {
  const isSideways = turn === 90 || turn === 270;
  const [w, h] = isSideways ? [box.height, box.width] : [box.width, box.height];
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.filter = filter;
  ctx.translate(box.left + box.width / 2, box.top + box.height / 2);
  ctx.rotate(((turn ?? 0) * Math.PI) / 180);
  if (mirror) ctx.scale(-1, 1);
  ctx.drawImage(picture.image, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawBlur(ctx: Ctx, stage: Size, framing: Framing, picture: Picture, filter: string) {
  const { shrink, sigma, margin } = BLUR;
  // 뽑을 때는 짧은 쪽이 1080인 화면을 줄인다. 미리보기 화면이 작아도 같은 만큼 흐려야 한다.
  const scale = 1_080 / Math.min(stage.width, stage.height) / shrink;
  const inner = { width: stage.width * scale, height: stage.height * scale };
  const around = { width: inner.width + 2 * margin, height: inner.height + 2 * margin };
  const small = layer(2, { width: Math.ceil(around.width), height: Math.ceil(around.height) });
  const { zoom: _, y: __, ...plain } = framing;
  const behind: Framing = { ...plain, fit: 'fill', x: 0.5 };
  const isPlain = filter === 'none';
  const blurred = `${isPlain ? '' : `${filter} `}blur(${sigma}px)`;
  put(small, picture, boxOf(behind, picture, around), behind, blurred);
  ctx.drawImage(
    small.canvas,
    ...([margin, margin, inner.width, inner.height] as const),
    ...([0, 0, stage.width, stage.height] as const),
  );
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/** FFmpeg의 xfade와 같은 식이다. progress는 0에서 1로 간다 */
function blend(
  ctx: Ctx,
  { width, height }: Size,
  from: HTMLCanvasElement,
  toLayer: Ctx,
  kind: TransitionKind,
  progress: number,
) {
  const to = toLayer.canvas;
  const left = 1 - progress;
  const lay = (image: HTMLCanvasElement, alpha: number, x = 0, y = 0) => {
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, x, y);
  };
  ctx.save();
  if (kind === 'fade') {
    lay(from, 1);
    lay(to, progress);
  } else if (kind === 'black' || kind === 'white') {
    ctx.fillStyle = kind;
    ctx.fillRect(0, 0, width, height);
    lay(from, left * smooth(0.8, 1, left));
    lay(to, progress * (1 - smooth(0.2, 1, left)));
  } else if (kind === 'slide') {
    lay(from, 1, -progress * width);
    lay(to, 1, left * width);
  } else if (kind === 'rise') {
    lay(from, 1, 0, -progress * height);
    lay(to, 1, 0, left * height);
  } else if (kind === 'wipe') {
    lay(from, 1);
    ctx.beginPath();
    ctx.rect(left * width, 0, width, height);
    ctx.clip();
    lay(to, 1);
  } else {
    lay(from, 1);
    const radius = Math.hypot(width / 2, height / 2);
    const mask = toLayer.createRadialGradient(
      ...([width / 2, height / 2, 0] as const),
      ...([width / 2, height / 2, radius] as const),
    );
    for (let i = 0; i <= 16; i++) {
      const alpha = 1 - smooth(0, 1, i / 16 + (left - 0.5) * 3);
      mask.addColorStop(i / 16, `rgb(0 0 0 / ${alpha})`);
    }
    toLayer.globalCompositeOperation = 'destination-in';
    toLayer.fillStyle = mask;
    toLayer.fillRect(0, 0, width, height);
    lay(to, 1);
  }
  ctx.restore();
}
