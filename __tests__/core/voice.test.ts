import { describe, expect, it } from 'vitest';
import type { Word } from '@/core/transcript';
import type { Candidate, ListedCandidate } from '@/core/types';
import { findLoud, listPlaces, loudIn, measureVoice } from '@/core/voice';
import { MIN, SEC } from '../support/chat';

const RATE = 16_000;
const word = (startMs: number, endMs = startMs + 400): Word => ({ text: '말', startMs, endMs });

describe('낱말마다 말소리의 크기 재기', () => {
  /** db만큼 큰 소리. 말소리처럼 여러 높이가 섞여 있다 */
  const VOICE = [250, 500, 1_000, 2_000];
  type Sound = { hz: number[]; db: number; fromS: number; toS: number };
  const voice = (fromS: number, db: number, toS = fromS + 0.4): Sound => ({
    ...{ hz: VOICE, db, fromS, toS },
  });
  const mix = (seconds: number, sounds: Sound[]) => {
    const out = new Float64Array(seconds * RATE);
    for (const { hz, db, fromS, toS } of sounds) {
      const height = 10 ** (db / 20) * Math.sqrt(2 / hz.length);
      for (let i = fromS * RATE; i < Math.min(out.length, toS * RATE); i++) {
        for (const each of hz) out[i]! += height * Math.sin((2 * Math.PI * each * i) / RATE);
      }
    }
    return Int16Array.from(out, (v) => Math.round(v * 32_767));
  };
  const loudness = (samples: Int16Array, words: Word[]) =>
    measureVoice(samples, RATE, words).map((each) => each.loudDb!);
  /** 0.5초마다 한 낱말씩 하는 말 */
  const talk = (db: (at: number) => number) =>
    Array.from({ length: 12 }, (_, i) => voice(1 + i * 0.5, db(i)));
  const spoken = Array.from({ length: 12 }, (_, i) => word(1_000 + i * 500));

  it('말소리가 6dB 커지면 6dB 크게 잰다. 글자와 시각은 그대로 둔다', () => {
    const samples = mix(8, [voice(1, -30), voice(3, -24)]);
    const words = measureVoice(samples, RATE, [word(1_000), word(3_000)]);
    expect(words).toEqual([
      { ...word(1_000), loudDb: expect.any(Number) },
      { ...word(3_000), loudDb: expect.any(Number) },
    ]);
    const [quiet, loud] = words.map((each) => each.loudDb!);
    expect(loud! - quiet!).toBeCloseTo(6, 0);
    // 소수점 아래 한 자리까지만 적는다.
    expect(Math.round(quiet! * 10) / 10).toBe(quiet);
  });

  // 조용하다가 말을 시작하면 yap은 첫 낱말이 1초쯤 먼저 시작한다고 알린다.
  it('낱말이 실제보다 1초 먼저 시작한다고 적혀 있어도 말한 만큼 크게 잰다', () => {
    const [exact, early] = loudness(mix(8, [voice(4, -25)]), [
      word(4_000, 4_400),
      word(2_900, 4_400),
    ]);
    expect(Math.abs(exact! - early!)).toBeLessThan(1);
  });

  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

  it('뒤에 깔린 음악이 말소리만큼 커져도 말소리가 커진 것으로 재지 않는다', () => {
    const at = (musicDb: number) => {
      const music = { hz: [330, 660, 990], db: musicDb, fromS: 0, toS: 8 };
      return average(loudness(mix(8, [...talk(() => -25), music]), spoken));
    };
    // 음악을 빼지 않으면 3.9dB 크게 나온다.
    expect(Math.abs(at(-25) - at(-45))).toBeLessThan(2.5);
  });

  it('폭발음처럼 낮은 소리는 말소리보다 커도 재지 않는다', () => {
    const blasts = [1.5, 3, 4.5].map((fromS) => ({
      ...{ hz: [50, 80], db: -13, fromS, toS: fromS + 0.7 },
    }));
    const plain = loudness(
      mix(
        8,
        talk(() => -25),
      ),
      spoken,
    );
    const shaken = loudness(mix(8, [...talk(() => -25), ...blasts]), spoken);
    for (const [i, db] of shaken.entries()) expect(Math.abs(db - plain[i]!)).toBeLessThan(1.5);
  });

  it('소리가 없는 곳과 소리가 끝난 뒤의 낱말은 가장 작은 값이다', () => {
    const samples = mix(4, [voice(1, -25)]);
    expect(loudness(samples, [word(3_500), word(9_000)])).toEqual([-90, -90]);
    expect(loudness(new Int16Array(0), [word(0)])).toEqual([-90]);
  });
});

