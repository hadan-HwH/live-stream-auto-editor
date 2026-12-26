import { describe, expect, it } from 'vitest';
import { CAPTION_STYLE } from '@/core/text';
import { bleepScript, cutScript, scriptOf, type ScriptItem, type Speeches } from '@/core/script';
import type { MemeCard } from '@/core/meme';
import type { Clip } from '@/core/edit';
import type { Word } from '@/core/transcript';
import { totalMs } from '@/core/timeline';
import { board, file, meme, scene, text } from '../support/board';

const say = (...words: [text: string, startS: number, endS: number][]): Word[] =>
  words.map(([said, startS, endS]) => ({
    text: said,
    startMs: Math.round(startS * 1_000),
    endMs: Math.round(endS * 1_000),
  }));
/** 11초부터 이어서 한 말과, 2초 쉬고 한 말 */
const words = say(
  ['이걸', 11, 11.5],
  ['진짜', 11.5, 12],
  ['이긴다고', 12, 13],
  ['레전드네', 15, 16],
);
const speeches = (said = words, untilMs = 1_000_000): Speeches => ({
  1: { words: said, untilMs },
});
const memes = [{ id: 7, broadcastId: 1, startMs: 11_000, endMs: 14_000 }] as MemeCard[];
const script = (clips: Clip[], from: Partial<Parameters<typeof scriptOf>[1]> = {}, gapMs = 500) =>
  scriptOf({ clips }, { speeches: speeches(), memes: [], ...from }, gapMs);
/** 조각을 [무엇, 시작, 끝]으로 줄인다. 시각은 초다 */
const short = (items: ScriptItem[]) =>
  items.map((i) => [i.text ?? i.kind, i.startMs / 1_000, i.endMs / 1_000]);
const spans = (clips: Clip[]) => clips.map((c) => [c.startMs / 1_000, c.endMs / 1_000]);

describe('대본', () => {
  it('들리는 말을 편집본의 시각으로 적고, 쉬는 곳을 말 사이에 끼운다', () => {
    const [part] = script([scene(1, 10, 18)]);
    expect(part).toMatchObject({ clipId: 1, startMs: 0, endMs: 8_000 });
    // 쉬는 곳은 앞뒤 말에서 0.1초씩 떨어져 있다.
    expect(short(part!.items)).toEqual([
      ['gap', 0, 0.9],
      ['이걸', 1, 1.5],
      ['진짜', 1.5, 2],
      ['이긴다고', 2, 3],
      ['gap', 3.1, 4.9],
      ['레전드네', 5, 6],
      ['gap', 6.1, 8],
    ]);
  });

  it('정한 길이보다 짧게 쉬면 적지 않는다', () => {
    const kinds = script([scene(1, 10, 18)], {}, 1_850)[0]!.items.map((i) => i.kind);
    expect(kinds).toEqual(['word', 'word', 'word', 'word', 'gap']);
  });

  it('두 배로 빨리 돌린 클립과 뒤에 놓인 클립의 시각도 맞는다', () => {
    const [, part] = script([scene(1, 0, 4), scene(2, 11, 13, { speed: 2 })]);
    expect(short(part!.items)).toEqual([
      ['이걸', 4, 4.25],
      ['진짜', 4.25, 4.5],
      ['이긴다고', 4.5, 5],
    ]);
  });

  it('짤에서 한 말은 짤을 만든 방송에서 찾는다', () => {
    const [part] = script([meme(1, 7, 3)], { memes });
    expect(short(part!.items).slice(0, 3)).toEqual([
      ['이걸', 0, 0.5],
      ['진짜', 0.5, 1],
      ['이긴다고', 1, 2],
    ]);
  });

  it('말이 없는 클립은 왜 없는지 한 조각으로 적는다', () => {
    const kindsOf = (clip: Clip, more = {}) =>
      script([clip], more).flatMap(({ items }) => items.map((i) => i.kind));
    expect(kindsOf(scene(1, 30, 40))).toEqual(['silent']);
    expect(kindsOf(scene(1, 10, 18, { volume: 0 }))).toEqual(['muted']);
    expect(kindsOf({ ...scene(1, 10, 18), still: 11_000 })).toEqual(['still']);
    expect(kindsOf(file(1, 3, 5))).toEqual(['file']);
    expect(kindsOf(scene(1, 10, 18), { speeches: {} })).toEqual(['waiting']);
    expect(kindsOf(meme(1, 9, 3))).toEqual(['waiting']);
  });

  it('아직 받아쓰지 않은 뒤쪽은 말이 없는 곳으로 보지 않는다', () => {
    const [part] = script([scene(1, 11, 18)], { speeches: speeches(words.slice(0, 3), 14_000) });
    expect(short(part!.items).slice(3)).toEqual([
      ['gap', 2.1, 3],
      ['waiting', 3, 7],
    ]);
  });
});

