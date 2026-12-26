import { describe, expect, it } from 'vitest';
import { emoteOnlySpans } from '@/core/emote-only';
import { crowd, MIN, SEC, steady } from '../support/chat';

const emotes = (fromMs: number, toMs: number) =>
  steady('{:d_126:}', toMs - fromMs, 2).map((m) => ({ ...m, atMs: m.atMs + fromMs }));

describe('emoteOnlySpans', () => {
  it('글 없이 이모티콘만 10분 넘게 올라온 구간을 찾는다', () => {
    const messages = [
      ...crowd('이제 경기 시작한다', 20 * MIN, 1),
      ...emotes(20 * MIN, 50 * MIN),
      ...crowd('드디어 풀렸다', 50 * MIN, 1),
    ];
    expect(emoteOnlySpans(messages, 60 * MIN)).toEqual([{ startMs: 20 * MIN, endMs: 50 * MIN }]);
  });

  it('방송이 끝날 때까지 이어져도 찾는다', () => {
    expect(emoteOnlySpans(emotes(0, 30 * MIN), 30 * MIN)).toEqual([
      { startMs: 0, endMs: 30 * MIN },
    ]);
  });

  it('글이 섞여 있거나 10분이 안 되면 알리지 않는다', () => {
    const mixed = [...emotes(0, 30 * MIN), ...steady('재밌다', 30 * MIN)];
    expect(emoteOnlySpans(mixed, 30 * MIN)).toEqual([]);
    const short = [...emotes(0, 9 * MIN), ...crowd('이제 글도 쓴다', 9 * MIN, 1)];
    expect(emoteOnlySpans(short, 12 * MIN)).toEqual([]);
  });

  it('채팅이 거의 없는 시간은 알리지 않는다', () => {
    expect(emoteOnlySpans([], 60 * MIN)).toEqual([]);
    expect(emoteOnlySpans(crowd('{:d_126:}', 30 * MIN + SEC, 3), 60 * MIN)).toEqual([]);
  });
});
