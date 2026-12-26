import { readFile } from 'node:fs/promises';
import type { MediaFile } from '@/core/edit';
import type { Source } from '@/core/source';
import type { Size } from '@/core/stage';
import type { Span } from '@/core/types';
import {
  LOCAL_ONLY,
  makeMp4,
  probe,
  runFfmpeg,
  seconds,
  VideoError,
  type MakeOptions,
  type ToolOptions,
} from './ffmpeg';

export type VideoInfo = Pick<Source, 'firstMs' | 'durationMs' | 'width' | 'height' | 'fps'>;

export interface CutJob extends Span, MakeOptions {
  path: string;
  /** 새로 만들 파일. 이미 있으면 덮어쓰지 않고 실패한다 */
  out: string;
}

/** 받아쓰는 프로그램에 주는 소리에 1초마다 든 값의 수 */
export const SOUND_RATE = 16_000;

export interface SoundJob extends Span, Pick<MakeOptions, 'signal'> {
  path: string;
  /** 1보다 작으면 늦춘다. 소리의 높이는 그대로다 */
  speed: number;
  /** 새로 만들 파일 */
  out: string;
}

export async function readVideo(path: string, options: ToolOptions = {}): Promise<VideoInfo> {
  const entries = 'stream=width,height,avg_frame_rate:format=start_time,duration';
  const { streams, format } = await probe<{
    streams?: { width: number; height: number; avg_frame_rate: string }[];
    format?: { start_time?: string; duration?: string };
  }>(path, ['-select_streams', 'v:0', '-show_entries', entries], options);
  const video = streams?.[0];
  const durationMs = Math.round(Number(format?.duration) * 1_000);
  if (!video || !(durationMs > 0)) throw new VideoError('unreadable', '영상이나 길이가 없음');
  const [frames = 0, per = 1] = video.avg_frame_rate.split('/').map(Number);
  return {
    // 0보다 작게 적혀 있으면 앱의 재생기도 0으로 맞춘다.
    firstMs: Math.max(0, Math.round(Number(format?.start_time) * 1_000) || 0),
    durationMs,
    width: video.width,
    height: video.height,
    fps: frames / per || 0,
  };
}

/** 뽑을 때 알아야 하는 것 */
export interface Streams {
  /** 화면이 없는 파일이면 비어 있다 */
  picture?: Size & {
    /** 화소 하나의 가로세로 비율. 보통 1이다 */
    pixelRatio: number;
    isImage: boolean;
    /** 색을 어떤 방식으로 적었는지 표시가 없는지 */
    isUntagged: boolean;
  };
  /** 소리가 몇 갈래인지. 소리가 없으면 0이다 */
  channels: number;
}

/** 첫 번째 화면과 첫 번째 소리의 모양을 읽는다. */
export async function readStreams(path: string, options: ToolOptions = {}): Promise<Streams> {
  const entries = [
    'stream=codec_type,codec_name,width,height,sample_aspect_ratio,color_space,channels',
    'stream_side_data=rotation',
    'stream_disposition=attached_pic',
    'format=format_name',
  ].join(':');
  const { streams = [], format } = await probe<{
    streams?: {
      codec_type: string;
      width: number;
      height: number;
      sample_aspect_ratio?: string;
      color_space?: string;
      channels?: number;
      side_data_list?: { rotation?: number }[];
      disposition?: { attached_pic?: number };
    }[];
    format?: { format_name?: string };
  }>(path, ['-show_entries', entries], options);
  // 음악 파일의 앨범 그림은 화면이 아니다.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const channels = streams.find((s) => s.codec_type === 'audio')?.channels ?? 0;
  if (!video) return { channels };
  const [across = 0, down = 0] = (video.sample_aspect_ratio ?? '').split(':').map(Number);
  const ratio = across > 0 && down > 0 ? across / down : 1;
  // 휴대폰 영상은 옆으로 누운 채로 저장하고 몇 도 돌려 보라고 적어 둔다. FFmpeg는 돌려서 읽는다.
  const isImage = /_pipe$|^image2$/.test(format?.format_name ?? '');
  const turned = isImage ? await turnOf(path, options) : rotationIn(video.side_data_list);
  const isSideways = Math.abs(turned) % 180 === 90;
  return {
    channels,
    picture: {
      width: isSideways ? video.height : video.width,
      height: isSideways ? video.width : video.height,
      pixelRatio: isSideways ? 1 / ratio : ratio,
      isImage,
      isUntagged: !video.color_space || video.color_space === 'unknown',
    },
  };
}

