import { t } from './language';
import type { Box, Size } from './stage';

// 방송 화면에서 게임과 캠을 따로 잘라 세로 화면에 나눠 놓는다. 미리보기와 뽑을 때가 같은 값을 쓴다.

/** 네모. 전체에 대한 비율이다 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 원본의 한 곳을 잘라 화면의 한 곳에 놓은 조각 */
export interface Pane {
  /** 원본에서 볼 곳 */
  from: Rect;
  /** 화면에 놓을 자리. from과 모양이 다르면 from에서 넘치는 곳이 잘린다 */
  to: Rect;
}

/** 조각의 이름. 캠이 뒤에 있어서 위에 보인다 */
export const PANE_NAMES = [t('게임'), t('캠')] as const;
const CAM = 1;

export type Split = 'camTop' | 'camBottom' | 'camCorner';
export const SPLITS: [split: Split, label: string][] = [
  ['camTop', t('캠 위')],
  ['camBottom', t('캠 아래')],
  ['camCorner', t('캠 작게')],
];

/** 캠이 차지하는 크기. 위나 아래면 화면 높이에, 작게 띄우면 화면 너비에 대한 비율이다 */
export const CAM_SIZE = { min: 0.2, max: 0.6 };
const FIRST_SIZE: Record<Split, number> = { camTop: 0.35, camBottom: 0.35, camCorner: 0.45 };
const CORNER = { x: 0.04, y: 0.05, shape: 16 / 9 };
/** 처음에 보여 줄 곳. 캠은 왼쪽 아래 구석에 두는 방송이 많다. 맞지 않으면 사람이 옮긴다 */
const FIRST_LOOK = [
  { x: 0.5, y: 0.5, width: 1 },
  { x: 0, y: 1, width: 0.25 },
];
const MIN_WIDTH = 0.04;

/** 원본에서 볼 곳: 가운데와 너비. 높이는 놓을 자리의 모양을 따른다 */
interface Look {
  x: number;
  y: number;
  width: number;
}

const placesOf = (split: Split, size: number, stage: Size): [Rect, Rect] => {
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  if (split === 'camCorner') {
    const height = (size * stage.width) / CORNER.shape / stage.height;
    return [whole, { x: CORNER.x, y: CORNER.y, width: size, height: tidy(height) }];
  }
  const rest = tidy(1 - size);
  return split === 'camTop'
    ? [
        { ...whole, y: size, height: rest },
        { ...whole, height: size },
      ]
    : [
        { ...whole, height: rest },
        { ...whole, y: rest, height: size },
      ];
};

/** 나눠 놓는다. 앞서 맞춰 둔 것이 있으면 원본에서 보던 곳을 그대로 본다. */
export function splitPanes(split: Split, picture: Size, stage: Size, last?: Pane[]): Pane[] {
  const size = last && splitOf(last) === split ? camSizeOf(last) : FIRST_SIZE[split];
  return arrange(placesOf(split, size, stage), picture, stage, last);
}

export function resizeCam(panes: Pane[], size: number, picture: Size, stage: Size): Pane[] {
  const split = splitOf(panes)!;
  const [game, cam] = placesOf(split, size, stage);
  // 떠 있는 캠은 사람이 옮겨 둔 자리에서 커진다.
  const { x, y } = split === 'camCorner' ? panes[CAM]!.to : cam;
  const inside = {
    ...cam,
    x: Math.min(x, tidy(1 - cam.width)),
    y: Math.min(y, tidy(1 - cam.height)),
  };
  return arrange([game, inside], picture, stage, panes);
}

const arrange = (places: Rect[], picture: Size, stage: Size, last?: Pane[]): Pane[] =>
  places.map((to, i) => {
    const before = last?.[i];
    if (!before) return aim({ from: to, to }, picture, stage, FIRST_LOOK[i]!);
    const { x, y, width, height } = before.from;
    // 가장 크게 보고 있었으면 자리의 모양이 바뀌어도 가장 크게 본다.
    const isMost = Math.max(width, height) >= 0.999;
    const look = { x: x + width / 2, y: y + height / 2, width: isMost ? 1 : width };
    return aim({ ...before, to }, picture, stage, look);
  });

export const splitOf = (panes: Pane[] | undefined): Split | undefined => {
  const cam = panes?.[CAM]?.to;
  if (!cam) return undefined;
  if (cam.width < 1) return 'camCorner';
  return cam.y === 0 ? 'camTop' : 'camBottom';
};
export const camSizeOf = (panes: Pane[]): number => {
  const { width, height } = panes[CAM]!.to;
  return width < 1 ? width : height;
};

/** 화면에서 보이는 자리와, 그 자리에 맞춰 키운 원본 전체의 자리 */
export function paneBox({ from, to }: Pane, picture: Size, stage: Size): { seen: Box; box: Box } {
  const seen = {
    left: to.x * stage.width,
    top: to.y * stage.height,
    width: to.width * stage.width,
    height: to.height * stage.height,
  };
  const scale = Math.max(
    seen.width / (from.width * picture.width),
    seen.height / (from.height * picture.height),
  );
  const [width, height] = [picture.width * scale, picture.height * scale];
  const left = seen.left + seen.width / 2 - (from.x + from.width / 2) * width;
  const top = seen.top + seen.height / 2 - (from.y + from.height / 2) * height;
  return { seen, box: { left, top, width, height } };
}

/** 원본에서 진짜로 보이는 곳. 넘쳐서 잘린 곳을 뺀 것이다 */
export function seenFrom(pane: Pane, picture: Size, stage: Size): Rect {
  const { seen, box } = paneBox(pane, picture, stage);
  return {
    x: tidy((seen.left - box.left) / box.width),
    y: tidy((seen.top - box.top) / box.height),
    width: tidy(seen.width / box.width),
    height: tidy(seen.height / box.height),
  };
}

/** 원본에서 볼 곳을 옮기고 키운다. 원본 밖으로는 나가지 않는다. */
export function aim(pane: Pane, picture: Size, stage: Size, look: Look): Pane {
  const { to } = pane;
  /** 볼 곳의 너비 1에 높이가 얼마인지 */
  const tall =
    ((to.height * stage.height) / (to.width * stage.width)) * (picture.width / picture.height);
  const width = Math.min(Math.max(look.width, MIN_WIDTH), 1, 1 / tall);
  const height = width * tall;
  const from = {
    x: tidy(Math.min(Math.max(look.x - width / 2, 0), 1 - width)),
    y: tidy(Math.min(Math.max(look.y - height / 2, 0), 1 - height)),
    width: tidy(width),
    height: tidy(height),
  };
  return { ...pane, from };
}

/** 화면에서 dx, dy만큼 끈다. 떠 있는 조각은 자리가, 아니면 안에 보이는 곳이 움직인다. */
export function slidPane(pane: Pane, picture: Size, stage: Size, dx: number, dy: number): Pane {
  const { to } = pane;
  if (to.width < 1) {
    const inside = (at: number, size: number) => tidy(Math.min(Math.max(at, 0), 1 - size));
    const x = inside(to.x + dx / stage.width, to.width);
    const y = inside(to.y + dy / stage.height, to.height);
    return { ...pane, to: { ...to, x, y } };
  }
  const { box } = paneBox(pane, picture, stage);
  const { x, y, width, height } = seenFrom(pane, picture, stage);
  const look = { x: x + width / 2 - dx / box.width, y: y + height / 2 - dy / box.height, width };
  return aim(pane, picture, stage, look);
}

const tidy = (value: number) => Math.round(value * 10_000) / 10_000;
