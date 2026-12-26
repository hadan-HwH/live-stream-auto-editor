import { describe, expect, it } from 'vitest';
import { chatReasons, fewPeople, findCandidates } from '@/core/candidates';
import { countPeople } from '@/core/people';
import type { ChatMessage, ChatReason } from '@/core/types';
import { sharedWords } from '@/core/words';
import { crowd, MIN, SEC, steady } from '../support/chat';

const find = (messages: ChatMessage[], durationMs = 30 * MIN) => {
  const graph = countPeople(messages, durationMs);
  return findCandidates(graph, sharedWords(messages, graph.people.all), durationMs);
};
/** 여러 사람이 저마다 다른 말을 하는 채팅. 10초에 걸쳐 친다 */
const chatter = (atMs: number, people: number, firstUser = 1) =>
  crowd('', atMs, people, { firstUser }).map((m, i) => ({
    ...m,
    text: `${String.fromCodePoint(0xac00 + ((atMs / SEC + i * 7) % 5_000))}${String.fromCodePoint(0xb098 + i)}`,
  }));
const reasonOf = (reasons: { reaction: string }[], reaction: string) =>
  reasons.find((r) => r.reaction === reaction);
/** 3분마다 한 번씩, 뒤로 갈수록 한 명씩 많이 웃는 채팅 */
const laughs = (count: number, people: number) =>
  Array.from({ length: count }, (_, i) => crowd('ㅋㅋㅋ', (i + 1) * 3 * MIN, people + i)).flat();

