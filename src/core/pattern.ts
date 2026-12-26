import type { Effect, Pattern } from './effect';
import { scaleOf, type Size } from './stage';

// 화면에 덮는 무늬. 미리보기와 뽑을 때가 같은 그림을 쓴다.

/** 집중선은 모양 세 가지를 돌려 가며 보여준다. 1초에 다섯 번보다 자주 바꾸면 심하게 번쩍거린다 */
export const LINES = { turns: 3, turnMs: 200 };
export const turnsOf = (kind: Pattern) => (kind === 'lines' ? LINES.turns : 1);
export const turnAt = ({ startMs }: Effect, kind: Pattern, atMs: number) =>
  Math.floor(Math.max(0, atMs - startMs) / LINES.turnMs) % turnsOf(kind);

/** 무늬는 이 크기로 한 번만 그려 두고 늘려 쓴다 */
const SHORT_SIDE = 540;
export const patternSize = (stage: Size): Size => {
  const scale = SHORT_SIDE / 1_080 / scaleOf(stage);
  return { width: Math.round(stage.width * scale), height: Math.round(stage.height * scale) };
};

/** 무늬의 픽셀. 빨강, 초록, 파랑, 진한 정도 순서다 */
export function patternOf(kind: Pattern, { width, height }: Size, turn = 0): Uint8Array {
  const alphaAt = kind === 'edges' ? edgeAt : linesFor(turn, 2 / Math.min(width, height));
  const pixels = new Uint8Array(width * height * 4);
  if (kind === 'lines') pixels.fill(255);
  for (let row = 0; row < height; row++) {
    const y = ((row + 0.5) / height) * 2 - 1;
    for (let column = 0; column < width; column++) {
      const x = ((column + 0.5) / width) * 2 - 1;
      pixels[(row * width + column) * 4 + 3] = Math.round(255 * alphaAt(x, y));
    }
  }
  return pixels;
}

// 아래의 x와 y는 화면 가운데가 0이고 가장자리가 -1과 1이다.

/** 이만큼 벗어난 곳부터 어두워진다. 모서리가 1이다 */
const EDGE_FROM = 0.4;
function edgeAt(x: number, y: number): number {
  const far = Math.min(Math.max((Math.hypot(x, y) / CORNER - EDGE_FROM) / (1 - EDGE_FROM), 0), 1);
  return far * far * (3 - 2 * far);
}

const CORNER = Math.SQRT2;
const SPOKES = 64;
/** 줄이 시작하는 곳. 이보다 안쪽은 비어 있다 */
const INNER = { least: 0.55, most: 0.95 };
/** 모서리에서 줄의 굵기의 절반 */
const HALF = { least: 0.02, most: 0.06 };

/** 가운데를 향해 모이는 쐐기 모양의 줄. px는 픽셀 하나의 크기고, 그만큼 가장자리를 부드럽게 한다 */
function linesFor(turn: number, px: number): (x: number, y: number) => number {
  const random = randomFrom(turn + 1);
  const between = ({ least, most }: typeof INNER) => least + (most - least) * random();
  const spokes = Array.from({ length: SPOKES }, (_, i) => ({
    angle: ((i + 0.2 + 0.6 * random()) / SPOKES) * 2 * Math.PI,
    inner: between(INNER),
    half: between(HALF),
  }));
  return (x, y) => {
    const far = Math.hypot(x, y);
    if (far <= INNER.least) return 0;
    const angle = Math.atan2(y, x) + Math.PI;
    const near = Math.floor((angle / (2 * Math.PI)) * SPOKES);
    let alpha = 0;
    for (let i = near - 1; i <= near + 1; i++) {
      const spoke = spokes[(i + SPOKES) % SPOKES]!;
      if (far <= spoke.inner) continue;
      const half = (spoke.half * (far - spoke.inner)) / (CORNER - spoke.inner);
      const off = Math.abs(Math.sin(angle - spoke.angle)) * far;
      alpha = Math.max(alpha, Math.min(Math.max((half - off) / px + 0.5, 0), 1));
    }
    return alpha;
  };
}

/** 같은 씨앗이면 늘 같은 차례로 나오는 0에서 1 사이의 수 */
function randomFrom(seed: number): () => number {
  let state = seed * 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
