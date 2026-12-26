import { describe, expect, it } from 'vitest';
import { sampleChats } from '@/core/samples';
import type { Candidate, ChatMessage } from '@/core/types';
import { crowd, MIN, SEC } from '../support/chat';

const candidate: Candidate = {
  startMs: 10 * MIN - 20 * SEC,
  endMs: 10 * MIN + 20 * SEC,
  peakMs: 10 * MIN,
  reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: 10 * MIN }],
};

const lines = (...texts: string[]): ChatMessage[] =>
  texts.map((text, i) => ({ atMs: 10 * MIN + i * SEC, kind: 'chat', text, userNo: i }));

describe('sampleChats', () => {
  it('어떤 장면인지 짐작할 만한 채팅을 앞에서 뒤까지 고르게 4개 고른다', () => {
    const messages = lines(
      '첫번째 채팅',
      '두번째 채팅',
      '세번째 채팅',
      '네번째 채팅',
      '다섯번째 채팅',
      '여섯번째 채팅',
      '일곱번째 채팅',
    );
    expect(sampleChats(messages, candidate)).toEqual([
      '첫번째 채팅',
      '세번째 채팅',
      '다섯번째 채팅',
      '일곱번째 채팅',
    ]);
  });

  it('반응만 있거나, 너무 길거나, 링크나 사람을 부르는 채팅은 고르지 않는다', () => {
    const messages = lines(
      'ㅋㅋㅋㅋㅋㅋ',
      '{:d_126:}{:d_126:}',
      '와 ㄷㄷ',
      '@누구누구 이거 봐요',
      'https://example.com 여기로 오세요',
      '아주 길게 이어지는 채팅은 목록에서 한 줄에 다 들어가지 않아서 고르지 않는다',
      '이걸 이긴다고 ㅋㅋㅋ',
    );
    expect(sampleChats(messages, candidate)).toEqual(['이걸 이긴다고 ㅋㅋㅋ']);
  });

  it('그런 채팅이 하나도 없으면 두 글자짜리라도 고른다', () => {
    const messages = lines('ㅋㅋㅋㅋ', '암살ㅋㅋ', '와', '막판 ㅎㅇㅌ!!');
    expect(sampleChats(messages, candidate)).toEqual(['암살ㅋㅋ', '막판 ㅎㅇㅌ!!']);
  });

  it('욕설이 든 채팅은 고르지 않는다', () => {
    expect(sampleChats(lines('시발 이게 뭐냐고', '이게 되는구나'), candidate)).toEqual([
      '이게 되는구나',
    ]);
  });

  it('같은 말은 한 번만 고르고, 섞인 이모티콘은 지운다', () => {
    const messages = lines('이걸 이긴다고', '이걸 이긴다고 ㅋㅋㅋㅋ', '표정  {:d_1:} 봐라');
    expect(sampleChats(messages, candidate)).toEqual(['이걸 이긴다고', '표정 봐라']);
  });

  it('후보에서 먼 채팅과 후원 글은 고르지 않는다', () => {
    const messages = [
      ...crowd('한참 전에 쓴 채팅', 5 * MIN, 1),
      ...crowd('후원하면서 쓴 글', 10 * MIN, 1, { kind: 'donation' }),
      ...crowd('한참 뒤에 쓴 채팅', 12 * MIN, 1),
    ];
    expect(sampleChats(messages, candidate)).toEqual([]);
  });
});

describe('영어 방송의 채팅', () => {
  it('낱말이 셋은 되는 채팅을 고르고, 반응만 있거나 거친 말이 든 것은 고르지 않는다', () => {
    const messages = lines(
      'lol',
      'nice one',
      'he actually did it with one second left',
      'what the fuck was that',
      'this one goes on and on about something that nobody else in the chat is talking about at all',
    );
    expect(sampleChats(messages, candidate, 'en')).toEqual([
      'he actually did it with one second left',
    ]);
    expect(sampleChats(lines('lol', 'nice one'), candidate, 'en')).toEqual(['nice one']);
  });
});