describe('쉬는 곳의 소리', () => {
  const clips = [scene(1, 10, 18)];
  /** 말할 때는 100, 나머지는 quiet */
  const heard = (quiet: (ms: number) => number) => (_: Clip, ms: number) =>
    words.some((w) => w.startMs <= ms && ms < w.endMs) ? 100 : quiet(ms);
  const gaps = (loudAt: (clip: Clip, ms: number) => number | undefined) =>
    script(clips, { loudAt })[0]!.items.filter((i) => i.kind === 'gap');

  it('말소리만큼 큰 소리가 나면 알려준다. 작은 배경 소리는 조용한 것으로 본다', () => {
    expect(gaps(heard(() => 20)).map((g) => g.isLoud)).toEqual([false, false, false]);
    const laugh = heard((ms) => (ms > 13_800 && ms < 14_400 ? 120 : 10));
    expect(gaps(laugh).map((g) => g.isLoud)).toEqual([false, true, false]);
    expect(gaps(() => undefined).map((g) => g.isLoud)).toEqual([false, false, false]);
  });

  it('받아쓴 시각보다 말이 길게 이어지면 소리가 끝날 때까지 남긴다', () => {
    const drawl = heard((ms) => (ms >= 13_000 && ms < 13_300 ? 90 : 5));
    expect(gaps(drawl)[1]!.startMs).toBe(3_400);
    // 다음 말이 받아쓴 시각보다 일찍 시작해도 앞이 잘리지 않는다.
    const early = heard((ms) => (ms >= 14_600 && ms < 15_000 ? 90 : 5));
    expect(gaps(early)[1]!.endMs).toBe(4_500);
  });
});

