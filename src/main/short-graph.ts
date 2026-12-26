import { BLEEP } from '@/core/bleep';
import { isHeard, type Canvas, type Framing, type Look } from '@/core/edit';
import { inOrder, type Effect, type Pattern } from '@/core/effect';
import { paneBox, type Pane } from '@/core/panes';
import {
  BLUR,
  boxOf,
  PUNCH,
  SHAKE,
  SLOW_ZOOM,
  type Box,
  type Motion,
  type Size,
  type TransitionKind,
} from '@/core/stage';
import { layOut, lengthOf, spanOf } from '@/core/timeline';
import { matrixOf } from '@/core/tone';
import type { Span } from '@/core/types';
import { effectOn } from './effect-graph';
import type { Streams } from './video-file';

// 편집본을 FFmpeg의 필터로 바꿔 적는다. 자리와 색, 움직임은 src/core의 값을 그대로 쓴다.
// 미리보기(src/renderer/draw.ts)와 같은 모습이어야 한다.

const SOUND_RATE = 48_000;

/** 영상 파일의 한 구간. 시각은 파일의 시각이다 */
export interface ShortClip extends Span, Look {
  path: string;
  /** 멈춘 화면이면 보여 줄 파일의 시각. 이때 시작과 끝은 길이만 나타낸다 */
  still?: number;
  /** 파일에 화면이 있는 데까지. 전환하는 동안 여기까지 더 보여준다. 적지 않으면 끝에서 멈춘다 */
  untilMs?: number;
}
/** 편집본의 그 시각에 얹거나 섞는 구간 */
export type LaidShortClip = ShortClip & { atMs: number };

/** 글자를 그린 그림. 그림은 모두 크기가 같고 비치는 곳이 있다 */
export interface Letters {
  /** 그림을 놓을 자리 */
  left: number;
  top: number;
  /** 편집본의 시각 순서대로. 서로 겹치지 않는다 */
  pictures: (Span & { path: string })[];
  /** 아무것도 그리지 않은 그림. 글자가 없는 동안에 쓴다 */
  blank: string;
}

export interface Plan {
  clips: ShortClip[];
  over: LaidShortClip[];
  sounds: LaidShortClip[];
  effects: Effect[];
  /** 글자 그림의 자리. 그림은 맨 마지막 입력으로 준다 */
  letters?: Pick<Letters, 'left' | 'top'>;
  canvas: Canvas;
  stage: Size;
  fps: number;
}

/** FFmpeg에 줄 입력 하나 */
export interface Input {
  path: string;
  fromMs: number;
  lengthMs: number;
}
/** 그려서 줄 무늬. 영상과 그림 다음의 입력으로 준다 */
export interface PatternInput {
  kind: Pattern;
  size: Size;
}

/** 클립 하나가 읽을 화면과 소리. 그대로 필터 앞에 붙이면 클립의 시작이 0초가 된다 */
interface Feed {
  /** 필터 사이의 이름이 겹치지 않게 붙이는 것 */
  key: string;
  video: string;
  audio: string;
}

const XFADES: Record<TransitionKind, string> = {
  fade: 'fade',
  black: 'fadeblack',
  white: 'fadewhite',
  slide: 'slideleft',
  rise: 'slideup',
  wipe: 'wipeleft',
  circle: 'circleopen',
};

/** 멈춘 화면은 한 장만 있으면 된다. 초당 화면이 적은 파일에서도 한 장은 들어 있을 만큼 읽는다 */
const STILL_MS = 1_000;
/** 소리가 화면보다 길면 멈출 곳에 화면이 없다. 이만큼 앞에서부터 읽어 마지막 화면을 쓴다 */
const BEFORE_STILL_MS = 4_000;
const leadOf = (still: number) => Math.min(still, BEFORE_STILL_MS);
/**
 * 앞 조각에서 이만큼 안에 이어지는 조각은 파일을 다시 열지 않고 건너뛰며 읽는다.
 * 말 없는 곳을 줄이면 조각이 수십 개가 되는데, 몇 시간짜리 파일은 하나 열 때마다 메모리를 많이 쓴다.
 */
