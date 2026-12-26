import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const DARKEST = 40;
const STEP = 30;
const SOUND_RATE = 48_000;

interface VideoLook {
  seconds?: number;
  framesPerSecond?: number;
  size?: string;
  /** 화면의 밝기. 비워 두면 1초마다 달라지고 7초마다 되풀이된다 */
  brightness?: string;
  /** 소리의 높이(Hz) */
  tone?: number;
  /** 시각(t)마다 소리의 크기를 정하는 식. 비워 두면 내내 같은 크기다 */
  loudness?: string;
  output?: string[];
}

/** 시험용 영상. 화면의 밝기로 몇 초였는지, 소리의 높이로 어느 영상이었는지 알 수 있다. */
export function makeVideo(file: string, look: VideoLook = {}) {
  const { seconds = 6, framesPerSecond = 10, size = '64x36', tone = 440, output = [] } = look;
  const { brightness = `${DARKEST}+${STEP}*mod(floor(T),7)` } = look;
  const picture =
    `color=s=${size}:r=${framesPerSecond}:d=${seconds},` + `geq=lum='${brightness}':cb=128:cr=128`;
  const sound = look.loudness
    ? `aevalsrc='(${look.loudness})*sin(2*PI*${tone}*t)':s=${SOUND_RATE}:d=${seconds}`
    : `sine=frequency=${tone}:duration=${seconds}`;
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', picture],
    ...['-f', 'lavfi', '-i', sound],
    ...['-pix_fmt', 'yuv420p', '-shortest', ...output, file],
  ]);
}

/** 영상에 나온 장면이 시험용 영상의 몇 초였는지, 한 장씩. 7로 나눈 나머지로 나온다 */
export function secondsShown(file: string): number[] {
  const raw = execFileSync('ffmpeg', [
    ...['-v', 'error', '-i', file, '-vf', 'scale=2:2'],
    ...['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
  ]);
  const frameBytes = 6;
  return Array.from({ length: raw.length / frameBytes }, (_, i) =>
    Math.round((raw[i * frameBytes]! - DARKEST) / STEP),
  );
}

/** 첫 화면의 밝기. 가로 columns칸, 세로 rows칸으로 나눠 위에서부터 한 줄씩 */
export const firstPicture = (file: string, columns: number, rows: number) =>
  pictureAt(file, 0, columns, rows);

/** frame번째 화면의 밝기. 0번부터 센다. 그림도 뽑은 영상과 같은 식(BT.709)으로 재야 견줄 수 있다 */
export function pictureAt(file: string, frame: number, columns: number, rows: number): number[][] {
  const small = `scale=${columns}:${rows}:flags=area:out_color_matrix=bt709`;
  const raw = execFileSync('ffmpeg', [
    ...['-v', 'error', '-i', file, '-frames:v', '1'],
    ...['-vf', `select=gte(n\\,${frame}),${small}`],
    ...['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
  ]);
  // 밝기가 먼저 나오고 색은 뒤에 나온다. 앞부분만 읽는다.
  return Array.from({ length: rows }, (_, row) => [
    ...raw.subarray(row * columns, (row + 1) * columns),
  ]);
}

/** 색이 하나인 그림. color는 FFmpeg가 읽는 색이고, red@0.5처럼 비치게 할 수 있다 */
export function makeImage(file: string, color: string, size = '100x100') {
  const picture = `color=c=${color}:s=${size},format=rgba`;
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', picture, '-frames:v', '1', file]);
}

/** 여러 색과 가는 줄이 섞인 그림. 흐리거나 칸으로 나누면 티가 난다 */
export function makeBusyImage(file: string, size = '640x360') {
  const picture = `testsrc2=s=${size}`;
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', picture, '-frames:v', '1', file]);
}

/** frame번째 화면에서 가로 x, 세로 y(0에서 1)에 있는 색(0에서 255) */
export function colorAt(file: string, frame: number, x: number, y: number): number[] {
  const raw = execFileSync('ffmpeg', [
    ...['-v', 'error', '-i', file, '-frames:v', '1'],
    ...['-vf', `select=gte(n\\,${frame}),crop=8:8:(iw-8)*${x}:(ih-8)*${y},scale=1:1,format=rgb24`],
    ...['-f', 'rawvideo', '-'],
  ]);
  return [...raw.subarray(0, 3)];
}

/** 소리의 길이(초). 소리가 없으면 0 */
export function soundSeconds(file: string): number {
  const out = execFileSync('ffprobe', [
    ...['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=duration'],
    ...['-of', 'csv=p=0', file],
  ]);
  return Number(out.toString().trim());
}

/** 그 구간에서 들리는 소리의 높이(Hz)와 크기(0에서 1). 왼쪽 소리만 본다 */
export function soundIn(file: string, fromS: number, toS: number) {
  const raw = execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-i', file, '-map', '0:a:0', '-af', 'pan=mono|c0=c0'],
      ...['-ar', String(SOUND_RATE), '-f', 'f32le', '-'],
    ],
    { maxBuffer: 1 << 28 },
  );
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const heard = all.subarray(fromS * SOUND_RATE, toS * SOUND_RATE);
  const volume = heard.reduce((loudest, v) => Math.max(loudest, Math.abs(v)), 0);
  const rises = heard.filter((v, i) => i > 0 && heard[i - 1]! < 0 && v >= 0).length;
  return { tone: volume > 0.01 ? rises / (toS - fromS) : 0, volume };
}

/** 영상의 모양. 예: h264 1080x1920 60/1, aac 48000 2 */
export function shapeOf(file: string): string[] {
  const out = execFileSync('ffprobe', [
    ...['-v', 'error', '-of', 'csv=p=0:s=\\ ', '-show_entries'],
    ...['stream=codec_name,width,height,r_frame_rate,sample_rate,channels', file],
  ]);
  return out.toString().trim().split('\n');
}

/** 휴대폰처럼 옆으로 누운 채 저장하고 90도 돌려 보라고 적은 사진. 돌려서 보면 200x400이다 */
export function makeTurnedPhoto(file: string) {
  const picture = 'color=c=red:s=400x200';
  const jpeg = execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', picture, '-frames:v', '1'],
    ...['-f', 'image2pipe', '-c:v', 'mjpeg', '-'],
  ]);
  const exif = Buffer.from(
    '45786966000049492a00080000000100120103000100000006000000' + '00000000',
    'hex',
  );
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  writeFileSync(file, Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)]));
}

/** 화면은 그대로 두고 소리만 seconds초로 바꾼 파일 */
export function makeLongSound(from: string, to: string, seconds: number) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-i', from, '-f', 'lavfi', '-i', `sine=duration=${seconds}`],
    ...['-map', '0:v', '-map', '1:a', '-c:v', 'copy', to],
  ]);
}
