import { t } from './language';
import type { Span } from './types';

/** 글자의 모양 */
export interface TextStyle {
  font: string;
  /** 글자 크기. 화면의 짧은 쪽이 1080픽셀일 때의 픽셀이다 */
  size: number;
  isBold: boolean;
  color: string;
  /** 비워 두면 가운데 */
  align?: 'left' | 'right';
  /** 외곽선의 색. 비워 두면 없다 */
  stroke?: string;
  /** 외곽선의 굵기. 글자 크기에 대한 비율이다 */
  strokeWidth?: number;
  /** 글자 뒤에 까는 색. 비워 두면 없다 */
  box?: string;
  hasShadow?: boolean;
  /** 말하고 있는 낱말의 색. 비워 두면 강조하지 않는다 */
  highlight?: string;
  /** 기울인 각도 */
  tilt?: number;
  /** 나타나고 사라지는 모습 */
  entrance?: 'fade' | 'pop' | 'rise';
}

/** 화면 위에 얹은 글자. 시각은 편집본의 시각이다 */
export interface TextBlock extends Span {
  id: number;
  text: string;
  /** 받아쓴 말로 만든 자막. 모양과 자리를 한꺼번에 바꾼다 */
  isCaption?: boolean;
  /** 사람이 글을 고친 자막. AI가 바꾸지 못한다 */
  byHand?: boolean;
  /** 낱말마다 말하기 시작하는 때. 글자가 나타나고 몇 밀리초 뒤인지 적는다 */
  beats?: number[];
  style: TextStyle;
  /** 글자 덩어리의 가운데. 화면의 너비와 높이에 대한 비율이다 */
  x: number;
  y: number;
}

export type NewText = Omit<TextBlock, 'id'>;

export const DEFAULT_FONT = 'Apple SD Gothic Neo';
export const DEFAULT_STYLE: TextStyle = {
  font: DEFAULT_FONT,
  size: 88,
  isBold: true,
  color: '#ffffff',
  stroke: '#000000',
  strokeWidth: 0.14,
};
/** 나타나고 사라지는 데 걸리는 시간 */
export const ENTRANCE_MS = 200;

export interface TextLook {
  name: string;
  /** 견본에 적는 글 */
  sample: string;
  style: TextStyle;
}

const plain = { font: DEFAULT_FONT, isBold: true } as const;
/** 골라 쓰는 글자 모양 */
export const TEXT_LOOKS: TextLook[] = [
  { name: t('기본'), sample: t('기본'), style: DEFAULT_STYLE },
  {
    name: t('노란 자막'),
    sample: t('실화냐'),
    style: { ...plain, size: 96, color: '#ffe14d', stroke: '#000000', strokeWidth: 0.16 },
  },
  {
    name: t('검은 상자'),
    sample: t('오늘의 하이라이트'),
    style: { ...plain, size: 68, color: '#ffffff', box: '#000000cc' },
  },
  {
    name: t('흰 상자'),
    sample: t('잠깐만요'),
    style: { ...plain, size: 68, color: '#111111', box: '#fffffff2' },
  },
  {
    name: t('빨간 강조'),
    sample: t('경악'),
    style: { ...plain, size: 120, color: '#ff3b3b', stroke: '#ffffff', strokeWidth: 0.16 },
  },
  {
    name: t('노란 상자'),
    sample: t('레전드'),
    style: { ...plain, size: 76, color: '#111111', box: '#ffd60aff', tilt: -4 },
  },
  {
    name: t('파란 강조'),
    sample: t('여기 주목'),
    style: { ...plain, size: 92, color: '#7fd4ff', stroke: '#0b2a4a', strokeWidth: 0.16 },
  },
  {
    name: t('그림자'),
    sample: t('그 순간'),
    style: { ...plain, size: 84, color: '#ffffff', hasShadow: true },
  },
];

/** 자막에 처음 쓰는 모양 */
export const CAPTION_STYLE: TextStyle = { ...DEFAULT_STYLE, size: 76 };
export const CAPTION_PLACE = { x: 0.5, y: 0.74 };

export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);

/** 글자가 달라 보이는 동안. lit는 강조할 낱말의 번호고, 강조하지 않으면 null이다 */
export interface TextState extends Span {
  lit: number | null;
}

/** 말하는 낱말을 강조하면 낱말마다, 아니면 통째로 하나다. */
export function statesOf({ text, startMs, endMs, beats, style }: TextBlock): TextState[] {
  const count = wordsIn(text).length;
  if (!style.highlight || count === 0) return [{ startMs, endMs, lit: null }];
  const lengthMs = endMs - startMs;
  // 글을 고쳐서 낱말 수가 달라졌으면 고르게 나눈다.
  const starts =
    beats?.length === count
      ? beats
      : Array.from({ length: count }, (_, i) => Math.round((lengthMs * i) / count));
  return starts
    .map((from, lit) => ({
      startMs: startMs + (lit === 0 ? 0 : Math.min(from, lengthMs)),
      endMs: startMs + Math.min(starts[lit + 1] ?? lengthMs, lengthMs),
      lit,
    }))
    .filter((state) => state.startMs < state.endMs);
}

/** 글자가 나타나고 사라지는 동안의 모습. dy는 화면 높이에 대한 비율이고, 아래로 옮긴 만큼이다 */
export function entranceAt({ startMs, endMs, style }: TextBlock, atMs: number) {
  if (!style.entrance) return { opacity: 1, scale: 1, dy: 0 };
  const ratio = (ms: number) => Math.min(Math.max(ms / ENTRANCE_MS, 0), 1);
  const [shown, left] = [ratio(atMs - startMs), ratio(endMs - atMs)];
  const rest = (1 - shown) ** 2;
  return {
    opacity: Math.min(shown, left),
    scale: style.entrance === 'pop' ? 1 - 0.4 * rest : 1,
    dy: style.entrance === 'rise' ? 0.04 * rest : 0,
  };
}

const STEP_MS = 33;

/**
 * 글자를 그린 그림이 달라지는 순간마다 나눈 구간. 뽑을 때 구간마다 그림을 한 장 그린다.
 * others는 글자와 함께 그릴 다른 것이 그대로인 동안이다.
 */
export function momentsOf(texts: TextBlock[], lengthMs: number, others: Span[] = []): Span[] {
  const points = new Set(others.flatMap(({ startMs, endMs }) => [startMs, endMs]));
  for (const block of texts) {
    for (const { startMs, endMs } of statesOf(block)) points.add(startMs).add(endMs);
    if (!block.style.entrance) continue;
    for (let ms = STEP_MS; ms < ENTRANCE_MS + STEP_MS; ms += STEP_MS) {
      points.add(Math.min(block.startMs + ms, block.endMs));
      points.add(Math.max(block.endMs - ms, block.startMs));
    }
  }
  const sorted = [...points, lengthMs].filter((ms) => ms <= lengthMs).sort((a, b) => a - b);
  return sorted.flatMap((startMs, i) => {
    const endMs = sorted[i + 1] ?? startMs;
    const isShown = [...texts, ...others].some((t) => t.startMs <= startMs && startMs < t.endMs);
    return startMs < endMs && isShown ? [{ startMs, endMs }] : [];
  });
}