describe('대본으로 자르기', () => {
  const cut = (clips: Clip[], which: (item: ScriptItem) => boolean, more = {}) => {
    const parts = script(clips);
    const chosen = new Set(parts.flatMap(({ items }) => items.filter(which)));
    return cutScript(board({ clips, ...more }), parts, chosen);
  };
  const is =
    (...texts: string[]) =>
    (item: ScriptItem) =>
      texts.includes(item.text ?? item.kind);

  it('고른 낱말만 빠지고, 앞뒤는 하나로 이어진다', () => {
    const { clips } = cut([scene(1, 10, 18)], is('진짜'));
    expect(spans(clips)).toEqual([
      [10, 11.5],
      [12, 18],
    ]);
    expect(clips.map((c) => c.id)).toEqual([1, 2]);
  });

  it('쉬는 곳을 자르면 말 앞뒤로 0.1초씩 남는다', () => {
    const { clips } = cut([scene(1, 10, 18)], is('gap'));
    expect(spans(clips)).toEqual([
      [10.9, 13.1],
      [14.9, 16.1],
    ]);
  });

  it('쉬기 전후의 말을 자르면 쉬는 곳이 두 번 이어지지 않는다', () => {
    const paused = say(['하나', 11, 11.5], ['둘', 11.8, 12.2], ['셋', 12.6, 13]);
    const clips = [scene(1, 11, 13)];
    const parts = script(clips, { speeches: speeches(paused) });
    const chosen = new Set([parts[0]!.items[1]!]);
    const { clips: left } = cutScript(board({ clips }), parts, chosen);
    expect(spans(left)).toEqual([
      [11, 11.7],
      [12.5, 13],
    ]);
  });

  it('맨 앞이나 맨 뒤의 말을 자르면 그 바깥의 자투리도 같이 빠진다', () => {
    const clips = [scene(1, 10.8, 13.3)];
    expect(spans(cut(clips, is('이걸')).clips)).toEqual([[11.5, 13.3]]);
    expect(spans(cut(clips, is('이긴다고')).clips)).toEqual([[10.8, 12]]);
  });

  it('조각을 모두 고르면 클립이 빠진다', () => {
    const clips = [scene(1, 11, 13), scene(2, 30, 40), scene(3, 15, 16)];
    expect(cut(clips, is('이걸', '진짜', '이긴다고', 'silent')).clips.map((c) => c.id)).toEqual([
      3,
    ]);
  });

  it('남길 말이 아주 짧으면 클립이 될 만큼 늘리고, 겹치면 사이를 자르지 않는다', () => {
    const quick = say(['어', 11, 11.4], ['응', 11.4, 11.5], ['그래', 11.5, 12], ['음', 12, 12.3]);
    const clips = [scene(1, 11, 12.3)];
    const parts = script(clips, { speeches: speeches(quick) });
    const chosen = new Set(parts[0]!.items.filter((i) => i.text !== '응'));
    expect(spans(cutScript(board({ clips }), parts, chosen).clips)).toEqual([[11.35, 11.55]]);
    const tight = say(['응', 11, 11.1], ['어', 11.1, 11.15], ['네', 11.15, 11.25]);
    const near = [scene(1, 11, 11.25)];
    const nearParts = script(near, { speeches: speeches(tight) });
    const middle = new Set([nearParts[0]!.items[1]!]);
    expect(spans(cutScript(board({ clips: near }), nearParts, middle).clips)).toEqual([
      [11, 11.25],
    ]);
  });

  it('빠르기가 다른 클립도 원본의 맞는 곳이 빠진다', () => {
    const { clips } = cut([scene(1, 10, 18, { speed: 2 })], is('진짜'));
    expect(spans(clips)).toEqual([
      [10, 11.5],
      [12, 18],
    ]);
    expect(totalMs(clips)).toBe(3_750);
  });

  it('첫 조각에 전환과 커지는 소리가, 마지막 조각에 작아지는 소리가 남는다', () => {
    const look = { transition: { kind: 'fade', ms: 500 }, fadeInMs: 300, fadeOutMs: 400 } as const;
    const { clips } = cut([scene(1, 0, 5), scene(2, 10, 18, look)], is('gap'));
    const [, first, last] = clips;
    expect(first).toMatchObject({ transition: look.transition, fadeInMs: 300 });
    expect(first).not.toHaveProperty('fadeOutMs');
    expect(last).toMatchObject({ fadeOutMs: 400 });
    expect(last).not.toHaveProperty('transition');
    expect(last).not.toHaveProperty('fadeInMs');
  });

  it('고른 것이 없으면 그대로다', () => {
    const on = board({ clips: [scene(1, 10, 18)] });
    expect(cutScript(on, script(on.clips), new Set())).toBe(on);
  });

  it('자막에서도 빠진 낱말이 사라지고, 모두 빠지면 자막이 없어진다', () => {
    const caption = text(5, 1, 3, {
      text: '이걸 진짜\n이긴다고',
      isCaption: true,
      beats: [0, 500, 1_000],
      style: CAPTION_STYLE,
    });
    const later = text(6, 5, 6, { text: '레전드네', isCaption: true, beats: [0] });
    const clips = [scene(1, 10, 18)];
    const one = cut(clips, is('진짜'), { texts: [caption, later] });
    expect(one.texts[0]).toMatchObject({
      text: '이걸\n이긴다고',
      startMs: 1_000,
      endMs: 2_500,
      beats: [0, 500],
    });
    expect(one.texts[1]).toMatchObject({ startMs: 4_500, endMs: 5_500 });
    const all = cut(clips, is('이걸', '진짜', '이긴다고'), { texts: [caption, later] });
    expect(all.texts.map((t) => t.id)).toEqual([6]);
  });

  it('고쳐서 낱말 수가 달라진 자막과 직접 쓴 글자는 내용이 그대로다', () => {
    const edited = text(5, 1, 3, { text: '이걸 이긴다', isCaption: true, beats: [0, 500, 1_000] });
    const own = text(6, 1, 3, { text: '와 진짜 대박' });
    const { texts } = cut([scene(1, 10, 18)], is('진짜'), { texts: [edited, own] });
    expect(texts.map((t) => t.text)).toEqual(['이걸 이긴다', '와 진짜 대박']);
    expect(texts.map((t) => t.endMs - t.startMs)).toEqual([1_500, 1_500]);
  });

  it('같은 장면을 두 번 넣고 한꺼번에 잘라도 글자가 제자리를 따라간다', () => {
    const clips = [scene(1, 10, 18), scene(2, 10, 18)];
    const texts = [text(5, 5, 6), text(6, 13, 14)];
    const { texts: left, clips: pieces } = cut(clips, is('gap'), { texts });
    expect(spans(pieces)).toEqual([
      [10.9, 13.1],
      [14.9, 16.1],
      [10.9, 13.1],
      [14.9, 16.1],
    ]);
    expect(left.map((t) => [t.startMs, t.endMs])).toEqual([
      [2_300, 3_300],
      [5_700, 6_700],
    ]);
  });
});

