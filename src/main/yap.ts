import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { platform, release } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { Language } from '@/core/language';
import type { TranscriptProblem, Word } from '@/core/transcript';
import { findTool, type ToolOptions } from './ffmpeg';

export class TranscriptError extends Error {
  constructor(readonly reason: TranscriptProblem) {
    super(`말을 글로 옮기지 못함: ${reason}`);
    this.name = 'TranscriptError';
  }
}

export interface YapOptions extends ToolOptions {
  /** 이 컴퓨터의 운영체제. 맥이면 darwin이다 */
  system?: { platform: string; release: string };
}

/** macOS 26은 안에서 쓰는 버전이 25로 시작한다. 이보다 낮으면 yap이 쓰는 음성 인식이 없다 */
const MACOS_26 = 25;
/** 16kHz 모노 WAV의 0.03초. 이보다 짧은 소리에는 말이 없고, 빈 소리를 주면 yap이 끝나지 않는다 */
const MIN_BYTES = 1_000;
const MAX_JSON_BYTES = 64 * 1024 * 1024;

/** 맥의 음성 인식에서 쓰는 말 이름 */
const LOCALES: Record<Language, string> = { ko: 'ko-KR', en: 'en-US' };

/** 음성 자료를 준비하지 못했을 때 다시 부르기 전에 쉬는 시간 */
const RESTS_MS = [500, 1_000, 2_000];

const run = promisify(execFile);

/** 맥의 음성 인식을 부르는 프로그램 yap의 위치. 쓸 수 없으면 이유를 알린다. */
export function findYap({
  system = { platform: platform(), release: release() },
  ...options
}: YapOptions = {}): string {
  const isNew = system.platform === 'darwin' && parseInt(system.release) >= MACOS_26;
  if (!isNew) throw new TranscriptError('oldSystem');
  const yap = findTool('yap', options);
  if (!yap) throw new TranscriptError('noYap');
  return yap;
}

/**
 * yap을 부른다. 맥의 기본 언어가 아닌 말은 macOS가 음성 자료를 그때그때 준비하는데,
 * 앞서 부른 yap이 끝난 지 1초가 안 되면 준비가 자주 끊긴다. 그래서 쉬었다가 다시 부른다.
 */
async function transcribe(yap: string, wav: string, language: Language, signal?: AbortSignal) {
  const args = ['transcribe', '--locale', LOCALES[language], '--json', '--word-timestamps', wav];
  for (const restMs of [...RESTS_MS, null]) {
    try {
      const options = { signal, killSignal: 'SIGKILL', maxBuffer: MAX_JSON_BYTES } as const;
      return (await run(yap, args, options)).stdout;
    } catch (error) {
      const { stderr } = error as { stderr?: string };
      if (signal?.aborted || !stderr?.includes('Downloading required assets')) throw error;
    }
    if (restMs !== null) await sleep(restMs, undefined, { signal });
  }
  throw new TranscriptError('noVoiceData');
}

/** 소리를 글로 옮긴다. 낱말의 시각은 그 소리의 처음이 0이다. */
export async function hear(
  yap: string,
  wav: string,
  language: Language,
  signal?: AbortSignal,
): Promise<Word[]> {
  if (statSync(wav).size < MIN_BYTES) return [];
  const stdout = await transcribe(yap, wav, language, signal);
  // yap은 중간에 멈춰도 성공했다고 알린다. JSON으로 읽히지 않으면 여기서 실패한다.
  const { segments } = JSON.parse(stdout) as {
    segments: { words: { start: number; end: number; text: string }[] }[];
  };
  const toMs = (seconds: number) => Math.round(seconds * 1_000);
  return segments.flatMap(({ words }) =>
    words.map(({ text, start, end }) => ({ text, startMs: toMs(start), endMs: toMs(end) })),
  );
}
