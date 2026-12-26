import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Speech } from '@/core/api';
import {
  heardSpan,
  measuredPieces,
  ownWords,
  pieceCount,
  progressOf,
  SPEED,
  type Transcript,
  type TranscriptPiece,
  type TranscriptProblem,
  type TranscriptState,
  type TranscriptUpdate,
  type Word,
  wordsInReplay,
} from '@/core/transcript';
import type { Language } from '@/core/language';
import { measureVoice } from '@/core/voice';
import { VideoError } from './ffmpeg';
import { sourceOf } from './source';
import type { Store } from './store';
import { countChannels, cutSound, readSound, SOUND_RATE } from './video-file';
import { findYap, hear, TranscriptError, type YapOptions } from './yap';

/** 방송인의 말을 글로 옮긴다. 한 번에 방송 하나만 한다. */
export class Transcriber {
  private running?: { broadcastId: number; stop: AbortController };
  /** 마지막으로 받아쓰지 못한 이유. 앱을 끄면 잊는다 */
  private readonly problems = new Map<number, TranscriptProblem>();

  constructor(
    private readonly store: Store,
    private readonly onUpdate: (update: TranscriptUpdate) => void,
    private readonly options: YapOptions = {},
  ) {}

  view(broadcastId: number): Transcript {
    const state = this.stateOf(broadcastId);
    const pieces = this.store.transcript(broadcastId);
    // 예전에 받아쓴 방송을 다시 받아쓰는 중이면, 아직 남아 있는 예전 조각은 한 것으로 치지 않는다.
    return { pieces: state.isRunning ? measuredPieces(pieces) : pieces, ...state };
  }

  /** 그 방송에서 한 말. 시각은 방송의 시각이다 */
  speech(broadcastId: number): Speech {
    const { pieces, isRunning } = this.view(broadcastId);
    const source = this.store.source(broadcastId);
    const broadcast = this.store.broadcast(broadcastId);
    if (!source || !broadcast) return { words: [], untilMs: 0, isRunning, percent: 0 };
    const { durationMs } = broadcast;
    const { percent, untilMs, isDone } = progressOf(pieces, source, durationMs);
    const words = wordsInReplay(pieces, source, durationMs);
    return { words, untilMs, isRunning, percent: isDone ? 100 : percent };
  }

  /**
   * 아직 받아쓰지 않은 조각을 받아쓴다. 하던 방송이 있으면 멈춘다.
   * 말소리의 크기를 재기 전에 받아쓴 조각도 다시 받아쓴다. 새로 받아쓸 때까지 예전 것을 남겨 둔다.
   */
  async start(broadcastId: number): Promise<void> {
    this.stop();
    const stop = new AbortController();
    this.running = { broadcastId, stop };
    this.problems.delete(broadcastId);
    const pieces = measuredPieces(this.store.transcript(broadcastId));
    this.tell(broadcastId, { pieces });
    try {
      await this.transcribe(broadcastId, pieces, stop.signal);
    } catch (error) {
      if (!stop.signal.aborted) {
        console.error(error);
        this.problems.set(broadcastId, problemOf(error));
      }
    }
    // 멈췄으면 stop에서 이미 알렸다. 앱을 끄는 중이면 기록도 닫혀 있다.
    if (stop.signal.aborted) return;
    this.running = undefined;
    this.tellEnd(broadcastId);
  }

  /** 방송에서 쓰는 말을 바꾼다. 그 방송을 받아쓰는 중이면 멈춘다. 다른 말로 받아쓴 글은 지우지 않는다. */
  setLanguage(broadcastId: number, language: Language) {
    if (this.running?.broadcastId === broadcastId) this.stop();
    this.problems.delete(broadcastId);
    this.store.setLanguage(broadcastId, language);
  }

  stop() {
    const { running } = this;
    if (!running) return;
    this.running = undefined;
    running.stop.abort();
    this.tellEnd(running.broadcastId);
  }

  private async transcribe(broadcastId: number, done: TranscriptPiece[], signal: AbortSignal) {
    const yap = findYap(this.options);
    const source = sourceOf(this.store, broadcastId);
    if (source?.status !== 'linked') throw new TranscriptError('missing');
    const { path, durationMs } = source;
    const { language } = this.store.broadcast(broadcastId)!;
    const channels = await countChannels(path, this.options);
    if (channels === 0) throw new TranscriptError('noSound');
    signal.throwIfAborted();

    const folder = mkdtempSync(join(tmpdir(), 'lorecut-'));
    // 앱을 끌 때는 finally까지 기다려 주지 않는다. 멈추는 그 자리에서 치워 본다.
    // FFmpeg가 아직 꺼지지 않아 못 치울 수 있는데, 여기서 난 오류는 아무도 받지 못해 앱이 멈춘다.
    signal.addEventListener('abort', () => {
      try {
        rmSync(folder, { recursive: true, force: true });
      } catch {
        // finally에서 다시 치운다.
      }
    });
    try {
      const out = join(folder, 'sound.wav');
      let last = done.at(-1);
      for (let piece = done.length; piece < pieceCount(durationMs); piece++) {
        const heard = { path, ...heardSpan(piece, durationMs), speed: SPEED };
        await cutSound({ ...heard, out, signal }, this.options);
        const words = ownWords(
          await hearVoice(yap, out, language, signal),
          piece,
          last?.words.at(-1),
        );
        signal.throwIfAborted();
        last = { piece, words };
        this.store.savePiece(broadcastId, last);
        this.tell(broadcastId, { added: last });
      }
    } finally {
      // 방금 끈 FFmpeg가 마지막 파일을 만들었을 수 있어서 몇 번 더 치운다.
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
    }
  }

  private stateOf(broadcastId: number): TranscriptState {
    const problem = this.problems.get(broadcastId);
    return { isRunning: this.running?.broadcastId === broadcastId, ...(problem && { problem }) };
  }

  /** 끝나거나 멈췄다고 알린다. 다시 받아쓰다 말았으면 남아 있는 예전 조각도 도로 보여 준다. */
  private tellEnd(broadcastId: number) {
    const pieces = this.store.transcript(broadcastId);
    const hasOld = measuredPieces(pieces).length < pieces.length;
    this.tell(broadcastId, hasOld ? { pieces } : {});
  }

  private tell(broadcastId: number, news: Pick<TranscriptUpdate, 'pieces' | 'added'> = {}) {
    this.onUpdate({ broadcastId, ...this.stateOf(broadcastId), ...news });
  }
}

/** 소리를 글로 옮기고, 낱말마다 말소리의 크기를 잰다. 받아쓰려고 만든 소리로 재서 영상을 다시 풀지 않는다. */
async function hearVoice(
  yap: string,
  wav: string,
  language: Language,
  signal: AbortSignal,
): Promise<Word[]> {
  const words = await hear(yap, wav, language, signal);
  return words.length > 0 ? measureVoice(await readSound(wav), SOUND_RATE, words) : [];
}

function problemOf(error: unknown): TranscriptProblem {
  if (error instanceof TranscriptError) return error.reason;
  const reason = error instanceof VideoError && error.reason;
  return reason === 'noTool' || reason === 'noSpace' ? reason : 'failed';
}
