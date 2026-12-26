import type { EditView } from '@/core/api';
import { BLEEP } from '@/core/bleep';
import { boardMs } from '@/core/board';
import { linesOn, type Chats } from '@/core/chat-overlay';
import type { Board, Clip } from '@/core/edit';
import { materialOf } from '@/core/material';
import { comingUp, playingAt, warmUp, type Playing } from '@/core/play';
import type { Size } from '@/core/stage';
import { layOut } from '@/core/timeline';
import type { Clock } from './clock';
import { drawBoard, type Picture } from './draw';
import { clipUrl } from './video-url';

/** 이만큼 앞서 다음 클립을 열어 둔다 */
const AHEAD_MS = 2_500;
/** 소리와 얹은 화면이 이보다 어긋나면 다시 맞춘다 */
const DRIFT_S = 0.2;
/** 재생기가 이만큼 멈춰 있으면 기다리지 않고 넘어간다 */
const STUCK_MS = 1_500;

/** 손잡이를 끄는 동안에는 소리를 내지 않는다 */
const QUIET = { gain: 0, bleep: 0 };

interface Media {
  url: string;
  el: HTMLVideoElement | HTMLImageElement;
  isBroken: boolean;
  /** 마지막으로 가라고 한 곳(초) */
  askedS: number | null;
  /** 원래보다 크게 들려줄 때만 만든다 */
  boost?: GainNode;
  /** 시작하기 전부터 소리 없이 돌고 있다 */
  isWarm?: boolean;
}

interface Listeners {
  onPlaying: (isPlaying: boolean) => void;
  /** 화면을 새로 그렸다 */
  onDraw: () => void;
  /** 파일을 열지 못했다 */
  onBroken: () => void;
}

/** 편집본을 캔버스에 틀어 준다. 영상 파일마다 보이지 않는 재생기를 두고 그 화면을 옮겨 그린다. */
export class Player {
  private media = new Map<number, Media>();
  private board: Board | null = null;
  private from: EditView | null = null;
  private chats: Chats = {};
  /** 손잡이를 끄는 동안 볼 곳 */
  private peek: { clip: Clip; atMs: number } | null = null;
  private isPlaying = false;
  private rate = 1;
  private lastMs = 0;
  private stuck = { atS: -1, sinceMs: 0 };
  /** 틀고 나서 제 속도로 움직이기까지 걸리는 시간. 컴퓨터마다 달라서 클립이 바뀔 때마다 고쳐 잡는다 */
  private lagMs = 50;
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private audio: AudioContext | undefined;
  /** 덮은 곳에서 나는 삐 소리의 크기. 처음 덮을 때 만든다 */
  private tone: GainNode | undefined;
  private isClosed = false;
  private playing: Playing[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private clock: Clock,
    private on: Listeners,
  ) {}

  show(board: Board, from: EditView, chats: Chats, peek: { clip: Clip; atMs: number } | null) {
    this.board = board;
    this.from = from;
    this.chats = chats;
    this.peek = peek;
    this.refresh();
  }