const SKIP_MS = 10_000;

/** 입력과 필터를 적는다. 필터의 끝은 [v]와 [a]다. */
export function planShort(plan: Plan, streamsOf: (path: string) => Streams) {
  const { clips, over, sounds, effects, stage, fps, canvas } = plan;
  /** 그 시각까지 화면이 몇 장인지. 클립마다 따로 세지 않아서 여러 개를 이어도 길이가 밀리지 않는다 */
  const frameAt = (ms: number) => Math.round((ms * fps) / 1_000);
  const inputs: Input[] = [];
  const patterns: PatternInput[] = [];
  const graph: string[] = [];
  /** 파일의 어디를 읽을지. tailMs만큼은 끝난 뒤에도 더 읽는다 */
  const reachOf = ({ still, startMs, endMs, untilMs = endMs }: ShortClip, tailMs = 0): Span =>
    still === undefined
      ? { startMs, endMs: Math.max(endMs, Math.min(endMs + tailMs, untilMs)) }
      : { startMs: still - leadOf(still), endMs: still + STILL_MS };
  /** 파일을 연다. 몇 번째 입력인지 돌려준다 */
  const open = (path: string, { startMs, endMs }: Span) =>
    inputs.push({ path, fromMs: startMs, lengthMs: endMs - startMs }) - 1;
  const read = (clip: ShortClip): Feed => {
    const input = open(clip.path, reachOf(clip));
    return { key: String(input), video: `[${input}:v:0]`, audio: `[${input}:a:0]` };
  };
  const silence = (frames: number) => `anullsrc=r=${SOUND_RATE}:cl=stereo,${samples(frames, fps)}`;

  // 빨리 돌린 짧은 클립은 한 장도 안 될 수 있다. 그런 클립은 보이지 않는다.
  const seen = layOut(clips)
    .map(({ clip, fromMs, toMs }) => ({ clip, frames: frameAt(toMs) - frameAt(fromMs) }))
    .filter(({ frames }) => frames > 0);
  const placed = seen.map(({ clip, frames }, i) => {
    const { transition } = clip;
    const blend = i > 0 && transition ? Math.min(frameAt(transition.ms), frames) : 0;
    return { clip, frames, blend };
  });
  const total = placed.reduce((sum, { frames }) => sum + frames, 0);

  // 다음 클립으로 넘어가는 동안 이 클립의 뒷부분을 더 보여준다.
  const tailOf = (i: number) => placed[i + 1]?.blend ?? 0;
  const feeds = feedsOf(
    placed.map(({ clip }, i) => {
      const reach = reachOf(clip, (tailOf(i) / fps) * 1_000 * (clip.speed ?? 1));
      const isMoving = clip.still === undefined && !streamsOf(clip.path).picture?.isImage;
      return { ...reach, path: clip.path, isMoving };
    }),
    open,
  );

  const pictures: string[] = [];
  const voices: string[] = [];
  placed.forEach(({ clip, frames, blend }, i) => {
    const tail = tailOf(i);
    const feed = feeds[i]!;
    const streams = streamsOf(clip.path);
    const frame = { stage, fps, frames, whole: frames, tail, background: canvas.background };
    graph.push(...pictureOf(feed, clip, streams, frame).map((f) => f.replace('[out]', `[v${i}]`)));
    const voice = soundOf(feed, clip, streams, frames, fps) ?? silence(frames);
    graph.push(`${voice}[a${i}]`);
    voices.push(`[a${i}]`);

    const parts = [
      { name: `[h${i}]`, from: 0, to: blend },
      { name: `[m${i}]`, from: blend, to: frames },
      { name: `[t${i}]`, from: frames, to: frames + tail },
    ].filter(({ from, to }) => from < to);
    if (parts.length === 1 && blend === 0) pictures.push(`[v${i}]`);
    else {
      graph.push(`[v${i}]split=${parts.length}${parts.map((_, p) => `[v${i}p${p}]`).join('')}`);
      parts.forEach(({ name, from, to }, p) =>
        graph.push(
          `[v${i}p${p}]trim=start_frame=${from}:end_frame=${to},setpts=PTS-STARTPTS,fps=${fps}${name}`,
        ),
      );
      if (blend > 0) {
        const kind = XFADES[clip.transition!.kind];
        const timing = `duration=${blend / fps}:offset=0`;
        graph.push(`[t${i - 1}][h${i}]xfade=transition=${kind}:${timing}[x${i}]`);
        pictures.push(`[x${i}]`);
      }
      if (blend < frames) pictures.push(`[m${i}]`);
    }
  });
  graph.push(...splitsIn(graph));
  // 이을 때마다 시각이 조금씩 어긋난다. 다시 세어 두어야 위에 얹는 것이 제때 나온다.
  graph.push(`${pictures.join('')}concat=n=${pictures.length}:v=1:a=0,fps=${fps}[base0]`);
  graph.push(`${voices.join('')}concat=n=${voices.length}:v=0:a=1[voice]`);

  /** 편집본의 그 구간이 몇 번째 화면부터 몇 장인지. whole은 영상이 먼저 끝나지 않으면 몇 장인지다 */
  const framesIn = ({ startMs, endMs }: Span) => {
    const from = frameAt(startMs);
    const whole = frameAt(endMs) - from;
    return { from, whole, frames: Math.min(whole, total - from) };
  };
  const laid = (clips: LaidShortClip[]) =>
    clips
      .map((clip) => ({ clip, ...framesIn(spanOf(clip)) }))
      .filter(({ frames }) => frames > 0)
      .map((one) => ({ ...one, feed: read(one.clip) }));
  // 무늬는 영상과 그림 다음의 입력이다. 번호가 밀리지 않게 파일을 먼저 다 연다.
  const [laidOver, laidSounds] = [laid(over), laid(sounds)];

  let base = 0;
  const cover = (list: Effect[]) => {
    for (const effect of inOrder(list)) {
      const shown = framesIn(effect);
      if (shown.frames <= 0) continue;
      const names = { key: `e${base}`, under: `[base${base}]`, out: `[base${++base}]` };
      const draw = (pattern: PatternInput) => inputs.length + patterns.push(pattern) - 1;
      graph.push(...effectOn(effect, { stage, fps, total, ...shown }, names, draw));
    }
  };
  cover(effects.filter((effect) => effect.sparesOver));
  for (const { clip, feed, from, whole, frames } of laidOver) {
    const streams = streamsOf(clip.path);
    const place = streams.picture && fit(clip.framing, streams.picture, stage);
    if (place) {
      const { left, top } = place;
      const [picture] = pictureOf(feed, clip, streams, { stage, fps, frames, whole, tail: 0 });
      const late = `setpts=PTS+${from}/(${fps}*TB)`;
      graph.push(picture!.replace('[out]', `,${late}[o${feed.key}]`));
      graph.push(
        `[base${base}][o${feed.key}]overlay=${left}:${top}:eof_action=pass:format=yuv420[base${++base}]`,
      );
    }
  }
  cover(effects.filter((effect) => !effect.sparesOver));

  const mixed = ['[voice]'];
  for (const { clip, feed, from, frames } of [...laidOver, ...laidSounds]) {
    const sound = soundOf(feed, clip, streamsOf(clip.path), frames, fps);
    if (!sound) continue;
    const name = `[s${feed.key}]`;
    graph.push(`${sound},adelay=${(from * SOUND_RATE) / fps}S:all=1${name}`);
    mixed.push(name);
  }

  if (plan.letters) {
    const { left, top } = plan.letters;
    graph.push(
      `[${inputs.length + patterns.length}:v:0]scale=${TO_HD},format=yuva420p[letters]`,
      `[base${base}][letters]overlay=${left}:${top}:eof_action=pass:format=yuv420[base${++base}]`,
    );
  }
  graph.push(`[base${base}]setparams=${HD}:color_primaries=bt709:color_trc=bt709[v]`);
  const isLoud = mixed.length > 1 || clips.some((clip) => (clip.volume ?? 1) > 1);
  const limited = isLoud ? 'alimiter=level=false:latency=true' : 'anull';
  graph.push(
    mixed.length > 1
      ? `${mixed.join('')}amix=inputs=${mixed.length}:duration=first:normalize=0,${limited}[a]`
      : `[voice]${limited}[a]`,
  );
  return { inputs, patterns, graph: graph.join(';'), frames: total };
}

