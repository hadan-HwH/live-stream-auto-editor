import { describe, expect, it } from 'vitest';
import { countPeople } from '@/core/people';
import type { ChatMessage, Reason } from '@/core/types';
import { sharedWords, wordsAround } from '@/core/words';
import { crowd, MIN, SEC, steady } from '../support/chat';

const LENGTH = 60 * MIN;
const AT = 30 * MIN;
/** 여러 사람이 저마다 다른 말을 하는 채팅. 10초마다 people명씩 */
const talk = (people: number): ChatMessage[] =>
  Array.from({ length: LENGTH / (10 * SEC) }, (_, step) =>
    Array.from({ length: people }, (_, i) => ({
      atMs: step * 10 * SEC + i,
      kind: 'chat' as const,
      text: `${String.fromCodePoint(0xac00 + step)}${String.fromCodePoint(0xb098 + i)}`,
      userNo: i + 1,
    })),
  ).flat();
const words = (messages: ChatMessage[]) =>
  sharedWords(messages, countPeople(messages, LENGTH).people.all);
/** 말마다 가장 많이 친 사람 수 */
const most = (messages: ChatMessage[]) =>
  words(messages).map(({ word, peaks }) => [word, Math.max(...peaks.map((p) => p.people))]);

describe('유행어 찾기', () => {
  it('정해 둔 반응이 아니어도, 여럿이 한꺼번에 친 말을 찾는다', () => {
    const found = words([...talk(5), ...crowd('참지마', AT, 12)]);
    expect(found).toHaveLength(1);
    expect(found[0]!.word).toBe('참지마');
    const best = found[0]!.peaks.toSorted((a, b) => b.people - a.people)[0]!;
    expect(best.people).toBe(12);
    expect(best.usual).toBeLessThan(1);
    expect(Math.abs(best.step * 10 * SEC - AT)).toBeLessThanOrEqual(10 * SEC);
  });

  it('늘여 쓰거나 부호와 ㅋㅋ를 붙여도 같은 말로 세고, 가장 많이 쓴 모양으로 보여준다', () => {
    const messages = [
      ...crowd('크아아악', AT, 4, { firstUser: 100 }),
      ...crowd('크아아아아악!!!', AT, 3, { firstUser: 200 }),
      ...crowd('크아ㅏㅏㅏ악ㅋㅋㅋ', AT, 2, { firstUser: 300 }),
      ...crowd('"크아악"', AT, 1, { firstUser: 400 }),
    ];
    expect(most(messages)).toEqual([['크아아악', 10]]);
  });

  it('ㅋ이나 ㅎ이 말의 일부면 떼지 않는다', () => {
    expect(most(crowd('ㅇㅋ', AT, 5))).toEqual([['ㅇㅋ', 5]]);
    expect(most(crowd('ㅎㅇㅌ!', AT, 5))).toEqual([['ㅎㅇㅌ', 5]]);
    expect(most(crowd('참지마ㅋ', AT, 5))).toEqual([['참지마', 5]]);
  });

  it('같은 글자를 길게 이어 친 말은 세 글자까지만 보여준다', () => {
    expect(most(crowd('ㅊㅊㅊㅊㅊㅊㅊ', AT, 5))).toEqual([['ㅊㅊㅊ', 5]]);
    expect(most(crowd('ㅏㅏㅏㅏㅏㅏㅏㅏㅏ', AT, 5))).toEqual([['ㅏㅏㅏ', 5]]);
  });

  it('한 글자씩 띄어 쓴 말은 붙여 쓴 말과 같다', () => {
    const messages = [
      ...crowd('따도도', AT, 6),
      ...crowd('따 도 도', AT, 5, { firstUser: 200 }),
      ...crowd('따 도도 ㅋㅋ', AT, 1, { firstUser: 300 }),
    ];
    expect(most(messages)).toEqual([['따도도', 11]]);
  });

  it('여러 낱말로 된 글을 그대로 따라 쳤으면 낱말로 나누지 않고 통째로 센다', () => {
    const copied = crowd('철벽의 칸치로 ㄷㄷ', AT, 6);
    expect(most(copied)).toEqual([['철벽의 칸치로', 6]]);
    // 낱말만 친 사람이 훨씬 많으면 낱말로 센다.
    const alone = crowd('칸치로', AT, 10, { firstUser: 100 });
    expect(most([...copied, ...alone])).toContainEqual(['칸치로', 16]);
  });

  it('한 사람이 도배한 말은 여럿이 친 말이 아니다', () => {
    const spam = Array.from({ length: 30 }, (_, i) => crowd('참지마', AT + i * 300, 1)).flat();
    expect(words([...talk(5), ...spam])).toEqual([]);
  });

  it('평소에도 그만큼 치는 말은 찾지 않는다', () => {
    expect(words(steady('진짜', LENGTH, 8))).toEqual([]);
  });

  it('그때 채팅 친 사람의 10분의 1이 안 되면 찾지 않는다', () => {
    expect(most([...talk(100), ...crowd('참지마', AT, 8)])).toEqual([]);
    expect(most([...talk(100), ...crowd('참지마', AT, 30)])).toEqual([['참지마', 30]]);
  });

  it.each([
    ['정해 둔 반응', 'ㅋㅋㅋㅋ'],
    ['정해 둔 반응', '캬'],
    ['정해 둔 반응', '음?'],
    ['이모티콘', '{:d_1:} {:d_2:}'],
    ['명령어', '!출석'],
    ['사람을 부르는 말', '@동숙'],
    ['링크', 'https://chzzk.naver.com/video/1'],
    ['투표처럼 숫자만 친 글', '2'],
    ['욕설', '씨발'],
    ['손가락 욕', 'ㅗㅗㅗ'],
  ])('따로 세거나 보여주지 않을 것은 뺀다. %s: %s', (_, text) => {
    expect(words(crowd(text, AT, 20))).toEqual([]);
  });

  it('후원과 구독 메시지에 적힌 말은 세지 않는다', () => {
    expect(words(crowd('참지마', AT, 20, { kind: 'donation' }))).toEqual([]);
  });
});

