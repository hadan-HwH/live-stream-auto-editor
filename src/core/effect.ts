import { t } from './language';
import type { Rect } from './panes';
import { scaleOf, type Box, type Size } from './stage';
import type { Span } from './types';

// 장면 위에 씌우는 효과. 미리보기와 뽑을 때가 같은 값을 쓴다.

/** 아래 화면을 바꾸는 것 */
export type Lens = 'blur' | 'mosaic' | 'mono';
/** 한 가지 색을 덮는 것 */
export type Shade = 'fadeOut' | 'fadeIn' | 'flash' | 'dim';
/** 무늬를 덮는 것 */
export type Pattern = 'edges' | 'lines';
export type EffectKind = Lens | Shade | Pattern;

/** 장면과 얹은 화면 위에 씌운 효과. 글자와 채팅은 가리지 않는다. 시각은 편집본의 시각이다 */
export interface Effect extends Span {
  id: number;
  kind: EffectKind;
  /** 정도. 1이 가장 세다 */
  amount: number;
  /** 화면의 일부에만 씌울 때의 자리. 흐리게와 모자이크에만 쓴다 */
  area?: Rect;
  /** 얹은 화면은 그대로 둔다. 뒤를 흐리게 깔고 그 위의 짤은 또렷하게 보여줄 때 쓴다 */
  sparesOver?: boolean;
}

export interface EffectInfo {
  kind: EffectKind;
  label: string;
  /** 정도를 부르는 말 */
  amountName: string;
  /** 처음 정도 */
  amount: number;
}
export const EFFECTS: EffectInfo[] = [
  { kind: 'blur', label: t('흐리게'), amountName: t('흐림 정도'), amount: 0.4 },
  { kind: 'mosaic', label: t('모자이크'), amountName: t('칸 크기'), amount: 0.3 },
  { kind: 'mono', label: t('흑백'), amountName: t('흑백 정도'), amount: 1 },
  { kind: 'fadeOut', label: t('페이드아웃'), amountName: t('어두운 정도'), amount: 1 },
  { kind: 'fadeIn', label: t('페이드인'), amountName: t('어두운 정도'), amount: 1 },
  { kind: 'flash', label: t('번쩍'), amountName: t('밝은 정도'), amount: 1 },
  { kind: 'dim', label: t('어둡게'), amountName: t('어두운 정도'), amount: 0.5 },
  { kind: 'edges', label: t('가장자리 어둡게'), amountName: t('어두운 정도'), amount: 0.8 },
  { kind: 'lines', label: t('집중선'), amountName: t('진한 정도'), amount: 0.9 },
];
export const infoOf = (kind: EffectKind) => EFFECTS.find((e) => e.kind === kind)!;

const LENSES: EffectKind[] = ['blur', 'mosaic', 'mono'];
export const isLens = (effect: Effect): effect is Effect & { kind: Lens } =>
  LENSES.includes(effect.kind);
export const isPattern = (effect: Effect): effect is Effect & { kind: Pattern } =>
  effect.kind === 'edges' || effect.kind === 'lines';
/** 화면을 바꾸는 것을 먼저 하고 그 위에 덮는다. 씌운 순서와 상관없이 집중선이 흐려지지 않는다 */
export const inOrder = (effects: Effect[]) => [
  ...effects.filter(isLens),
  ...effects.filter((effect) => !isLens(effect)),
];
/** 화면의 일부에만 씌울 수 있는지 */
export const hasArea = (kind: EffectKind) => kind === 'blur' || kind === 'mosaic';
/** 장면을 뒤로 물리는 데 많이 쓰는 것. 처음에는 얹은 화면을 그대로 둔다 */
export const isBackdrop = (kind: EffectKind) => LENSES.includes(kind) || kind === 'dim';
/** 처음부터 끝까지 서서히 바뀌는지. 길이를 바꾸면 빠르기가 바뀐다 */
export const isGradual = (kind: EffectKind) =>
  kind === 'fadeOut' || kind === 'fadeIn' || kind === 'flash';

export const FADE_MS = 1_000;
const FLASH_MS = 400;
/** 그 자리에서 효과를 씌울 부분. 페이드아웃은 끝에, 페이드인과 번쩍은 처음에 들어간다 */
export function partFor(kind: EffectKind, { startMs, endMs }: Span): Span {
  if (kind === 'fadeOut') return { startMs: Math.max(startMs, endMs - FADE_MS), endMs };
  if (kind === 'fadeIn') return { startMs, endMs: Math.min(endMs, startMs + FADE_MS) };
  if (kind === 'flash') return { startMs, endMs: Math.min(endMs, startMs + FLASH_MS) };
  return { startMs, endMs };
}