// 방송 파일은 거의 모두 BT.709로 색을 적는다. 표시가 없으면 그렇게 읽고, 다르면 바꾼다.
const HD = 'range=tv:colorspace=bt709';
const TO_HD = 'out_range=tv:out_color_matrix=bt709';

type Reading = Span & { path: string; isMoving: boolean };

/** 이어진 클립들이 읽을 것. 같은 파일에서 뒤로 이어지는 조각끼리는 파일을 한 번만 연다. */
function feedsOf(readings: Reading[], open: (path: string, span: Span) => number): Feed[] {
  const groups: Reading[][] = [];
  for (const reading of readings) {
    const last = groups.at(-1)?.at(-1);
    const gapMs = last ? reading.startMs - last.endMs : 0;
    const isNext =
      last?.isMoving &&
      reading.isMoving &&
      last.path === reading.path &&
      // 전환하는 동안 앞 조각을 더 보여주면 조금 겹친다.
      last.startMs < reading.startMs &&
      last.endMs < reading.endMs &&
      Math.abs(gapMs) <= SKIP_MS;
    if (isNext) groups.at(-1)!.push(reading);
    else groups.push([reading]);
  }
  return groups.flatMap((group) => {
    const [first] = group;
    const { path, startMs } = first!;
    const input = open(path, { startMs, endMs: group.at(-1)!.endMs });
    if (group.length === 1) {
      return { key: String(input), video: `[${input}:v:0]`, audio: `[${input}:a:0]` };
    }
    return group.map((piece, i) => {
      const [from, to] = [piece.startMs - startMs, piece.endMs - startMs].map((ms) => ms / 1_000);
      const trim = `trim=start=${from}:end=${to}`;
      return {
        key: `${input}q${i}`,
        video: `[${input}:v:0#${i}]${trim},setpts=PTS-${from}/TB,`,
        audio: `[${input}:a:0#${i}]a${trim},asetpts=PTS-${from}/TB,`,
      };
    });
  });
}