describe('findCandidates', () => {
  it('반응이 갑자기 커진 곳을 이유와 함께 뽑는다', () => {
    const messages = [...steady('ㅋㅋ', 30 * MIN), ...crowd('ㅋㅋㅋ', 15 * MIN, 20)];
    expect(find(messages)).toEqual([
      {
        startMs: 15 * MIN - 20 * SEC,
        endMs: 15 * MIN + 20 * SEC,
        peakMs: 15 * MIN,
        reasons: [
          { reaction: 'all', people: 21, usual: 1, atMs: 15 * MIN },
          { reaction: 'laugh', people: 21, usual: 1, atMs: 15 * MIN },
        ],
      },
    ]);
  });

  it('정해 둔 반응이 하나도 없어도, 채팅이 평소보다 몰리면 뽑는다', () => {
    const messages = [
      ...Array.from({ length: 180 }, (_, i) => chatter(i * 10 * SEC, 5)).flat(),
      ...chatter(15 * MIN, 40, 100),
    ];
    expect(find(messages)).toMatchObject([
      { peakMs: 15 * MIN, reasons: [{ reaction: 'all', people: 45, usual: 5 }] },
    ]);
  });

  it('채팅이 많고 들쭉날쭉한 방송에서도 가장 크게 몰린 곳을 빠뜨리지 않는다', () => {
    // 20초에 60명에서 180명 사이를 오가다가 한 번 480명이 된다.
    const people = (i: number) => 60 + ((i * 37) % 13) * 10;
    const messages = [
      ...Array.from({ length: 360 }, (_, i) =>
        crowd('ㅋㅋㅋ', i * 10 * SEC, people(i), { firstUser: 1 }),
      ).flat(),
      ...crowd('ㅋㅋㅋ', 30 * MIN, 480, { firstUser: 1 }),
    ];
    expect(find(messages, 60 * MIN)[0]).toMatchObject({
      reasons: [
        { reaction: 'all', people: 480 },
        { reaction: 'laugh', people: 480 },
      ],
    });
  });

  it('채팅 수는 그대로여도 여럿이 같은 말을 치면 뽑고, 무슨 말인지 이유로 적는다', () => {
    const messages = Array.from({ length: 180 }, (_, i) =>
      i === 90 ? crowd('참지마!!', i * 10 * SEC, 20, { firstUser: 1 }) : chatter(i * 10 * SEC, 20),
    ).flat();
    const found = find(messages);
    expect(found).toHaveLength(1);
    expect(found[0]!.reasons).toEqual([
      { reaction: 'word', word: '참지마', people: 20, usual: 0, atMs: expect.any(Number) },
    ]);
  });

  it('유행어는 많이 친 것부터 두 개까지 적고, 겹치는 말은 하나만 적는다', () => {
    const at = 15 * MIN;
    const reasons = find([
      ...crowd('띨띨아', at, 30, { firstUser: 100 }),
      ...crowd('띨띨아어디가', at, 20, { firstUser: 200 }),
      ...crowd('무서워', at, 15, { firstUser: 300 }),
      ...crowd('어흐', at, 12, { firstUser: 400 }),
    ])[0]!.reasons as ChatReason[];
    expect(reasons.map((r) => r.word ?? r.reaction)).toEqual(['all', '띨띨아', '무서워']);
  });

  it('한 글자짜리 말은 무슨 뜻인지 알기 어려워서, 자리가 남을 때만 적는다', () => {
    const at = 15 * MIN;
    const said = (...words: [string, number][]) =>
      find(
        words.flatMap(([word, people], i) => crowd(word, at, people, { firstUser: i * 100 })),
      )[0]!.reasons.flatMap((r) => ('word' in r ? [r.word] : []));
    expect(said(['어', 40], ['저금통', 20], ['반갑다', 10])).toEqual(['저금통', '반갑다']);
    expect(said(['어', 40], ['저금통', 20])).toEqual(['어', '저금통']);
    // 같은 글자를 이어 친 말은 한 글자가 아니다.
    expect(said(['ㅏㅏㅏㅏㅏ', 40], ['저금통', 20], ['반갑다', 10])).toEqual(['ㅏㅏㅏ', '저금통']);
  });

  it('그때 채팅 친 사람의 10분의 1이 안 되는 반응은 이유로 적지 않는다', () => {
    const reasons = find([
      ...chatter(15 * MIN, 200),
      ...crowd('ㅋㅋㅋ', 15 * MIN, 60, { firstUser: 1_000 }),
      ...crowd('ㄷㄷ', 15 * MIN, 12, { firstUser: 2_000 }),
    ])[0]!.reasons as ChatReason[];
    expect(reasonOf(reasons, 'laugh')).toMatchObject({ people: 60 });
    expect(reasonOf(reasons, 'wow')).toBeUndefined();
  });

  it('늘 그만큼 반응하는 방송에서는 뽑지 않는다', () => {
    expect(find(steady('ㅋㅋ', 30 * MIN, 20))).toEqual([]);
  });

  it('한 사람이 도배한 곳은 뽑지 않는다', () => {
    const spam = Array.from({ length: 40 }, (_, i) =>
      crowd('ㅋㅋㅋ', 15 * MIN + i * 200, 1),
    ).flat();
    expect(find(spam)).toEqual([]);
  });

  it('채팅이 적은 방송에서는 세 명이 함께 반응한 곳까지 뽑는다. 두 명은 우연일 때가 많다', () => {
    expect(find(crowd('ㅋㅋㅋ', 15 * MIN, 3))).toHaveLength(1);
    expect(find(crowd('ㅋㅋㅋ', 15 * MIN, 2))).toHaveLength(0);
  });

  it('크게 튄 곳만으로 30개가 차면 기준을 낮추지 않는다', () => {
    // 가장 크게 웃은 곳의 40초 앞에 네 명이 놀란다. 기준을 낮추면 후보의 시작이 앞당겨진다.
    const strongest = 30 * 3 * MIN;
    const few = crowd('ㄷㄷ', strongest - 40 * SEC, 4);
    expect(find([...laughs(30, 10), ...few], 120 * MIN)[0]).toMatchObject({
      startMs: strongest - 20 * SEC,
      reasons: [{ reaction: 'all' }, { reaction: 'laugh' }],
    });
    expect(find([...laughs(29, 11), ...few], 120 * MIN)).toHaveLength(30);
  });

  it('60초 안에 튄 다른 반응은 후보 하나로 묶고, 먼저 튄 곳을 기준으로 시작한다', () => {
    const messages = [
      ...crowd('{:d_1:}', 15 * MIN, 20),
      ...crowd('ㅋㅋㅋ', 15 * MIN + 60 * SEC, 30, { firstUser: 2_000 }),
    ];
    expect(find(messages)).toEqual([
      {
        startMs: 15 * MIN - 20 * SEC,
        endMs: 15 * MIN + 80 * SEC,
        peakMs: 15 * MIN + 60 * SEC,
        reasons: [
          { reaction: 'all', people: 30, usual: 0, atMs: 15 * MIN + 60 * SEC },
          { reaction: 'laugh', people: 30, usual: 0, atMs: 15 * MIN + 60 * SEC },
          { reaction: 'emote', people: 20, usual: 0, atMs: 15 * MIN },
        ],
      },
    ]);
  });

  it('60초가 넘게 떨어지면 다른 후보로 본다', () => {
    const messages = [...crowd('ㅋㅋㅋ', 15 * MIN, 20), ...crowd('ㄷㄷ', 15 * MIN + 70 * SEC, 30)];
    expect(find(messages).map((c) => c.peakMs)).toEqual([15 * MIN + 70 * SEC, 15 * MIN]);
  });

  it('평소보다 많이 반응한 순서로 30개까지 보여준다', () => {
    const people = find(laughs(35, 10), 120 * MIN).map((c) => chatReasons(c)[0]?.people);
    expect(people).toEqual(Array.from({ length: 30 }, (_, i) => 44 - i));
  });

  it('가까이에서 몇 명만 한 반응은 크게 몰린 장면의 이유로 적지 않는다', () => {
    const found = find([
      ...crowd('참지마', 15 * MIN, 100),
      ...crowd('ㄷㄷ', 15 * MIN + 40 * SEC, 9, { firstUser: 5_000 }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]!.reasons.map((r) => r.reaction)).toEqual(['all', 'word']);
    expect(found[0]!.endMs).toBeLessThanOrEqual(15 * MIN + 30 * SEC);
  });

  it('크게 튄 뒤 천천히 줄어드는 동안은 따로 뽑지 않는다', () => {
    const fading = Array.from({ length: 20 }, (_, i) =>
      crowd('ㅋㅋㅋ', 15 * MIN + i * 10 * SEC, 100 - i * 4, { firstUser: 1 }),
    ).flat();
    expect(find(fading)).toMatchObject([{ peakMs: 15 * MIN }]);
  });

  it('긴 방송에서는 한 시간에 다섯 개까지 보여준다', () => {
    expect(find(laughs(70, 10), 6 * 60 * MIN)).toHaveLength(30);
    expect(find(laughs(70, 10), 9 * 60 * MIN)).toHaveLength(45);
  });

  it('구간이 방송 밖으로 나가지 않는다', () => {
    const [first] = find(crowd('ㅋㅋㅋ', 10 * SEC, 20));
    expect(first?.startMs).toBe(0);
    const [last] = find(crowd('ㅋㅋㅋ', 30 * MIN - 10 * SEC, 20));
    expect(last?.endMs).toBe(30 * MIN);
  });

  it('채팅이 없으면 후보도 없다', () => {
    expect(find([])).toEqual([]);
  });
});

describe('fewPeople', () => {
  it('기준을 낮춰 뽑았으면 가장 적게 반응한 곳이 몇 명인지 알려준다', () => {
    const messages = [...crowd('ㅋㅋㅋ', 5 * MIN, 20), ...crowd('ㄷㄷ', 15 * MIN, 4)];
    expect(fewPeople(find(messages))).toBe(4);
  });

  it('기준을 낮추지 않았거나 후보가 없으면 알릴 것이 없다', () => {
    expect(fewPeople(find(crowd('ㅋㅋㅋ', 5 * MIN, 6)))).toBeNull();
    expect(fewPeople([])).toBeNull();
  });

  it('말로 찾은 장면은 반응한 이유가 없으므로 세지 않는다', () => {
    const speech = { startMs: 0, endMs: 15 * SEC, peakMs: 5 * SEC, reasons: [] };
    expect(fewPeople([speech])).toBeNull();
    expect(fewPeople([...find(crowd('ㅋㅋㅋ', 5 * MIN, 6)), speech])).toBeNull();
    expect(fewPeople([...find(crowd('ㅋㅋㅋ', 5 * MIN, 4)), speech])).toBe(4);
  });

  it('목소리로 찾은 장면은 반응한 사람이 없으므로 세지 않는다', () => {
    const reasons = [{ reaction: 'voice' as const, louderDb: 9, atMs: 5 * SEC }];
    const voice = { startMs: 0, endMs: 15 * SEC, peakMs: 5 * SEC, reasons };
    expect(fewPeople([voice])).toBeNull();
    expect(fewPeople([...find(crowd('ㅋㅋㅋ', 5 * MIN, 4)), voice])).toBe(4);
  });
});
