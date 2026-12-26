import { t } from './language';
import type { Canvas, Framing } from './edit';

// 화면의 어디에 무엇을 그릴지 계산한다. 미리보기와 뽑을 때가 같은 값을 쓴다.

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  left: number;
  top: number;
}

export type Ratio = '9:16' | '16:9' | '1:1' | '4:5';
export const RATIOS: [ratio: Ratio, label: string][] = [
  ['9:16', t('세로 9:16')],
  ['16:9', t('가로 16:9')],
  ['1:1', t('정사각형 1:1')],
  ['4:5', t('세로 4:5')],
];

/** 만들 영상의 크기. 짧은 쪽이 shortSide가 된다 */
export function sizeOf({ ratio }: Canvas, shortSide: number): Size {
  const [w, h] = ratio.split(':').map(Number) as [number, number];
  const unit = shortSide / Math.min(w, h);
  // 영상은 가로와 세로가 짝수여야 한다.
  return { width: 2 * Math.round((w * unit) / 2), height: 2 * Math.round((h * unit) / 2) };
}

/** 글자 크기를 화면에 맞춘다. 크기는 짧은 쪽이 1080픽셀일 때의 픽셀로 적는다 */
export const scaleOf = ({ width, height }: Size) => Math.min(width, height) / 1_080;

/** 클립이 화면에서 차지하는 자리. 화면보다 크면 넘치는 곳이 잘린다. */
export function boxOf(framing: Framing, picture: Size, stage: Size): Box {
  const { fit, x, y = 0.5, zoom = 1, turn } = framing;
  const isSideways = turn === 90 || turn === 270;
  const [w, h] = isSideways ? [picture.height, picture.width] : [picture.width, picture.height];
  const ratios = [stage.width / w, stage.height / h] as const;
  const scale = (fit === 'fill' ? Math.max(...ratios) : Math.min(...ratios)) * zoom;
  const [width, height] = [w * scale, h * scale];
  return { left: (stage.width - width) * x, top: (stage.height - height) * y, width, height };
}

/** 화면을 dx, dy만큼 끌어 옮긴다. 가운데에서 nearPx 안이면 가운데에 붙는다. */
export function slid(
  framing: Framing,
  picture: Size,
  stage: Size,
  dx: number,
  dy: number,
  nearPx = 0,
): Framing {
  const box = boxOf(framing, picture, stage);
  const x = slideTo(framing.x, box.width, stage.width, dx, nearPx);
  const y = slideTo(framing.y ?? 0.5, box.height, stage.height, dy, nearPx);
  const { y: _, ...rest } = framing;
  return { ...rest, x, ...(y !== 0.5 && { y }) };
}

function slideTo(now: number, size: number, stage: number, by: number, nearPx: number): number {
  const spare = stage - size;
  // 크기가 화면과 같으면 옮길 데가 없다.
  if (Math.abs(spare) < 1) return now;
  const to = now + by / spare;
  if (Math.abs((to - 0.5) * spare) <= nearPx) return 0.5;
  // 화면보다 크면 빈 곳이 생기지 않게, 작으면 가운데가 화면 안에 있게 한다.
  const [a, b] = spare < 0 ? [0, 1] : [-size / 2 / spare, (stage - size / 2) / spare];
  return Math.round(Math.min(Math.max(to, a!), b!) * 1_000) / 1_000;
}

/** 흐린 배경은 화면을 이만큼 줄여서 만든다. 흐리게 할 거라 줄여도 티가 나지 않는다 */
export const BLUR = { shrink: 8, sigma: 6, margin: 18 };

/** 클립이 보이는 동안의 움직임 */
export type Motion = 'zoomIn' | 'zoomOut' | 'punch' | 'shake';
export const MOTIONS: [motion: Motion, label: string][] = [
  ['zoomIn', t('천천히 확대')],
  ['zoomOut', t('천천히 축소')],
  ['punch', t('쿵 확대')],
  ['shake', t('흔들기')],
];

export const SLOW_ZOOM = 0.2;
export const PUNCH = { zoom: 0.25, ms: 150 };
/** 흔들 때 키우는 만큼, 옆과 위아래로 움직이는 폭(화면에 대한 비율)과 1초에 흔드는 횟수 */
export const SHAKE = { zoom: 0.06, x: 0.028, y: 0.022, perSecondX: 9, perSecondY: 7 };

export interface Move {
  /** 화면 가운데를 기준으로 키운 만큼 */
  zoom: number;
  /** 옮긴 만큼. 화면의 너비와 높이에 대한 비율이다 */
  dx: number;
  dy: number;
}

/** 클립이 시작하고 atMs가 지났을 때의 움직임 */
export function motionAt(motion: Motion | undefined, atMs: number, lengthMs: number): Move {
  const ratio = Math.min(Math.max(atMs / lengthMs, 0), 1);
  const still = { zoom: 1, dx: 0, dy: 0 };
  if (motion === 'zoomIn') return { ...still, zoom: 1 + SLOW_ZOOM * ratio };
  if (motion === 'zoomOut') return { ...still, zoom: 1 + SLOW_ZOOM * (1 - ratio) };
  if (motion === 'punch') {
    const left = 1 - Math.min(Math.max(atMs / PUNCH.ms, 0), 1);
    return { ...still, zoom: 1 + PUNCH.zoom * (1 - left * left) };
  }
  if (motion === 'shake') {
    const turns = (atMs / 1_000) * 2 * Math.PI;
    return {
      zoom: 1 + SHAKE.zoom,
      dx: SHAKE.x * Math.sin(turns * SHAKE.perSecondX),
      dy: SHAKE.y * Math.sin(turns * SHAKE.perSecondY + 1),
    };
  }
  return still;
}

/** 앞 클립에서 넘어오는 모습 */
export type TransitionKind = 'fade' | 'black' | 'white' | 'slide' | 'rise' | 'wipe' | 'circle';
export const TRANSITIONS: [kind: TransitionKind, label: string][] = [
  ['fade', t('서서히')],
  ['black', t('검은 화면')],
  ['white', t('번쩍')],
  ['slide', t('왼쪽으로 밀기')],
  ['rise', t('위로 밀기')],
  ['wipe', t('닦아 내기')],
  ['circle', t('동그랗게')],
];
export interface Transition {
  kind: TransitionKind;
  ms: number;
}
export const MAX_TRANSITION_MS = 2_000;