/** 처음부터 끝까지 0.5초마다 한 낱말씩 하는 말. 크기는 시각마다 정한다 */
const talkFor = (durationMs: number, db: (atMs: number) => number): Word[] =>
  Array.from({ length: durationMs / 500 }, (_, i) => ({ ...word(i * 500), loudDb: db(i * 500) }));
/** 평소에는 -30dB이고, 적은 곳에서 lengthMs 동안 그만큼 크게 한 말 */
const shouts = (durationMs: number, places: [atMs: number, louder: number][], lengthMs = 4_000) =>
  talkFor(durationMs, (atMs) => {
    const place = places.find(([from]) => atMs >= from && atMs < from + lengthMs);
    return -30 + (place?.[1] ?? 0);
  });

describe('평소보다 크게 말한 곳 찾기', () => {
  const HOUR = 60 * MIN;
  const all = { startMs: 0, endMs: HOUR };
  const found = (words: Word[], reach = all) =>
    findLoud(words, reach).map(({ peakMs, reasons: [reason] }) => [
      peakMs,
      reason!.reaction === 'voice' && reason!.louderDb,
    ]);

  it('크게 말한 때와 얼마나 컸는지를 알려주고, 10초 앞부터 15초 뒤까지를 구간으로 잡는다', () => {
    expect(findLoud(shouts(HOUR, [[20 * MIN, 9.4]]), all)).toEqual([
      {
        startMs: 20 * MIN - 10 * SEC,
        endMs: 20 * MIN + 15 * SEC,
        peakMs: 20 * MIN,
        reasons: [{ reaction: 'voice', louderDb: 9, atMs: 20 * MIN }],
      },
    ]);
  });

  it('4dB보다 덜 커졌으면 뽑지 않는다', () => {
    expect(found(shouts(HOUR, [[20 * MIN, 3.9]]))).toEqual([]);
    expect(found(shouts(HOUR, [[20 * MIN, 4]]))).toEqual([[20 * MIN, 4]]);
  });

  it('낱말 하나만 컸으면 뽑지 않는다', () => {
    expect(found(shouts(HOUR, [[20 * MIN, 12]], 500))).toEqual([]);
    // 짧게 외치고 잠깐 말이 없으면 두 낱말로도 뽑는다.
    const twice = shouts(HOUR, [[20 * MIN, 12]], 1_000);
    const silent = twice.filter(
      ({ startMs }) => startMs < 20 * MIN + 1_000 || startMs >= 20 * MIN + 4_000,
    );
    expect(found(silent)).toEqual([[20 * MIN, 12]]);
  });

  it('앞뒤 10분의 평소 크기와 견준다. 내내 크게 말하는 동안은 튄 것이 아니다', () => {
    const louderLater = talkFor(HOUR, (atMs) => (atMs < 30 * MIN ? -40 : -34));
    expect(found(louderLater)).toEqual([]);
    const shout = louderLater.map((each) =>
      each.startMs >= 50 * MIN && each.startMs < 50 * MIN + 4_000 ? { ...each, loudDb: -26 } : each,
    );
    expect(found(shout)).toEqual([[50 * MIN, 8]]);
  });

  it('크게 튄 순서로 보여준다. 60초 안에 붙은 곳은 가장 큰 곳 하나만 남긴다', () => {
    const places: [number, number][] = [
      [10 * MIN, 6],
      [20 * MIN, 8],
      [20 * MIN + 30 * SEC, 12],
      [21 * MIN + 31 * SEC, 7],
    ];
    expect(found(shouts(HOUR, places))).toEqual([
      [20 * MIN + 30 * SEC, 12],
      [21 * MIN + 31 * SEC, 7],
      [10 * MIN, 6],
    ]);
  });

  it('30곳까지만 남긴다', () => {
    const many = Array.from({ length: 40 }, (_, i): [number, number] => [
      (i + 1) * 3 * MIN,
      5 + i / 10,
    ]);
    const places = found(shouts(3 * HOUR, many), { startMs: 0, endMs: 3 * HOUR });
    expect(places).toHaveLength(30);
    expect(places[0]).toEqual([40 * 3 * MIN, 9]);
  });

  it('구간이 방송이나 파일 밖으로 나가지 않는다', () => {
    const words = shouts(HOUR, [
      [5 * SEC, 9],
      [HOUR - 5 * SEC, 9],
    ]);
    const spans = findLoud(words, all).map(({ startMs, endMs }) => [startMs, endMs]);
    expect(spans).toContainEqual([0, 20 * SEC]);
    expect(spans).toContainEqual([HOUR - 15 * SEC, HOUR]);
  });

  it('크기를 재지 않은 예전 낱말은 빼고 본다', () => {
    const old = talkFor(HOUR, () => 0).map(({ loudDb: _, ...rest }) => rest);
    expect(found(old)).toEqual([]);
    expect(found([])).toEqual([]);
    const mixed = [...old.slice(0, 1_000), ...shouts(HOUR, [[20 * MIN, 9]]).slice(1_000)];
    expect(found(mixed)).toEqual([[20 * MIN, 9]]);
  });
});

