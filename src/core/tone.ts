import { t } from './language';
/** 클립의 색을 바꾸는 값. 적지 않은 것은 그대로다. 밝기, 대비, 채도, 색온도는 -1부터 1까지다 */
export interface Tone {
  filter?: FilterName;
  /** 필터의 세기. 0부터 1까지고, 적지 않으면 1이다 */
  amount?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  /** 0보다 크면 따뜻하게, 작으면 차갑게 */
  warmth?: number;
}

/**
 * 색을 바꾸는 표. 빨강, 초록, 파랑마다 네 칸이고, 칸은 원래의 빨강, 초록, 파랑의 몫과 더할 값(0~1)이다.
 * 미리보기(SVG 필터)와 뽑을 때(FFmpeg)가 같은 표를 쓴다.
 */
export type ColorMatrix = number[];

const SAME: ColorMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
/** 사람 눈이 느끼는 밝기의 몫 */
const [RED, GREEN, BLUE] = [0.213, 0.715, 0.072];

/** 앞의 것을 먼저, 뒤의 것을 나중에 한 결과 */
const then = (first: ColorMatrix, next: ColorMatrix): ColorMatrix =>
  SAME.map((_, i) => {
    const row = i - (i % 4);
    const column = i % 4;
    const mixed = [0, 1, 2].reduce((sum, k) => sum + next[row + k]! * first[k * 4 + column]!, 0);
    return column === 3 ? mixed + next[row + 3]! : mixed;
  });

const scale = (r: number, g: number, b: number, add = 0): ColorMatrix => [
  ...[r, 0, 0, add],
  ...[0, g, 0, add],
  ...[0, 0, b, add],
];
const saturate = (s: number): ColorMatrix =>
  [0, 1, 2].flatMap((row) => [
    ...[RED, GREEN, BLUE].map((part, column) => part * (1 - s) + (row === column ? s : 0)),
    0,
  ]);
const contrast = (c: number) => scale(c, c, c, (1 - c) / 2);

export type FilterName =
  'clear' | 'vivid' | 'mono' | 'noir' | 'warm' | 'cool' | 'film' | 'vintage' | 'night' | 'dream';

export const FILTERS: { name: FilterName; label: string; matrix: ColorMatrix }[] = [
  { name: 'clear', label: t('맑게'), matrix: then(scale(1.08, 1.08, 1.1), saturate(1.12)) },
  { name: 'vivid', label: t('선명하게'), matrix: then(contrast(1.15), saturate(1.4)) },
  { name: 'warm', label: t('따뜻하게'), matrix: then(scale(1.12, 1.02, 0.86), saturate(1.08)) },
  { name: 'cool', label: t('차갑게'), matrix: then(scale(0.88, 1, 1.14), saturate(0.95)) },
  { name: 'film', label: t('필름'), matrix: then(saturate(0.8), scale(0.92, 0.9, 0.84, 0.07)) },
  {
    name: 'vintage',
    label: t('빈티지'),
    matrix: [0.6, 0.35, 0.1, 0.05, 0.3, 0.6, 0.08, 0.03, 0.2, 0.3, 0.4, 0.02],
  },
  { name: 'dream', label: t('뽀얗게'), matrix: then(contrast(0.82), scale(1.08, 1.04, 1.1, 0.03)) },
  { name: 'night', label: t('밤'), matrix: then(scale(0.55, 0.66, 0.95), contrast(1.1)) },
  { name: 'mono', label: t('흑백'), matrix: saturate(0) },
  { name: 'noir', label: t('진한 흑백'), matrix: then(saturate(0), contrast(1.45)) },
];

const mix = (matrix: ColorMatrix, amount: number) =>
  matrix.map((value, i) => SAME[i]! + (value - SAME[i]!) * amount);

/** 색을 바꾸는 표. 바뀌는 것이 없으면 null이다. */
export function matrixOf(tone: Tone | undefined): ColorMatrix | null {
  if (!tone) return null;
  const { filter, amount = 1, brightness = 0, saturation = 0, warmth = 0 } = tone;
  const steps: ColorMatrix[] = [];
  const chosen = FILTERS.find((f) => f.name === filter);
  if (chosen && amount > 0) steps.push(mix(chosen.matrix, amount));
  if (brightness) steps.push(scale(...three(1 + brightness * 0.6)));
  if (tone.contrast) steps.push(contrast(1 + tone.contrast * 0.5));
  if (saturation) steps.push(saturate(1 + saturation));
  if (warmth) steps.push(scale(1 + warmth * 0.2, 1, 1 - warmth * 0.2));
  return steps.length > 0 ? steps.reduce(then) : null;
}

const three = (value: number): [number, number, number] => [value, value, value];