/** 한 파일을 여러 조각이 나눠 쓰는 곳. 쓰지 않는 갈래가 있으면 FFmpeg가 멈추므로 진짜로 쓴 것만 센다. */
function splitsIn(graph: string[]): string[] {
  const used = new Map<string, string[]>();
  for (const [name, stream] of graph.join(';').matchAll(/\[(\d+:[va]:0)#\d+\]/g)) {
    used.set(stream!, [...(used.get(stream!) ?? []), name]);
  }
  return [...used].map(
    ([stream, names]) =>
      `[${stream}]${stream.includes('a') ? 'asplit' : 'split'}=${names.length}${names.join('')}`,
  );
}

interface Frame {
  stage: Size;
  fps: number;
  frames: number;
  /** 편집본의 끝에서 잘리지 않았다면 몇 장인지. 움직임과 페이드는 이 길이로 센다 */
  whole: number;
  /** 끝난 다음에 더 보여 줄 화면 수 */
  tail: number;
  /** 화면을 다 채우지 못했을 때 뒤에 깔 것. 얹은 화면은 비워 둔다 */
  background?: Canvas['background'];
}

/** 화면을 맞추고, 정한 장 수를 정확히 채운다. 적은 필터의 끝은 [out]이다. */
function pictureOf(feed: Feed, clip: ShortClip, { picture }: Streams, frame: Frame): string[] {
  const { key, video } = feed;
  const { stage, fps, frames, whole, tail, background } = frame;
  const { framing, panes, still, speed = 1, opacity = 1, tone, motion } = clip;
  const { appearMs = 0, vanishMs = 0 } = clip;
  const isLaid = background === undefined;
  const filling = `tpad=stop=-1:stop_mode=clone,trim=end_frame=${frames + tail}`;
  const paced = `fps=${fps}:start_time=0`;
  const color = `color=c=${isLaid || background === 'blur' ? 'black' : background}`;
  const place = picture && fit(framing, picture, stage);
  if (!place) {
    const size = `${stage.width}x${stage.height}`;
    return [`${color}:s=${size}:r=${fps},scale=${TO_HD},format=yuv420p,${filling}[out]`];
  }

  const isFaint = isLaid && (opacity < 1 || appearMs > 0 || vanishMs > 0);
  const isSeeThrough = isFaint || picture.isImage;
  const format = isSeeThrough ? 'yuva420p' : 'yuv420p';
  const source = [
    ...(still !== undefined
      ? ['tpad=stop=-1:stop_mode=clone', `trim=start=${leadOf(still) / 1_000}`, 'trim=end_frame=1']
      : []),
    ...(picture.isUntagged ? ['setparams=colorspace=bt709'] : []),
    ...(speed !== 1 ? [`setpts=PTS/${speed}`] : []),
    // 빨리 돌리면 버릴 화면이 많다. 먼저 버려야 크기를 바꾸는 일이 준다.
    ...(speed > 1 ? [paced] : []),
  ];
  const matrix = matrixOf(tone);
  const toned = matrix ? [`format=${isSeeThrough ? 'gbrap' : 'gbrp'}`, lut(matrix)] : [];
  const rest = [
    'setsar=1',
    // 한 장만 있으면 fps가 버린다. 그래서 되풀이해 놓고 시각을 새로 적는다.
    ...(still !== undefined ? [`loop=loop=-1:size=1,settb=1/${fps},setpts=N`] : []),
    ...(speed > 1 ? [] : [paced]),
    ...(motion ? [moved(motion, isLaid ? place : stage, whole, fps)] : []),
    ...(opacity < 1 && isLaid ? [`lutyuv=a=val*${opacity}`] : []),
    filling,
    ...(isLaid ? fades(appearMs, vanishMs, whole, fps) : []),
  ].join(',');
  if (panes && !isLaid && !picture.isImage) {
    const name = (kind: string, i: number) => `[${kind}${key}p${i}]`;
    const toYuv = [...(matrix ? [`scale=${TO_HD}`] : []), 'format=yuv420p', `setparams=${HD}`];
    const placed = panes.map((pane) => fitPane(pane, picture, stage));
    const paper = background === 'blur' ? 'black' : hex(background);
    const pad = ({ left, top }: Box) =>
      `pad=${stage.width}:${stage.height}:${left}:${top}:${paper}`;
    const parts = panes.map((_, i) => name('k', i)).join('');
    return [
      `${video}${[...source, ...toned, `split=${panes.length}`].join(',')}${parts}`,
      // 첫 조각은 배경에 놓고, 나머지를 그 위에 차례로 얹는다.
      ...placed.map((at, i) => {
        const steps = [...at.filters, ...toYuv, 'setsar=1', ...(i === 0 ? [pad(at)] : [])];
        return `${name('k', i)}${steps.join(',')}${name(i === 0 ? 'b' : 'f', i)}`;
      }),
      ...placed.slice(1).map(({ left, top }, i) => {
        const under = `${name('b', i)}${name('f', i + 1)}`;
        return `${under}overlay=${left}:${top}:format=yuv420${name('b', i + 1)}`;
      }),
      `${name('b', panes.length - 1)}${rest}[out]`,
    ];
  }
  const { left, top, width, height, filters } = place;
  const isWhole = width === stage.width && height === stage.height;

  if (!isLaid && picture.isImage && (isWhole || background !== 'blur')) {
    // 비치는 곳이 있을 수 있다. 배경을 깔고 그 위에 놓는다.
    const [under, photo] = [`[c${key}]`, `[f${key}]`];
    const onto = [...source, ...filters, ...toned, ...(matrix ? [`scale=${TO_HD}`] : [])];
    const size = `${stage.width}x${stage.height}`;
    const paper = background === 'blur' ? 'black' : hex(background);
    return [
      `color=c=${paper}:s=${size}:r=${fps},trim=end_frame=1,scale=${TO_HD},format=yuv420p,setsar=1${under}`,
      `${video}${[...onto, `format=${format}`, `setparams=${HD}`, 'setpts=0', 'setsar=1'].join(',')}${photo}`,
      `${under}${photo}overlay=${left}:${top}:format=yuv420,${rest}[out]`,
    ];
  }
  if (isLaid || isWhole || background !== 'blur') {
    const pad = `pad=${stage.width}:${stage.height}:${left}:${top}:${hex(background ?? '')}`;
    const steps = [
      ...source,
      ...filters,
      ...toned,
      ...(matrix ? [`scale=${TO_HD}`] : []),
      `format=${format}`,
      `setparams=${HD}`,
      ...(isLaid || isWhole ? [] : [pad]),
      rest,
    ];
    return [`${video}${steps.join(',')}[out]`];
  }

  const { shrink, sigma, margin } = BLUR;
  const small = { width: stage.width / shrink, height: stage.height / shrink };
  const around = {
    width: 2 * Math.round(small.width / 2) + 2 * margin,
    height: 2 * Math.round(small.height / 2) + 2 * margin,
  };
  const { zoom: _, y: __, ...plain } = framing;
  const behind = fit({ ...plain, fit: 'fill', x: 0.5 }, picture, around)!;
  const [sharp, soft, blurred] = [`[k${key}]`, `[b${key}]`, `[c${key}]`];
  const toYuv = [...(matrix ? [`scale=${TO_HD}`] : []), `format=${format}`, `setparams=${HD}`];
  // 비치는 곳은 미리보기처럼 검게 깔린다.
  const flat = isSeeThrough ? ['format=gbrap', 'premultiply=inplace=1', 'format=gbrp'] : [];
  return [
    `${video}${[...source, ...toned, 'split'].join(',')}${sharp}${soft}`,
    `${soft}${[
      ...behind.filters,
      ...flat,
      ...(isSeeThrough || matrix ? [`scale=${TO_HD}`] : []),
      'format=yuv420p',
      `setparams=${HD}`,
      `gblur=sigma=${sigma}:steps=3`,
      `crop=iw-${2 * margin}:ih-${2 * margin}`,
      `scale=${stage.width}:${stage.height}:flags=bilinear`,
      'setsar=1',
    ].join(',')}${blurred}`,
    `${sharp}${[...filters, ...toYuv, 'setsar=1'].join(',')}[f${key}]`,
    `${blurred}[f${key}]overlay=${left}:${top}:format=yuv420,${rest}[out]`,
  ];
}

/** 얹은 화면이 서서히 나타나고 사라지게 한다. src/core/play.ts의 alphaAt과 같은 식이다 */
function fades(appearMs: number, vanishMs: number, whole: number, fps: number): string[] {
  const [appear, vanish] = [appearMs, vanishMs].map((ms) => Math.round((ms * fps) / 1_000));
  return [
    ...(appear! > 0 ? [`fade=t=in:s=0:n=${appear}:alpha=1`] : []),
    ...(vanish! > 0 ? [`fade=t=out:s=${whole - vanish!}:n=${vanish}:alpha=1`] : []),
  ];
}

const hex = (color: string) => color.replace('#', '0x');
const even = (value: number) => 2 * Math.round(value / 2);

type Seen = NonNullable<Streams['picture']>;
/** 화소가 정사각형이 아닌 영상은 보이는 모양으로 센다 */
const shapeOf = ({ width, height, pixelRatio }: Seen): Size => ({
  width: width * pixelRatio,
  height,
});

/** 놓을 자리에 맞게 돌리고 자르고 키우는 필터와, 화면에서 차지하는 자리. 화면 밖으로 나가면 null이다 */
export function fit(framing: Framing, picture: Seen, stage: Size) {
  const box = boxOf(framing, shapeOf(picture), stage);
  const left = Math.max(0, even(box.left));
  const top = Math.max(0, even(box.top));
  const right = Math.min(stage.width, even(box.left + box.width));
  const bottom = Math.min(stage.height, even(box.top + box.height));
  if (left >= right || top >= bottom) return null;
  return within(box, { left, top, width: right - left, height: bottom - top }, picture, framing);
}

/** 나눠 놓은 조각 하나를 자르고 키우는 필터와, 화면에서 차지하는 자리 */
function fitPane(pane: Pane, picture: Seen, stage: Size) {
  const { seen, box } = paneBox(pane, shapeOf(picture), stage);
  const [left, top] = [even(seen.left), even(seen.top)];
  const width = even(seen.left + seen.width) - left;
  const height = even(seen.top + seen.height) - top;
  return within(box, { left, top, width, height }, picture);
}

/** 원본 전체를 box에 놓았을 때 seen에 보이는 곳만 남긴다. */
function within(
  box: Box,
  seen: Box,
  { width, height }: Seen,
  { turn, mirror }: Pick<Framing, 'turn' | 'mirror'> = {},
) {
  const isSideways = turn === 90 || turn === 270;
  const [right, bottom] = [seen.left + seen.width, seen.top + seen.height];
  const across = cut(isSideways ? height : width, box.left, box.width, seen.left, right);
  const down = cut(isSideways ? width : height, box.top, box.height, seen.top, bottom);
  const isCut = across.isCut || down.isCut;
  const isLoose = across.scaled !== seen.width || down.scaled !== seen.height;
  const filters = [
    ...(mirror ? ['hflip'] : []),
    ...(turn
      ? { 90: ['transpose=clock'], 180: ['hflip', 'vflip'], 270: ['transpose=cclock'] }[turn]
      : []),
    // 화면 밖으로 나가는 곳을 먼저 잘라 내야 크게 키워도 느려지지 않는다.
    ...(isCut ? [`crop=${across.size}:${down.size}:${across.from}:${down.from}`] : []),
    `scale=${across.scaled}:${down.scaled}:${TO_HD}`,
    ...(isLoose ? [`crop=${seen.width}:${seen.height}:${across.spare}:${down.spare}`] : []),
  ];
  return { ...seen, filters };
}

/** 한 방향으로 원본의 어디를 잘라 몇 픽셀로 키울지 */
function cut(size: number, boxFrom: number, boxSize: number, from: number, to: number) {
  const scale = boxSize / size;
  const first = Math.max(0, 2 * Math.floor((from - boxFrom) / scale / 2));
  const last = Math.min(size, 2 * Math.ceil((to - boxFrom) / scale / 2));
  const spare = Math.max(0, Math.round(from - boxFrom - first * scale));
  const scaled = Math.max(Math.round((last - first) * scale), spare + to - from);
  return { from: first, size: last - first, spare, scaled, isCut: last - first < size };
}

/** 색을 바꾸는 표를 FFmpeg에 적어 주는 이름. 표는 파일로 줘야 해서 뽑기 직전에 바꿔 적는다 */
const lut = (matrix: number[]) => `lut3d=<${matrix.map((v) => v.toFixed(6)).join(' ')}>`;

/** 표가 적힌 자리를 파일 이름으로 바꾼다. write는 표를 파일로 쓰고 그 이름을 돌려준다. */
export function writeLuts(graph: string, write: (cube: string) => string): string {
  const files = new Map<string, string>();
  return graph.replace(/lut3d=<([^>]*)>/g, (_, numbers: string) => {
    if (!files.has(numbers)) files.set(numbers, write(cubeOf(numbers.split(' ').map(Number))));
    return `lut3d=${files.get(numbers)}:interp=trilinear`;
  });
}

/** 색을 더하고 곱하기만 하므로 정육면체의 꼭짓점 8개만 적으면 그 사이는 FFmpeg가 똑같이 계산한다. */
function cubeOf(m: number[]): string {
  const corners = [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => [r, g, b, 1])));
  const rows = corners.map((color) =>
    [0, 4, 8]
      .map((row) => color.reduce((sum, value, i) => sum + value * m[row + i]!, 0).toFixed(6))
      .join(' '),
  );
  return ['LUT_3D_SIZE 2', ...rows, ''].join('\n');
}

