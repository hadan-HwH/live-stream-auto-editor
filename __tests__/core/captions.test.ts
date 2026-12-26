import { describe, expect, it } from 'vitest';
import { captionsFor, toSrt } from '@/core/captions';
import type { MemeCard } from '@/core/meme';
import type { Word } from '@/core/transcript';
import { board, meme, scene, text } from '../support/board';

const word = (text: string, startMs: number, endMs: number): Word => ({ text, startMs, endMs });
/** 방송 10초부터 한 말 */
const said = [
  word('야', 10_000, 10_300),
  word('이걸', 10_300, 10_700),
  word('이긴다고', 10_700, 11_400),
  word('진짜', 14_000, 14_400),
  word('미쳤다', 14_400, 15_000),
];
const memes = [{ id: 7, broadcastId: 1, startMs: 14_000, endMs: 16_000 }] as MemeCard[];
const cues = (clips: ReturnType<typeof scene>[]) =>
  captionsFor(board({ clips }), () => said, memes).map((t) => [t.text, t.startMs, t.endMs]);

describe('자동 자막', () => {
  it('쉬는 곳에서 나누고, 편집본의 시각으로 놓는다', () => {
    expect(cues([scene(1, 9, 16)])).toEqual([
      ['야 이걸 이긴다고', 1_000, 2_400],
      ['진짜 미쳤다', 5_000, 6_000],
    ]);
  });

  it('잘라 낸 말은 빼고, 빠르기에 맞춘다', () => {
    expect(cues([scene(1, 13, 16, { speed: 2 })])).toEqual([['진짜 미쳤다', 500, 1_000]]);
  });

  it('짤은 원래 방송에서 한 말을 쓴다. 소리를 껐거나 멈춘 화면이면 자막이 없다', () => {
    expect(cues([scene(1, 0, 1), meme(2, 7, 2)])).toEqual([['진짜 미쳤다', 1_000, 2_000]]);
    expect(cues([scene(1, 9, 16, { volume: 0 }), scene(2, 9, 16, { still: 10_000 })])).toEqual([]);
  });

  it('너무 길면 나누고, 낱말마다 언제 말했는지 남긴다', () => {
    const long = Array.from({ length: 6 }, (_, i) => word('다섯글자다', i * 400, i * 400 + 400));
    const made = captionsFor(board({ clips: [scene(1, 0, 9)] }), () => long, []);
    expect(made.length).toBeGreaterThan(1);
    expect(made[0]!.beats).toEqual([0, 400]);
    for (const { text } of made) expect(text.length).toBeLessThanOrEqual(14);
  });

  it('조용하다가 처음 한 말은 받아쓰기가 일찍 적는다. 말의 길이에 맞게 늦춘다', () => {
    const early = [word('와', 1_000, 2_200)];
    const [cue] = captionsFor(board({ clips: [scene(1, 0, 9)] }), () => early, []);
    expect(cue!.startMs).toBeGreaterThanOrEqual(1_700);
    expect(cue!.endMs).toBeGreaterThanOrEqual(2_200);
  });

  it('삐 소리로 덮은 말은 자막에서도 가린다', () => {
    const bleeps = [{ startMs: 10_650, endMs: 11_450 }];
    expect(cues([scene(1, 9, 13, { bleeps })])).toEqual([['야 이걸 ****', 1_000, 2_400]]);
  });

  it('SRT로 적는다', () => {
    const texts = [text(2, 61, 62.5, { text: '둘' }), text(1, 0, 1, { text: '하나' })];
    expect(toSrt(texts)).toBe(
      '1\n00:00:00,000 --> 00:00:01,000\n하나\n\n2\n00:01:01,000 --> 00:01:02,500\n둘\n',
    );
  });
});

it('영어는 글자 너비가 절반이라 더 많은 글자를 담는다', () => {
  const spoken = 'that is the easiest round of the day'.split(' ');
  const words = spoken.map((text, i) => word(text, i * 300, i * 300 + 300));
  const made = captionsFor(board({ clips: [scene(1, 0, 9)] }), () => words, []);
  expect(made.map((cue) => cue.text)).toEqual(['that is the easiest', 'round of the day']);
});