describe('삐 소리로 덮기', () => {
  const bleep = (clips: Clip[], said: string[], isOn = true) => {
    const parts = script(clips);
    const chosen = new Set(
      parts.flatMap(({ items }) => items.filter((i) => said.includes(i.text!))),
    );
    return bleepScript(board({ clips }), parts, chosen, isOn).clips;
  };
  const covered = ({ bleeps }: Clip) => bleeps?.map((b) => [b.startMs / 1_000, b.endMs / 1_000]);
  /** 덮은 낱말 */
  const marked = (clips: Clip[]) =>
    script(clips).flatMap(({ items }) => items.flatMap((i) => (i.isBleeped ? [i.text] : [])));

  it('고른 낱말을 앞뒤로 조금 넉넉하게 덮는다. 시각은 원본의 시각이다', () => {
    const [clip] = bleep([scene(1, 10, 18)], ['진짜']);
    expect(covered(clip!)).toEqual([[11.45, 12.05]]);
    expect(marked([clip!])).toEqual(['진짜']);
  });

  it('이어진 낱말은 한 번에 덮고, 하나만 풀 수도 있다', () => {
    const on = bleep([scene(1, 10, 18)], ['이걸', '진짜', '레전드네']);
    expect(covered(on[0]!)).toEqual([
      [10.95, 12.05],
      [14.95, 16.05],
    ]);
    const left = bleep(on, ['이걸'], false);
    expect(covered(left[0]!)).toEqual([
      [11.45, 12.05],
      [14.95, 16.05],
    ]);
    expect(bleep(left, ['진짜', '레전드네'], false)[0]).toEqual(scene(1, 10, 18));
  });

  it('클립 밖으로 넘치지 않고, 잘라 내서 안 보이는 곳에 덮어 둔 것은 그대로 남는다', () => {
    const cut = scene(1, 11, 12, { bleeps: [{ startMs: 15_000, endMs: 16_000 }] });
    expect(covered(bleep([cut], ['이걸'])[0]!)).toEqual([
      [11, 11.55],
      [15, 16],
    ]);
  });

  it('빨리 돌린 클립과 짤에서도 제자리를 덮는다', () => {
    expect(covered(bleep([scene(1, 10, 18, { speed: 2 })], ['진짜'])[0]!)).toEqual([
      [11.45, 12.05],
    ]);
    const clips = [scene(1, 0, 4), meme(2, 7, 3)];
    const parts = script(clips, { memes });
    const chosen = new Set(parts[1]!.items.filter((i) => i.text === '진짜'));
    const [first, second] = bleepScript(board({ clips }), parts, chosen, true).clips;
    expect(first).toBe(clips[0]);
    expect(covered(second!)).toEqual([[0.45, 1.05]]);
  });

  it('쉬는 곳만 골랐거나 바뀌는 것이 없으면 그대로다', () => {
    const on = board({ clips: [scene(1, 10, 18)] });
    const parts = script(on.clips);
    const gaps = new Set(parts[0]!.items.filter((i) => i.kind === 'gap'));
    expect(bleepScript(on, parts, gaps, true)).toBe(on);
    const words = new Set(parts[0]!.items.filter((i) => i.kind === 'word'));
    expect(bleepScript(on, parts, words, false)).toBe(on);
  });
});