describe('목소리 목록', () => {
  const place = (atMs: number, louderDb: number): Candidate => ({
    startMs: atMs - 10 * SEC,
    endMs: atMs + 15 * SEC,
    peakMs: atMs,
    reasons: [{ reaction: 'voice', louderDb, atMs }],
  });
  const listed = (candidate: Candidate, more: Partial<ListedCandidate> = {}): ListedCandidate => ({
    ...{ ...candidate, verdict: 'unseen', samples: [] },
    ...more,
  });
  const chat = (peakMs: number): ListedCandidate =>
    listed({
      startMs: peakMs - 20 * SEC,
      endMs: peakMs + 20 * SEC,
      peakMs,
      reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: peakMs }],
    });

  it('크게 튄 순서로, 튄 만큼이 같으면 앞에 나온 곳부터 보여준다', () => {
    const places = [place(30 * MIN, 9), place(10 * MIN, 9), place(20 * MIN, 12)];
    const { shown, coveredCount } = listPlaces(places, []);
    expect(shown.map((c) => c.peakMs)).toEqual([20 * MIN, 10 * MIN, 30 * MIN]);
    expect(shown[0]).toEqual(listed(place(20 * MIN, 12)));
    expect(coveredCount).toBe(0);
  });

  it('이미 후보에 들어 있는 곳은 빼고, 몇 곳을 뺐는지 센다', () => {
    const places = [place(20 * MIN - 15 * SEC, 9), place(40 * MIN, 5)];
    const speech = listed({ ...place(40 * MIN, 0), reasons: [] }, { verdict: 'picked' });
    expect(listPlaces(places, [chat(20 * MIN)])).toEqual({
      shown: [listed(places[1]!)],
      coveredCount: 1,
    });
    expect(listPlaces(places, [chat(20 * MIN), speech])).toEqual({ shown: [], coveredCount: 2 });
  });

  it('고르거나 버린 곳은 저장한 그대로 두고, 겹치는 새 것은 뺀다', () => {
    const picked = listed(place(20 * MIN, 9), {
      ...{ id: 7, verdict: 'picked', scene: { startMs: 1_195_000, endMs: 1_205_000 } },
    });
    const dropped = listed(place(50 * MIN, 4), { id: 8, verdict: 'dropped' });
    // 받아쓴 말이 늘면 같은 곳이 조금 다른 시각과 크기로 뽑힐 수 있다.
    const places = [place(20 * MIN + 2 * SEC, 10), place(30 * MIN, 9)];
    expect(listPlaces(places, [chat(5 * MIN), dropped, picked])).toEqual({
      shown: [picked, listed(places[1]!), dropped],
      coveredCount: 0,
    });
  });

  it('후보 안에서 크게 말한 곳을 찾는다. 여럿이면 가장 큰 곳이다', () => {
    const places = [place(20 * MIN + 5 * SEC, 12), place(20 * MIN - 5 * SEC, 6)];
    expect(loudIn(chat(20 * MIN), places)).toBe(places[0]);
    expect(loudIn(chat(20 * MIN), places.slice(1))).toBe(places[1]);
    expect(loudIn(chat(25 * MIN), places)).toBeUndefined();
    // 구간의 끝은 들어가지 않는다.
    expect(loudIn(chat(20 * MIN - 15 * SEC), places.slice(0, 1))).toBeUndefined();
  });
});