/** 가장 흐릴 때 번지는 폭. 화면의 짧은 쪽이 1080픽셀일 때의 픽셀이다 */
const MOST_BLUR = 60;
/** 흐린 정도(가우시안의 시그마). 막대의 앞쪽에서 조금씩 흐려지게 한다 */
export const sigmaOf = ({ amount }: Effect, stage: Size) =>
  MOST_BLUR * amount ** 1.5 * scaleOf(stage);
/** 많이 흐린 화면은 몇 분의 1로 줄여서 흐려도 똑같아 보인다. 줄인 뒤에도 4픽셀은 번지게 한다 */
export const shrinkFor = (sigma: number) => [8, 4, 2].find((times) => sigma / times >= 4) ?? 1;

/** 모자이크 한 칸의 크기. 화면의 짧은 쪽이 1080픽셀일 때의 픽셀이다 */
const CELL = { least: 12, most: 120 };
/** 모자이크를 가로와 세로로 몇 칸씩 나눌지 */
export function cellsOf({ amount, area }: Effect, stage: Size) {
  const px = (CELL.least + (CELL.most - CELL.least) * amount) * scaleOf(stage);
  const { width, height } = area ?? { width: 1, height: 1 };
  return {
    columns: Math.max(1, Math.round((stage.width * width) / px)),
    rows: Math.max(1, Math.round((stage.height * height) / px)),
  };
}

/** 그 순간에 덮는 색이 얼마나 진한지. 1이면 아래가 보이지 않는다 */
export function coverAt({ kind, amount, startMs, endMs }: Effect, atMs: number): number {
  const passed = Math.min(Math.max((atMs - startMs) / (endMs - startMs), 0), 1);
  if (kind === 'fadeOut') return amount * passed;
  if (kind === 'fadeIn' || kind === 'flash') return amount * (1 - passed);
  return amount;
}
export const coverColor = (kind: EffectKind) =>
  kind === 'flash' || kind === 'lines' ? 'white' : 'black';

/** 일부에만 씌울 때 처음 자리 */
export const FIRST_AREA: Rect = { x: 0.25, y: 0.35, width: 0.5, height: 0.3 };
const LEAST_AREA = 0.04;

/** 씌울 곳. unit픽셀 단위로 맞춘다. 영상의 색은 두 픽셀씩 묶여 있어서 뽑을 때는 2여야 한다 */
export function areaBox(area: Rect | undefined, stage: Size, unit = 1): Box {
  if (!area) return { left: 0, top: 0, ...stage };
  const fit = (px: number) => unit * Math.round(px / unit);
  const [left, top] = [fit(area.x * stage.width), fit(area.y * stage.height)];
  const width = Math.max(unit, fit((area.x + area.width) * stage.width) - left);
  const height = Math.max(unit, fit((area.y + area.height) * stage.height) - top);
  return { left, top, width, height };
}

/** 자리를 끌어 옮긴다. dx와 dy는 화면에 대한 비율이다 */
export const movedArea = (area: Rect, dx: number, dy: number): Rect => ({
  ...area,
  x: within(area.x + dx, 0, 1 - area.width),
  y: within(area.y + dy, 0, 1 - area.height),
});

/** 가운데를 그대로 두고 크기를 바꾼다. 화면 밖으로 나가면 안으로 민다 */
export function sizedArea(area: Rect, { width = area.width, height = area.height }): Rect {
  const [w, h] = [within(width, LEAST_AREA, 1), within(height, LEAST_AREA, 1)];
  const x = area.x + (area.width - w) / 2;
  const y = area.y + (area.height - h) / 2;
  return { x: within(x, 0, 1 - w), y: within(y, 0, 1 - h), width: w, height: h };
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
/** 모서리를 끌어 크기를 바꾼다. 맞은편 모서리는 그대로다 */
export function resizedArea(area: Rect, corner: Corner, dx: number, dy: number): Rect {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const x = corner.endsWith('w') ? within(area.x + dx, 0, right - LEAST_AREA) : area.x;
  const y = corner.startsWith('n') ? within(area.y + dy, 0, bottom - LEAST_AREA) : area.y;
  const toX = corner.endsWith('e') ? within(right + dx, area.x + LEAST_AREA, 1) : right;
  const toY = corner.startsWith('s') ? within(bottom + dy, area.y + LEAST_AREA, 1) : bottom;
  return { x, y, width: tidy(toX - x), height: tidy(toY - y) };
}

const within = (value: number, min: number, max: number) =>
  tidy(Math.min(Math.max(value, min), max));
const tidy = (value: number) => Math.round(value * 10_000) / 10_000;
