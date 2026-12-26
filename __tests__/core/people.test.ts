import { describe, expect, it } from 'vitest';
import { countPeople, usualOf } from '@/core/people';
import { crowd, MIN, SEC } from '../support/chat';

describe('countPeople', () => {
  it('10초마다, 그때부터 20초 동안 반응한 사람을 센다', () => {
    const { stepMs, people } = countPeople(crowd('ㅋㅋㅋ', 30 * SEC, 5), MIN);
    expect(stepMs).toBe(10 * SEC);
    expect(people.laugh).toEqual([0, 0, 5, 5, 0, 0]);
    expect(people.wow).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('무슨 말을 했든 채팅을 친 사람을 모두 센다', () => {
    const messages = [
      ...crowd('ㅋㅋㅋ', 30 * SEC, 5, { firstUser: 1 }),
      ...crowd('이제 뭐 하지', 30 * SEC, 4, { firstUser: 100 }),
      ...crowd('{:d_1:}', 30 * SEC, 3, { firstUser: 1 }),
    ];
    expect(countPeople(messages, MIN).people.all).toEqual([0, 0, 9, 9, 0, 0]);
  });

  it('같은 사람은 여러 번 써도 한 번만 센다', () => {
    const twice = [...crowd('ㅋㅋㅋ', 20 * SEC, 5), ...crowd('ㅋㅋ', 30 * SEC, 5)];
    const { laugh, all } = countPeople(twice, MIN).people;
    expect(laugh).toEqual([0, 5, 5, 5, 0, 0]);
    expect(all).toEqual([0, 5, 5, 5, 0, 0]);
  });

  it('후원, 구독, 시스템 메시지는 세지 않는다', () => {
    const messages = (['donation', 'subscription', 'gift', 'system'] as const).flatMap((kind) =>
      crowd('ㅋㅋㅋ', 0, 5, { kind }),
    );
    const { laugh, all } = countPeople(messages, 20 * SEC).people;
    expect([laugh, all]).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('방송 시작 전과 끝난 뒤의 채팅은 세지 않는다', () => {
    const messages = [...crowd('ㅋㅋㅋ', -10 * SEC, 5), ...crowd('ㅋㅋㅋ', MIN, 5)];
    expect(countPeople(messages, MIN).people.all).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('usualOf', () => {
  it('칸마다 앞뒤 10분의 중앙값을 구한다. 방송의 처음과 끝에서는 있는 만큼만 본다', () => {
    const people = Array.from({ length: 300 }, (_, i) => (i < 100 ? 10 : (i * 7) % 50));
    const middle = (values: number[]) => {
      const sorted = values.toSorted((a, b) => a - b);
      const half = sorted.length >> 1;
      return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
    };
    expect(usualOf(people)).toEqual(
      people.map((_, i) => middle(people.slice(Math.max(0, i - 60), i + 61))),
    );
    expect(usualOf([])).toEqual([]);
  });
});
