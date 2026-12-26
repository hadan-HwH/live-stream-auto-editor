import type { ReplayState } from './api';

/** 다시보기 페이지에서 읽은 본편의 모습. 광고가 나오는 동안에는 본편이 어디인지 알 수 없다 */
export type ReplayPage = { adPlaying: true } | { adPlaying: false; atMs: number; paused: boolean };

export interface ReplayStep {
  state: ReplayState;
  /** 값이 있으면 본편을 이 시각으로 옮겨 재생한다 */
  seekToMs?: number;
  /** 구간의 끝에 와서 본편을 멈춘다 */
  pause?: true;
  /** 구간의 끝까지 남은 시간 */
  endsInMs?: number;
}

const NEAR_MS = 3_000;
const MOVING_MS = 10_000;
const NO_PLAYER_MS = 30_000;

/**
 * 다시보기 페이지를 지켜보다가 고른 시각으로 옮길 때를 정한다.
 * 광고는 건너뛰지 않는다. 그래서 본편이 스스로 시작할 때까지, 그리고 광고가 끝날 때까지 기다린다.
 */
export class ReplayFollower {
  private started = false;
  /** 옮겨 가야 할 시각. 옮기고 나면 비운다 */
  private targetMs: number | null = null;
  /** 마지막으로 본 시각이나 방금 옮긴 시각 */
  private lastMs: number | null = null;
  private untilMs: number | null = null;
  /** 옮기기 시작한 때. 그 시각에 가면 비운다 */
  private movingSinceMs: number | null = null;
  /** 본편이 보이지 않기 시작한 때 */
  private missingSinceMs: number | null = null;

  /** 이 시각이 적힌 주소로 페이지를 새로 열었다. */
  opened(targetMs: number, untilMs?: number) {
    this.started = false;
    this.goTo(targetMs, untilMs);
  }

  /** untilMs가 있으면 거기까지만 재생한다. */
  goTo(targetMs: number, untilMs: number | null = null) {
    this.targetMs = targetMs;
    this.untilMs = untilMs;
  }

  /** 페이지를 볼 때마다 부른다. 본편을 찾을 수 없으면 null을 넣는다. */
  see(page: ReplayPage | null, nowMs = Date.now()): ReplayStep {
    this.missingSinceMs = page ? null : (this.missingSinceMs ?? nowMs);
    if (this.missingSinceMs !== null && nowMs - this.missingSinceMs > NO_PLAYER_MS) {
      return { state: { status: 'failed', atMs: null } };
    }
    const waitingMs = this.targetMs ?? this.lastMs;
    if (page?.adPlaying) return { state: { status: 'ad', atMs: waitingMs } };
    if (!page || (!this.started && page.paused)) {
      return { state: { status: 'loading', atMs: waitingMs } };
    }
    if (!this.started) {
      this.started = true;
      if (this.targetMs !== null && Math.abs(page.atMs - this.targetMs) <= NEAR_MS) {
        this.targetMs = null;
      }
    }
    if (this.targetMs !== null) {
      const seekToMs = this.targetMs;
      this.targetMs = null;
      this.lastMs = seekToMs;
      this.movingSinceMs = nowMs;
      return { state: { status: 'playing', atMs: seekToMs }, seekToMs };
    }
    // SOOP은 다른 파일로 옮기는 동안 잠깐 그 파일의 처음을 알린다. 그때는 가려던 시각을 알린다.
    const isMoving =
      this.movingSinceMs !== null &&
      nowMs - this.movingSinceMs < MOVING_MS &&
      Math.abs(page.atMs - this.lastMs!) > NEAR_MS;
    if (isMoving) {
      return { state: { status: page.paused ? 'paused' : 'playing', atMs: this.lastMs } };
    }
    this.movingSinceMs = null;
    const { atMs } = page;
    this.lastMs = atMs;
    if (page.paused) return { state: { status: 'paused', atMs } };
    if (this.untilMs === null) return { state: { status: 'playing', atMs } };

    const endsInMs = this.untilMs - atMs;
    if (endsInMs > 0) return { state: { status: 'playing', atMs }, endsInMs };
    this.untilMs = null;
    const jumpedPast = -endsInMs > NEAR_MS;
    return jumpedPast
      ? { state: { status: 'playing', atMs } }
      : { state: { status: 'paused', atMs }, pause: true };
  }
}
