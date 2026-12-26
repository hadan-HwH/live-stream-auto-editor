import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Canvas } from '@/core/edit';
import type { Effect, Pattern } from '@/core/effect';
import { patternOf, turnsOf } from '@/core/pattern';
import { sizeOf, type Size } from '@/core/stage';
import { LOCAL_ONLY, makeMp4, seconds, type MakeOptions, type ToolOptions } from './ffmpeg';
import {
  planShort,
  writeLuts,
  type LaidShortClip,
  type Letters,
  type ShortClip,
} from './short-graph';
import { readStreams, type Streams } from './video-file';

const SHORT_SIDE = 1080;
const FPS = 60;
const CRF = 20;

export interface ShortJob extends MakeOptions {
  /** 이어지는 화면 */
  clips: ShortClip[];
  /** 위에 얹는 화면. 뒤의 것이 위에 보인다 */
  over?: LaidShortClip[];
  /** 소리만 섞는 구간 */
  sounds?: LaidShortClip[];
  /** 화면에 씌운 효과. 시각은 편집본의 시각이다 */
  effects?: Effect[];
  letters?: Letters;
  canvas: Canvas;
  /** 화면의 짧은 쪽 */
  shortSide?: number;
  fps?: number;
  /** 작을수록 화질이 좋고 파일이 크다 */
  crf?: number;
  /** 새로 만들 파일. 이미 있으면 덮어쓰지 않고 실패한다 */
  out: string;
}

/** 클립을 차례로 잇고 위에 얹은 것을 합쳐 MP4 하나를 만든다. */
export async function makeShort(job: ShortJob, options: ToolOptions = {}) {
  const { clips, over = [], sounds = [], effects = [], letters, canvas, ...made } = job;
  const { shortSide = SHORT_SIDE, fps = FPS, crf = CRF } = job;
  const streams = new Map<string, Streams>();
  for (const { path } of [...clips, ...over, ...sounds]) {
    if (!streams.has(path)) streams.set(path, await readStreams(path, options));
  }
  const stage = sizeOf(canvas, shortSide);
  const plan = planShort({ clips, over, sounds, effects, letters, canvas, stage, fps }, (path) =>
    streams.get(path)!,
  );

  const folder = mkdtempSync(join(tmpdir(), 'lorecut-making-'));
  let files = 0;
  const write = (content: string | Uint8Array, kind = 'txt') => {
    const file = join(folder, `${++files}.${kind}`);
    writeFileSync(file, content);
    return file;
  };
  try {
    const inputs = plan.inputs.flatMap(({ path, fromMs, lengthMs }) => [
      ...LOCAL_ONLY,
      // 그림에는 시각이 없어서 옮겨 다닐 수 없다.
      ...(streams.get(path)!.picture?.isImage
        ? []
        : ['-ss', seconds(fromMs), '-t', seconds(lengthMs)]),
      ...['-i', path],
    ]);
    const patterns = plan.patterns.flatMap(({ kind, size }) => [
      ...[...LOCAL_ONLY, '-f', 'rawvideo', '-pixel_format', 'rgba'],
      ...['-video_size', `${size.width}x${size.height}`, '-i', write(turnsIn(kind, size), 'rgba')],
    ]);
    const args = [
      ...inputs,
      ...patterns,
      ...(letters
        ? ['-f', 'concat', '-safe', '0', ...LOCAL_ONLY, '-i', write(listOf(letters))]
        : []),
      // 클립이 많으면 명령줄에 다 들어가지 않는다.
      ...['-/filter_complex', write(writeLuts(plan.graph, (cube) => write(cube, 'cube')))],
      ...['-map', '[v]', '-map', '[a]'],
      // 원본에 적힌 제목이나 챕터가 따라오지 않게 한다.
      ...['-map_metadata', '-1', '-map_chapters', '-1'],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-g', String(fps * 2)],
      ...['-r', String(fps), '-pix_fmt', 'yuv420p'],
      ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart'],
    ];
    await makeMp4(args, { ...made, lengthMs: (plan.frames / fps) * 1_000 }, options);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** 무늬의 모든 차례를 이어 붙인 픽셀 */
const turnsIn = (kind: Pattern, size: Size) =>
  Buffer.concat(Array.from({ length: turnsOf(kind) }, (_, turn) => patternOf(kind, size, turn)));

/** 글자 그림을 언제 보여 줄지 적은 목록. 글자가 없는 동안에는 빈 그림을 보여 준다. */
function listOf({ pictures, blank }: Letters): string {
  const rows: [path: string, startMs: number][] = [];
  let untilMs = 0;
  for (const { path, startMs, endMs } of pictures) {
    if (startMs > untilMs) rows.push([blank, untilMs]);
    rows.push([path, startMs]);
    untilMs = endMs;
  }
  rows.push([blank, untilMs]);
  const lines = rows.flatMap(([path, startMs], i) => [
    `file '${path.replaceAll("'", "'\\''")}'`,
    // 그림의 시각은 보통 1/25초씩 센다. 1밀리초씩 세게 해야 제때 바뀐다.
    'option framerate 1000',
    `duration ${seconds((rows[i + 1]?.[1] ?? startMs + 1) - startMs)}`,
  ]);
  return ['ffconcat version 1.0', ...lines, ''].join('\n');
}
