import { beforeEach, describe, expect, it } from 'vitest';
import { ReplayFollower, type ReplayPage } from '@/core/replay-follower';
import { SEC } from '../support/chat';

const page = (atSec: number, paused = false): ReplayPage => ({
  adPlaying: false,
  atMs: atSec * SEC,
  paused,
});
const stopped = (atSec: number) => page(atSec, true);
const ad: ReplayPage = { adPlaying: true };

let follower: ReplayFollower;
beforeEach(() => {
  follower = new ReplayFollower();
  follower.opened(500 * SEC);
});

describe('다시보기를 새로 열었을 때', () => {
  it('플레이어가 아직 없으면 기다린다', () => {
    expect(follower.see(null)).toEqual({ state: { status: 'loading', atMs: 500 * SEC } });
  });

  it('30초가 넘도록 본편이 나타나지 않으면 실패로 본다', () => {
    follower.see(null, 0);
    expect(follower.see(null, 30 * SEC).state.status).toBe('loading');
    expect(follower.see(null, 31 * SEC)).toEqual({ state: { status: 'failed', atMs: null } });
  });

  it('본편이 스스로 시작하기 전에는 건드리지 않는다. 건드리면 광고를 건너뛰게 된다', () => {
    expect(follower.see(stopped(0))).toEqual({
      state: { status: 'loading', atMs: 500 * SEC },
    });
  });

  it('광고가 나오는 동안 기다린다', () => {
    expect(follower.see(ad)).toEqual({ state: { status: 'ad', atMs: 500 * SEC } });
  });

  it('주소에 적은 시각에서 시작하면 그대로 둔다', () => {
    expect(follower.see(page(500.4))).toEqual({ state: { status: 'playing', atMs: 500.4 * SEC } });
  });

  it('광고 중에 다른 후보를 누르면, 광고가 끝난 뒤 그 후보로 옮긴다', () => {
    follower.see(ad);
    follower.goTo(900 * SEC);
    expect(follower.see(ad)).toEqual({ state: { status: 'ad', atMs: 900 * SEC } });
    expect(follower.see(page(500.2))).toEqual({
      state: { status: 'playing', atMs: 900 * SEC },
      seekToMs: 900 * SEC,
    });
  });
});

describe('재생하고 있을 때', () => {
  beforeEach(() => {
    follower.see(page(500));
  });

  it('다른 후보를 누르면 한 번만 옮긴다', () => {
    follower.goTo(100 * SEC);
    expect(follower.see(page(507)).seekToMs).toBe(100 * SEC);
    expect(follower.see(page(100.3))).toEqual({ state: { status: 'playing', atMs: 100.3 * SEC } });
  });

  it('멈춰 둔 채 같은 후보를 다시 누르면 처음부터 다시 재생한다', () => {
    follower.goTo(500 * SEC);
    expect(follower.see(stopped(501)).seekToMs).toBe(500 * SEC);
  });

  it('사람이 직접 멈추거나 옮기면 따라가기만 한다', () => {
    expect(follower.see(stopped(700))).toEqual({
      state: { status: 'paused', atMs: 700 * SEC },
    });
  });

  it('중간 광고가 나오면 끝난 뒤에 옮긴다', () => {
    follower.goTo(100 * SEC);
    expect(follower.see(ad)).toEqual({ state: { status: 'ad', atMs: 100 * SEC } });
    expect(follower.see(page(507)).seekToMs).toBe(100 * SEC);
  });

  it('고른 후보 없이 중간 광고가 나오면 보던 시각을 알려준다', () => {
    follower.see(page(507));
    expect(follower.see(ad)).toEqual({ state: { status: 'ad', atMs: 507 * SEC } });
  });

  it('옮기는 동안 페이지가 다른 시각을 알려도 가려던 시각을 알려준다', () => {
    follower.goTo(900 * SEC);
    follower.see(page(502), 0);
    // SOOP은 다른 파일로 옮길 때 잠깐 그 파일의 처음을 알린다.
    expect(follower.see(page(600), 300)).toEqual({ state: { status: 'playing', atMs: 900 * SEC } });
    expect(follower.see(stopped(600), 600).state).toEqual({ status: 'paused', atMs: 900 * SEC });
    expect(follower.see(page(900.2), 900).state).toEqual({ status: 'playing', atMs: 900.2 * SEC });
    // 다 옮긴 뒤에는 사람이 직접 옮긴 것이다.
    expect(follower.see(page(100), 1_200).state).toEqual({ status: 'playing', atMs: 100 * SEC });
  });

  it('10초가 지나도 옮기지 못했으면 페이지가 알리는 시각을 믿는다', () => {
    follower.goTo(900 * SEC);
    follower.see(page(502), 0);
    expect(follower.see(page(510), 9 * SEC).state.atMs).toBe(900 * SEC);
    expect(follower.see(page(512), 11 * SEC).state.atMs).toBe(512 * SEC);
  });

  it('다음 파일로 넘어가느라 잠깐 영상이 없으면 가려던 시각을 알려주며 기다린다', () => {
    follower.goTo(900 * SEC);
    expect(follower.see(page(507), 60 * SEC).seekToMs).toBe(900 * SEC);
    expect(follower.see(null, 61 * SEC)).toEqual({
      state: { status: 'loading', atMs: 900 * SEC },
    });
    expect(follower.see(page(900.2))).toEqual({ state: { status: 'playing', atMs: 900.2 * SEC } });
  });
});

describe('구간만 재생할 때', () => {
  beforeEach(() => {
    follower.see(page(500));
    follower.goTo(100 * SEC, 110 * SEC);
    follower.see(page(501));
    follower.see(page(100.1));
  });

  it('끝까지 얼마나 남았는지 알려주고, 끝에 오면 한 번만 멈춘다', () => {
    expect(follower.see(page(109.8))).toEqual({
      state: { status: 'playing', atMs: 109.8 * SEC },
      endsInMs: 200,
    });
    expect(follower.see(page(110.1))).toEqual({
      state: { status: 'paused', atMs: 110.1 * SEC },
      pause: true,
    });
    expect(follower.see(page(110.2))).toEqual({ state: { status: 'playing', atMs: 110.2 * SEC } });
  });

  it('사람이 끝보다 훨씬 뒤로 옮기면 멈추지 않는다', () => {
    expect(follower.see(page(300))).toEqual({ state: { status: 'playing', atMs: 300 * SEC } });
  });

  it('다른 곳을 누르면 앞의 끝은 잊는다', () => {
    follower.goTo(105 * SEC);
    follower.see(page(103));
    follower.see(page(105.1));
    expect(follower.see(page(110.1))).toEqual({ state: { status: 'playing', atMs: 110.1 * SEC } });
  });

  it('페이지를 새로 열어도 끝에서 멈춘다', () => {
    follower.opened(100 * SEC, 110 * SEC);
    follower.see(page(100.2));
    expect(follower.see(page(110)).pause).toBe(true);
  });
});