describe('그 구간에서 쏟아진 유행어', () => {
  const word = (text: string, atS: number) =>
    ({ reaction: 'word', word: text, people: 9, usual: 0, atMs: atS * SEC }) as const;
  const around = (startS: number, endS: number, ...reasons: Reason[]) =>
    wordsAround(reasons, { startMs: startS * SEC, endMs: endS * SEC }).map((r) => r.word);

  it('채팅은 말보다 늦게 올라와서, 구간이 끝나고 20초 안에 쏟아진 말까지 센다', () => {
    expect(around(100, 110, word('삼초만', 100))).toEqual(['삼초만']);
    expect(around(100, 110, word('삼초만', 129))).toEqual(['삼초만']);
    expect(around(100, 110, word('삼초만', 131))).toEqual([]);
  });

  it('구간이 시작하기 전에 쏟아진 말은 세지 않는다. 구간에 걸쳐 있으면 센다', () => {
    expect(around(100, 110, word('삼초만', 70))).toEqual([]);
    expect(around(100, 110, word('삼초만', 90))).toEqual(['삼초만']);
  });

  it('유행어가 아닌 반응은 뺀다', () => {
    const laugh = { reaction: 'laugh', people: 9, usual: 0, atMs: 100 * SEC } as const;
    const voice = { reaction: 'voice', louderDb: 9, atMs: 100 * SEC } as const;
    expect(around(100, 110, laugh, voice, word('삼초만', 100))).toEqual(['삼초만']);
  });
});

describe('영어 방송의 유행어', () => {
  const english = (messages: ChatMessage[]) =>
    sharedWords(messages, countPeople(messages, LENGTH, 'en').people.all, 'en').map((w) => w.word);
  const chatter = steady('watching from home', LENGTH, 4);

  it('여럿이 한꺼번에 친 말을 찾는다', () => {
    expect(english([...chatter, ...crowd('three seconds', AT, 12)])).toEqual(['three seconds']);
    expect(english([...chatter, ...crowd('DOOM!!', AT, 12)])).toEqual(['DOOM']);
  });

  it('어느 글에나 드는 말은 유행어가 아니다. 늘여 쓰거나 둥근 따옴표를 써도 그렇다', () => {
    for (const text of ['the', 'Hellooo', 'you', 'I’m', 'really']) {
      expect(english([...chatter, ...crowd(text, AT, 12)]), text).toEqual([]);
    }
  });

  it('흔한 말도 통째로 따라 친 글에는 남긴다. 흔한 말뿐인 글은 세지 않는다', () => {
    expect(english([...chatter, ...crowd('all of the lights', AT, 12)])).toEqual([
      'all of the lights',
    ]);
    expect(english([...chatter, ...crowd('how are you', AT, 12)])).toEqual([]);
  });

  it('채팅이 몰려서 함께 늘어난 말은 유행어가 아니다', () => {
    const often = steady('game', LENGTH, 4);
    const surge = [
      ...crowd('game', AT, 12, { firstUser: 100 }),
      ...talk(30).filter((m) => m.atMs >= AT && m.atMs < AT + 20 * SEC),
    ];
    expect(english([...often, ...surge])).not.toContain('game');
  });

  it('욕설은 유행어로 보여주지 않는다', () => {
    expect(english([...chatter, ...crowd('bullshit', AT, 12)])).toEqual([]);
  });
});