  /** 다음 화면을 그릴 때 맞춘다. */
  refresh = () => {
    if (this.isClosed || this.frame) return;
    const run = () => {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.timer);
      this.frame = 0;
      this.tick();
    };
    this.frame = requestAnimationFrame(run);
    // 창이 가려지면 위의 것은 오지 않는다.
    this.timer = setTimeout(run, 120);
  };

  play(rate = 1) {
    if (!this.board || boardMs(this.board) === 0) return;
    if (this.clock.get() >= boardMs(this.board)) this.clock.set(0);
    this.rate = rate;
    this.lastMs = performance.now();
    this.stuck = { atS: -1, sinceMs: this.lastMs };
    if (!this.isPlaying) this.on.onPlaying(true);
    this.isPlaying = true;
    this.refresh();
  }

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    for (const { el } of this.media.values()) if (el instanceof HTMLVideoElement) el.pause();
    this.setTone(0);
    this.on.onPlaying(false);
    this.refresh();
  }

  seek(ms: number) {
    this.clock.set(Math.max(0, ms));
    this.lastMs = performance.now();
    this.refresh();
  }

  close() {
    this.isClosed = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    for (const key of this.media.keys()) this.drop(key);
    void this.audio?.close();
  }

  /** 지금 그린 것들과 그 원본의 크기 */
  shown = () => this.playing.map((item) => ({ item, picture: this.pictureOf(item) }));

  /** 앱이 열지 못한 파일을 쓰는 클립인지 */
  isBroken = (key: number) => this.media.get(key)?.isBroken ?? false;

  /** 지금 화면을 원래 크기로 그려서 돌려준다. */
  take({ width, height }: Size): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const ctx = canvas.getContext('2d')!;
    drawBoard(ctx, { width, height }, this.board!, this.clock.get(), this.playing, this);
    return canvas;
  }

  private tick() {
    const { board } = this;
    if (!board || this.isClosed) return;
    const now = performance.now();
    if (this.isPlaying) this.advance(board, now);
    this.lastMs = now;
    const ms = this.clock.get();
    if (this.isPlaying && ms >= boardMs(board)) this.pause();

    const { peek } = this;
    const active = peek
      ? [{ ...QUIET, ...peek, key: this.keyOf(peek.clip), layer: 'main' as const, passedMs: 0 }]
      : playingAt(board, ms);
    const coming = peek ? [] : comingUp(board, ms, AHEAD_MS);
    const keep = new Set([...active, ...coming].map((p) => p.key));
    for (const key of this.media.keys()) if (!keep.has(key)) this.drop(key);
    const activeKeys = new Set(active.map((p) => p.key));
    for (const item of coming) if (!activeKeys.has(item.key)) this.warm(item);
    for (const item of active) this.aim(item, this.isPlaying);
    if (this.isPlaying) this.setTone(Math.max(0, ...active.map((p) => p.bleep)));

    const main = active.filter((p) => p.layer === 'main' || p.layer === 'tail');
    // 아직 열고 있으면 앞의 화면을 그대로 둔다. 그래야 까맣게 깜빡이지 않는다.
    if (main.every((p) => this.isReady(p))) {
      this.playing = active;
      const { width, height } = this.canvas;
      const on = peek ? { ...board, effects: [], texts: [] } : board;
      const ctx = this.canvas.getContext('2d')!;
      drawBoard(ctx, { width, height }, on, ms, active, this);
      const el = this.media.get(active.find((p) => p.layer === 'main')?.key ?? -1)?.el;
      this.canvas.dataset.at = el instanceof HTMLVideoElement ? String(el.currentTime) : '';
      this.on.onDraw();
    }
    if (this.isPlaying) this.refresh();
  }

  /** 보이는 영상이 간 만큼 재생 위치를 옮긴다. 영상이 없으면 시계로 잰다. */
  private advance(board: Board, now: number) {
    const ms = this.clock.get();
    const byClock = ms + (now - this.lastMs) * this.rate;
    const main = playingAt(board, ms).find((p) => p.layer === 'main');
    const media = main && this.media.get(main.key);
    const el = media?.el;
    if (!main || main.clip.still !== undefined || !el || media.isBroken) {
      return this.clock.set(byClock);
    }
    if (!(el instanceof HTMLVideoElement)) return this.clock.set(byClock);
    if (el.currentTime !== this.stuck.atS) this.stuck = { atS: el.currentTime, sinceMs: now };
    // 소리가 화면보다 길거나 파일이 일찍 끝나면 영상이 더 가지 않는다.
    if (el.ended || now - this.stuck.sinceMs > STUCK_MS) return this.clock.set(byClock);
    if (el.paused || el.seeking || el.readyState < 2) return;
    const { fromMs } = layOut(board.clips).find(({ clip }) => clip.id === main.clip.id)!;
    const sourceMs = el.currentTime * 1_000 - this.shiftOf(main.clip);
    const seenMs = fromMs + (sourceMs - main.clip.startMs) / (main.clip.speed ?? 1);
    if (seenMs > ms && seenMs < ms + 1_000) this.clock.set(seenMs);
  }

  /** 곧 나올 재생기를 조금 앞에 맞춰 두고, 때가 되면 소리 없이 먼저 튼다. */
  private warm(item: Playing) {
    const { clip, key } = item;
    if (!this.isPlaying || clip.still !== undefined) return this.aim(item, false);
    const shiftMs = this.shiftOf(clip);
    const headMs = clip.startMs + shiftMs;
    const { atMs, isDue } = warmUp(item, { rate: this.rate, lagMs: this.lagMs, headMs });
    if (!isDue) return this.aim({ ...item, atMs }, false);
    const media = this.media.get(key);
    const el = media?.el;
    if (!media || !(el instanceof HTMLVideoElement)) return this.aim(item, false);
    if (media.isWarm && !el.paused) return;
    // 앞에서 기다리지 못했으면 먼저 틀지 않는다. 먼저 틀면 그만큼 앞부분을 건너뛴다.
    const isWaiting = media.askedS === (atMs + shiftMs) / 1_000 && !el.seeking;
    if (!isWaiting || el.readyState < 3) return this.aim(item, false);
    media.isWarm = true;
    this.run(media, clip, 0);
  }

  /** 재생기를 그 시각에 맞춘다. 없으면 연다. */
  private aim(item: Playing, isPlaying: boolean) {
    const { clip, key, layer, atMs, gain } = item;
    const media = this.open(key, clip);
    if (!media || !(media.el instanceof HTMLVideoElement)) return;
    const { el } = media;
    const toS = ((clip.still ?? atMs) + this.shiftOf(clip)) / 1_000;
    if (isPlaying && clip.still === undefined) {
      if (media.isWarm && !el.paused) {
        this.learnLag(((el.currentTime - toS) * 1_000) / ((clip.speed ?? 1) * this.rate));
      }
      media.isWarm = false;
      const isOff = Math.abs(el.currentTime - toS) > (el.paused ? 0.05 : DRIFT_S);
      // 이어진 화면은 재생 위치가 영상을 따라가므로 멈춰 있을 때만 맞춘다.
      const isLeading = layer === 'main' && !el.paused;
      if (isOff && !el.seeking && !isLeading) el.currentTime = toS;
      else if (isOff && isLeading && Math.abs(el.currentTime - toS) > 1 && !el.seeking) {
        el.currentTime = toS;
      }
      this.run(media, clip, gain);
      return;
    }
    if (!el.paused) el.pause();
    media.isWarm = false;
    if (media.askedS === toS || el.seeking) return;
    media.askedS = toS;
    if (Math.abs(el.currentTime - toS) > 0.0005) el.currentTime = toS;
  }

  private run(media: Media, clip: Clip, gain: number) {
    const el = media.el as HTMLVideoElement;
    el.playbackRate = Math.min(Math.max((clip.speed ?? 1) * this.rate, 0.0625), 16);
    this.setGain(media, gain);
    media.askedS = null;
    // 틀자마자 멈추면 실패로 알려 온다. 진짜 문제는 error로 온다.
    if (el.paused && !el.ended) void el.play().catch(() => {});
  }

  /** 미리 튼 재생기가 시작하는 순간 얼마나 앞서 있었는지 보고, 다음에 먼저 틀 만큼을 고친다. */
  private learnLag(aheadMs: number) {
    if (Math.abs(aheadMs) > 150) return;
    this.lagMs = Math.min(Math.max(this.lagMs - aheadMs / 2, 0), 200);
  }

  private wake(): AudioContext {
    this.audio ??= new AudioContext();
    void this.audio.resume();
    return this.audio;
  }

  private setTone(gain: number) {
    if (gain > 0 && !this.tone) {
      const audio = this.wake();
      this.tone = audio.createGain();
      const wave = new OscillatorNode(audio, { frequency: BLEEP.hz });
      wave.connect(this.tone).connect(audio.destination);
      wave.start();
    }
    if (this.tone) this.tone.gain.value = gain * BLEEP.level;
  }

  private setGain(media: Media, gain: number) {
    const el = media.el as HTMLVideoElement;
    if (gain > 1 && !media.boost) {
      const audio = this.wake();
      media.boost = audio.createGain();
      audio.createMediaElementSource(el).connect(media.boost).connect(audio.destination);
    }
    el.volume = Math.min(gain, 1);
    if (media.boost) media.boost.gain.value = Math.max(gain, 1);
  }

  private open(key: number, clip: Clip): Media | null {
    const url = clipUrl(clip, materialOf(clip, this.from!));
    const known = this.media.get(key);
    if (known?.url === url) return known;
    if (known) this.drop(key);
    if (!url) return null;
    const file = clip.kind === 'file' && this.from!.files.find((f) => f.id === clip.fileId);
    const el = document.createElement(file && file.kind === 'image' ? 'img' : 'video');
    const media: Media = { url, el, isBroken: false, askedS: null };
    this.media.set(key, media);
    el.crossOrigin = 'anonymous';
    el.addEventListener('error', () => {
      if (this.media.get(key) !== media) return;
      media.isBroken = true;
      this.on.onBroken();
      this.refresh();
    });
    if (el instanceof HTMLVideoElement) {
      el.preload = 'auto';
      for (const name of ['loadeddata', 'seeked', 'canplay']) {
        el.addEventListener(name, this.refresh);
      }
    } else el.addEventListener('load', this.refresh);
    el.src = url;
    return media;
  }

  private drop(key: number) {
    const media = this.media.get(key);
    this.media.delete(key);
    if (!(media?.el instanceof HTMLVideoElement)) return;
    media.boost?.disconnect();
    media.el.pause();
    media.el.removeAttribute('src');
    media.el.load();
  }

  private keyOf(clip: Clip): number {
    const placed = layOut(this.board!.clips).find((at) => at.clip.id === clip.id);
    if (!placed) return clip.id;
    return playingAt(this.board!, placed.fromMs).find((p) => p.layer === 'main')!.key;
  }

  /** 원본의 시각에 더하면 재생기의 시각이 된다 */
  private shiftOf(clip: Clip) {
    const { offsetMs, firstMs } = materialOf(clip, this.from!);
    return offsetMs + firstMs;
  }

  private isReady({ key }: Playing) {
    const media = this.media.get(key);
    // 볼 수 없는 클립은 기다리지 않고 까맣게 둔다.
    if (!media || media.isBroken) return true;
    const { el } = media;
    if (el instanceof HTMLImageElement) return el.complete;
    return el.readyState >= 2 && !el.seeking;
  }

  chatOf = ({ clip, atMs }: Playing): string[] =>
    linesOn(clip, atMs, this.from!.memes, this.chats).map(({ text }) => text);

  pictureOf = ({ key }: Playing): Picture | null => {
    const media = this.media.get(key);
    if (!media || media.isBroken) return null;
    const { el } = media;
    if (el instanceof HTMLImageElement) {
      const { naturalWidth: width, naturalHeight: height } = el;
      return width > 0 ? { image: el, width, height } : null;
    }
    const { videoWidth: width, videoHeight: height } = el;
    return el.readyState >= 2 && width > 0 ? { image: el, width, height } : null;
  };
}
