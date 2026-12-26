import {
  areaBox,
  cellsOf,
  coverColor,
  isLens,
  isPattern,
  shrinkFor,
  sigmaOf,
  type Effect,
  type Lens,
} from '@/core/effect';
import { LINES, patternSize, turnsOf } from '@/core/pattern';
import type { Size } from '@/core/stage';
import type { PatternInput } from './short-graph';

// 장면 위에 씌운 효과를 FFmpeg의 필터로 바꿔 적는다.
// 미리보기(src/renderer/effects.ts)와 같은 모습이어야 한다.

interface Shown {
  stage: Size;
  fps: number;
  /** 편집본의 화면 수 */
  total: number;
  /** 편집본의 몇 번째 화면부터 몇 장에 씌울지 */
  from: number;
  frames: number;
  /** 편집본의 끝에서 잘리지 않았다면 몇 장인지. 서서히 바뀌는 빠르기는 이 길이로 센다 */
  whole: number;
}

interface Names {
  /** 필터 사이의 이름이 겹치지 않게 붙이는 것 */
  key: string;
  /** 효과를 씌울 화면과 씌운 화면의 이름 */
  under: string;
  out: string;
}

/** 효과 하나를 씌운다. draw는 무늬를 입력으로 더하고 몇 번째 입력인지 돌려준다. */
export function effectOn(
  effect: Effect,
  shown: Shown,
  names: Names,
  draw: (pattern: PatternInput) => number,
): string[] {
  if (isLens(effect)) return changed(effect, shown, names);
  const { stage, fps, from, frames, whole } = shown;
  const { key, under, out } = names;
  const { kind, amount } = effect;
  const size = `${stage.width}:${stage.height}`;
  const steps = isPattern(effect)
    ? [
        `[${draw({ kind: effect.kind, size: patternSize(stage) })}:v:0]scale=${size}:flags=bilinear`,
        'format=yuva420p',
        `lutyuv=a=val*${amount}`,
        `loop=loop=-1:size=${turnsOf(effect.kind)}`,
        `settb=${LINES.turnMs}/1000`,
        'setpts=N',
        `fps=${fps}`,
      ]
    : [
        `color=c=${coverColor(kind)}@${amount}:s=${size.replace(':', 'x')}:r=${fps}`,
        'format=yuva420p',
        ...(kind === 'fadeOut' ? [`fade=t=in:s=0:n=${whole}:alpha=1`] : []),
        ...(kind === 'fadeIn' || kind === 'flash' ? [`fade=t=out:s=0:n=${whole}:alpha=1`] : []),
      ];
  const late = `setpts=PTS+${from}/(${fps}*TB)`;
  return [
    `${[...steps, `trim=end_frame=${frames}`, late].join(',')}[${key}]`,
    `${under}[${key}]overlay=eof_action=pass:format=yuv420${out}`,
  ];
}

/**
 * 효과를 씌울 화면만 떼어 바꾸고 다시 잇는다.
 * 나머지 화면은 그대로 지나가서, 긴 영상에 짧게 씌우면 뽑는 시간이 거의 늘지 않는다.
 */
function changed(
  effect: Effect & { kind: Lens },
  { stage, fps, total, from, frames }: Shown,
  { key, under, out }: Names,
): string[] {
  const name = (part: string) => `[${key}${part}]`;
  const parts = [
    { from: 0, to: from },
    { from, to: from + frames, isChanged: true },
    { from: from + frames, to: total },
  ].filter((part) => part.from < part.to);
  if (parts.length === 1) return lensOn(effect, stage, { key, under, out });
  return [
    `${under}split=${parts.length}${parts.map((_, i) => name(`p${i}`)).join('')}`,
    ...parts.flatMap((part, i) => {
      const cut = `trim=start_frame=${part.from}:end_frame=${part.to},setpts=PTS-STARTPTS`;
      const [piece, done] = [name(`c${i}`), name(`d${i}`)];
      if (!part.isChanged) return [`${name(`p${i}`)}${cut},fps=${fps}${done}`];
      return [
        `${name(`p${i}`)}${cut},fps=${fps}${piece}`,
        ...lensOn(effect, stage, { key, under: piece, out: done }),
      ];
    }),
    `${parts.map((_, i) => name(`d${i}`)).join('')}concat=n=${parts.length}:v=1:a=0,fps=${fps}${out}`,
  ];
}

function lensOn(
  effect: Effect & { kind: Lens },
  stage: Size,
  { key, under, out }: Names,
): string[] {
  const box = areaBox(effect.area, stage, 2);
  const { left, top, width, height } = box;
  const lens = lensOf(effect, stage, box).join(',');
  if (!effect.area) return [`${under}${lens}${out}`];
  const [around, inside, done] = ['a', 'i', 'o'].map((part) => `[${key}${part}]`);
  return [
    `${under}split${around}${inside}`,
    `${inside}crop=${width}:${height}:${left}:${top},${lens}${done}`,
    `${around}${done}overlay=${left}:${top}:format=yuv420${out}`,
  ];
}

function lensOf(effect: Effect & { kind: Lens }, stage: Size, { width, height }: Size): string[] {
  const back = (flags: string) => [`scale=${width}:${height}:flags=${flags}`, 'format=yuv420p'];
  if (effect.kind === 'mono') return [`hue=s=${1 - effect.amount}`];
  if (effect.kind === 'mosaic') {
    const { columns, rows } = cellsOf(effect, stage);
    // 색도 칸마다 하나가 되게, 줄이는 동안에는 색을 픽셀마다 적는다.
    const small = [`scale=${columns}:${rows}:flags=area`, 'format=yuv444p'];
    return [...small, ...back('neighbor'), 'setsar=1'];
  }
  const sigma = sigmaOf(effect, stage);
  const shrink = shrinkFor(sigma);
  // 단계가 적으면 번지는 모양이 미리보기와 달라진다.
  const blur = `gblur=sigma=${sigma / shrink}:steps=6`;
  if (shrink === 1) return [blur];
  const small = [width, height].map((px) => Math.max(2, 2 * Math.round(px / shrink / 2)));
  return [`scale=${small.join(':')}:flags=area`, blur, ...back('bicubic'), 'setsar=1'];
}