/** 움직임. src/core/stage.ts의 motionAt과 같은 식이다. n은 클립에서 몇 번째 화면인지다 */
function moved(motion: Motion, { width, height }: Size, frames: number, fps: number): string {
  const ratio = `min(in/${frames}\\,1)`;
  const punch = `min(in/${(PUNCH.ms * fps) / 1_000}\\,1)`;
  const zoom = {
    zoomIn: `(1+${SLOW_ZOOM}*${ratio})`,
    zoomOut: `(1+${SLOW_ZOOM}*(1-${ratio}))`,
    punch: `(1+${PUNCH.zoom}*(1-(1-${punch})*(1-${punch})))`,
    shake: `${1 + SHAKE.zoom}`,
  }[motion];
  const wave = (amount: number, perSecond: number, shift: number) =>
    motion === 'shake' ? `${amount}*sin(in*${(2 * Math.PI * perSecond) / fps}+${shift})` : '0';
  const [dx, dy] = [wave(SHAKE.x, SHAKE.perSecondX, 0), wave(SHAKE.y, SHAKE.perSecondY, 1)];
  /** 화면의 끝(-0.5나 0.5)에 보일 곳 */
  const at = (size: number, edge: number, shift: string) =>
    `${size}/2+${size}*(${edge}-(${shift}))/${zoom}`;
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ].map(([x, y], i) => `x${i}=${at(width, x!, dx!)}:y${i}=${at(height, y!, dy!)}`);
  return `perspective=${corners.join(':')}:eval=frame`;
}