const rotationIn = (list: { rotation?: number }[] = []) =>
  list.find((d) => d.rotation !== undefined)?.rotation ?? 0;

/** 사진은 몇 도 돌려 보라는 말이 화면 안에 적혀 있어서 한 장을 풀어 봐야 안다. */
async function turnOf(path: string, options: ToolOptions): Promise<number> {
  const args = ['-select_streams', 'v:0', '-read_intervals', '%+#1'];
  const { frames } = await probe<{ frames?: { side_data_list?: { rotation?: number }[] }[] }>(
    path,
    [...args, '-show_entries', 'frame_side_data=rotation'],
    options,
  );
  return rotationIn(frames?.[0]?.side_data_list);
}

/** 편집에 넣을 파일이 영상인지, 그림인지, 소리인지 알아낸다. */
export async function readMedia(
  path: string,
  options: ToolOptions = {},
): Promise<Pick<MediaFile, 'kind' | 'firstMs' | 'durationMs' | 'width' | 'height'>> {
  const { picture, channels } = await readStreams(path, options);
  if (picture?.isImage) {
    const { width, height } = picture;
    return { kind: 'image', firstMs: 0, durationMs: 0, width, height };
  }
  if (picture) {
    const { width, height } = picture;
    return { ...(await readVideo(path, options)), kind: 'video', width, height };
  }
  const args = ['-show_entries', 'format=duration'];
  const { format } = await probe<{ format?: { duration?: string } }>(path, args, options);
  const durationMs = Math.round(Number(format?.duration) * 1_000);
  if (channels === 0 || !(durationMs > 0)) throw new VideoError('unreadable', path);
  return { kind: 'sound', firstMs: 0, durationMs, width: 0, height: 0 };
}

/** 첫 번째 소리가 몇 갈래인지. 1이면 모노, 2면 스테레오, 소리가 없으면 0이다. */
export async function countChannels(path: string, options: ToolOptions = {}): Promise<number> {
  const args = ['-select_streams', 'a:0', '-show_entries', 'stream=channels'];
  const { streams } = await probe<{ streams?: { channels: number }[] }>(path, args, options);
  return streams?.[0]?.channels ?? 0;
}

/** 원본에서 구간만 잘라 새 MP4를 만든다. 시작은 넣고 끝은 넣지 않는다. */
export async function cutVideo(job: CutJob, options: ToolOptions = {}): Promise<void> {
  const { path, startMs, endMs } = job;
  const lengthMs = endMs - startMs;
  const args = [
    ...[...LOCAL_ONLY, '-ss', seconds(startMs), '-i', path, '-t', seconds(lengthMs)],
    ...['-map', '0:v:0', '-map', '0:a:0?'],
    // H.264는 가로와 세로가 짝수여야 한다.
    ...['-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18'],
    ...['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'],
  ];
  await makeMp4(args, { ...job, lengthMs }, options);
}

/** 첫 번째 소리에서 구간만 꺼내 빠르기를 바꾼 WAV로 만든다. 받아쓰는 프로그램이 읽는 16kHz 모노다. */
export async function cutSound(job: SoundJob, options: ToolOptions = {}): Promise<void> {
  const { path, startMs, endMs, speed, out, signal } = job;
  const lengthMs = endMs - startMs;
  await runFfmpeg(
    [
      // -t를 -i 뒤에 쓰면 늦춘 다음의 길이로 잘라서 끝부분이 빠진다.
      ...[...LOCAL_ONLY, '-ss', seconds(startMs), '-t', seconds(lengthMs), '-i', path],
      // 소리가 화면보다 늦게 시작하면 앞을 조용하게 채운 다음에 늦춘다.
      ...['-map', '0:a:0', '-af', `aresample=${SOUND_RATE}:async=1:first_pts=0,atempo=${speed}`],
      ...['-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav', out],
    ],
    { lengthMs, signal },
    options,
  );
}

/** cutSound로 만든 WAV에 든 소리의 값 */
export async function readSound(wav: string): Promise<Int16Array> {
  const bytes = await readFile(wav);
  // FFmpeg는 소리 앞에 다른 정보도 적는다. 이름이 data인 덩어리까지 건너뛴다.
  let at = 12;
  while (bytes.toString('latin1', at, at + 4) !== 'data') at += 8 + bytes.readUInt32LE(at + 4);
  const from = bytes.byteOffset + at + 8;
  return new Int16Array(bytes.buffer.slice(from, from + bytes.readUInt32LE(at + 4)));
}
