import { execFile, spawn } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { VideoProblem } from '@/core/api';

export class VideoError extends Error {
  constructor(
    readonly reason: VideoProblem,
    detail = '',
  ) {
    super(`영상을 다루지 못함: ${reason} ${detail}`.trim());
    this.name = 'VideoError';
  }
}

export interface ToolOptions {
  /** 설치된 프로그램을 찾아볼 폴더 */
  folders?: string[];
}

export interface MakeOptions {
  /** 얼마나 됐는지 0에서 1까지 */
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

interface RunJob extends MakeOptions {
  /** 다 만들었을 때의 길이 */
  lengthMs: number;
}

interface MakeJob extends RunJob {
  /** 새로 만들 파일. 이미 있으면 덮어쓰지 않고 실패한다 */
  out: string;
}

// 앱 아이콘으로 켜면 터미널의 PATH가 없다. 그래서 Homebrew가 설치하는 곳도 찾아본다.
const FOLDERS = [
  ...(process.env.PATH ?? '').split(delimiter),
  '/opt/homebrew/bin',
  '/usr/local/bin',
];
/** 영상 파일 안에 인터넷 주소가 적혀 있어도 따라가지 않는다. 파일마다 앞에 붙인다 */
export const LOCAL_ONLY = ['-protocol_whitelist', 'file,pipe'];

/** FFmpeg에 넘기는 시각 */
export const seconds = (ms: number) => (ms / 1_000).toFixed(3);

const FRAME_HEIGHT = 144;

const run = promisify(execFile);

/** 영상 파일에 적힌 정보를 읽는다. */
export async function probe<T>(path: string, args: string[], options: ToolOptions): Promise<T> {
  const tool = findFfmpeg('ffprobe', options);
  const { stdout } = await run(tool, [
    ...['-v', 'error', ...LOCAL_ONLY, ...args],
    ...['-of', 'json', path],
  ]).catch((error: Error) => {
    throw new VideoError('unreadable', error.message);
  });
  return JSON.parse(stdout) as T;
}

/** 그 시각의 화면을 작은 JPEG로 꺼낸다. */
export async function grabFrame(
  path: string,
  ms: number,
  height = FRAME_HEIGHT,
  options: ToolOptions = {},
) {
  const { stdout } = await run(
    findFfmpeg('ffmpeg', options),
    [
      ...['-v', 'error', '-nostdin', ...LOCAL_ONLY, '-ss', seconds(ms), '-i', path],
      ...['-map', '0:v:0', '-frames:v', '1', '-vf', `scale=-2:${height}`],
      ...['-c:v', 'mjpeg', '-q:v', '5', '-f', 'image2pipe', 'pipe:1'],
    ],
    { encoding: 'buffer' },
  );
  if (stdout.length === 0) throw new VideoError('outside', path);
  return stdout;
}

/** FFmpeg로 새 MP4를 만든다. args에는 무엇으로 어떻게 만들지만 적는다. */
export async function makeMp4(args: string[], job: MakeJob, options: ToolOptions = {}) {
  // 다 만든 뒤에 제 이름을 붙인다. 중간에 멈춰도 반쪽짜리 파일이 남지 않는다.
  const part = `${job.out}.part`;
  try {
    await runFfmpeg([...args, '-f', 'mp4', part], job, options);
    if (existsSync(job.out)) throw new VideoError('failed', '같은 이름의 파일이 이미 있음');
    renameSync(part, job.out);
  } finally {
    rmSync(part, { force: true });
  }
}

/** FFmpeg를 한 번 돌린다. 만들 파일은 args의 끝에 적는다. */
export async function runFfmpeg(args: string[], job: RunJob, options: ToolOptions = {}) {
  const { lengthMs, onProgress, signal } = job;
  const tool = findFfmpeg('ffmpeg', options);
  const child = spawn(tool, ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...args], {
    signal,
    killSignal: 'SIGKILL',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  child.stderr.on('data', (text: Buffer) => (said = (said + String(text)).slice(-2_000)));
  createInterface(child.stdout).on('line', (line) => {
    const doneMs = Number(/^out_time_us=(\d+)$/.exec(line)?.[1]) / 1_000;
    if (doneMs >= 0) onProgress?.(Math.min(1, doneMs / lengthMs));
  });
  const code = await new Promise<number | null>((done, fail) => {
    child.on('error', fail);
    child.on('close', done);
  });
  if (code !== 0) throw new VideoError(/No space left/.test(said) ? 'noSpace' : 'failed', said);
  onProgress?.(1);
}

export function findFfmpeg(name: 'ffmpeg' | 'ffprobe', options: ToolOptions): string {
  const tool = findTool(name, options);
  if (!tool) throw new VideoError('noTool');
  return tool;
}

/** 컴퓨터에 설치된 프로그램의 위치. 없으면 undefined */
export const findTool = (name: string, { folders = FOLDERS }: ToolOptions) =>
  folders.map((folder) => join(folder, name)).find((file) => existsSync(file));