const samples = (frames: number, fps: number) => `atrim=end_sample=${(frames * SOUND_RATE) / fps}`;

/** 화면과 똑같은 길이의 소리. 들리는 것이 없으면 null이다. */
function soundOf(
  { audio }: Feed,
  clip: ShortClip,
  { channels }: Streams,
  frames: number,
  fps: number,
): string | null {
  const { still, speed = 1, volume = 1, fadeInMs = 0, fadeOutMs = 0 } = clip;
  if (channels === 0 || still !== undefined || volume === 0 || !isHeard(speed)) return null;
  const lengthS = lengthOf(clip) / 1_000;
  // 모노를 그냥 스테레오로 바꾸면 3dB 작아진다. 그래서 양쪽에 똑같이 옮긴다.
  const stereo = channels === 1 ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo';
  return [
    `${audio}aresample=${SOUND_RATE}:async=1:first_pts=0`,
    stereo,
    ...tempos(speed).map((tempo) => `atempo=${tempo}`),
    ...bleeped(clip),
    ...(volume !== 1 ? [`volume=${volume}`] : []),
    ...(fadeInMs > 0 ? [`afade=t=in:d=${fadeInMs / 1_000}`] : []),
    ...(fadeOutMs > 0
      ? [`afade=t=out:st=${Math.max(0, lengthS - fadeOutMs / 1_000)}:d=${fadeOutMs / 1_000}`]
      : []),
    'apad',
    samples(frames, fps),
  ].join(',');
}

/** 덮은 곳의 소리를 삐 소리로 바꾼다. 빠르기를 바꾼 뒤에 넣어야 삐 소리의 높이가 그대로다. */
function bleeped({ startMs, endMs, speed = 1, bleeps = [] }: ShortClip): string[] {
  const heard = bleeps.filter((b) => b.startMs < endMs && b.endMs > startMs);
  if (heard.length === 0) return [];
  const at = (ms: number) => (ms - startMs) / speed / 1_000;
  const isOn = heard.map((b) => `gte(t\\,${at(b.startMs)})*lt(t\\,${at(b.endMs)})`).join('+');
  const sound = `${BLEEP.level}*sin(2*PI*${BLEEP.hz}*t)`;
  return [`aeval=if(${isOn}\\,${sound}\\,val(ch)):c=same`];
}

/** atempo는 한 번에 두 배까지만 소리를 버리지 않고 줄인다. 더 빠르면 나눠서 한다. */
const tempos = (speed: number): number[] =>
  speed === 1 ? [] : speed > 2 ? [2, ...tempos(speed / 2)] : [speed];
