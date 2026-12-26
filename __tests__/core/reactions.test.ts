import { describe, expect, it } from 'vitest';
import { REACTIONS, reactionsIn, reasonText, shortReasons } from '@/core/reactions';
import type { Reason } from '@/core/types';

describe('reactionsIn', () => {
  it.each([
    ['ㅋㅋㅋㅋ', ['laugh']],
    ['이걸 이긴다고ㅋㅋ', ['laugh']],
    ['zzz', ['laugh']],
    ['캬', ['wow']],
    ['ㄷㄷ', ['wow']],
    ['와 미쳤다', ['wow']],
    ['나이스', ['wow']],
    ['오우', ['wow']],
    ['ㅅㅅㅅ', ['wow']],
    ['ㅗㅜㅑ', ['wow']],
    ['굿굿~', ['wow']],
    ['나이쓰', ['wow']],
    ['나이사', ['wow']],
    ['??', ['what']],
    ['?', ['what']],
    ['음?', ['what']],
    ['뭐임', ['what']],
    ['ㄲㅂ', ['pity']],
    ['아...', ['pity']],
    ['ㅠㅠ', ['pity']],
    ['{:d_126:}', ['emote']],
    ['{:d_126:} {:hds_1:}', ['emote']],
  ])('%s', (text, expected) => {
    expect(reactionsIn(text)).toEqual(expected);
  });

  it('채팅 하나가 여러 반응이면 모두 센다', () => {
    expect(reactionsIn('뭐야 ㅋㅋㅋ')).toEqual(['laugh', 'what']);
  });

  it('글과 함께 쓴 이모티콘은 글만 본다', () => {
    expect(reactionsIn('{:d_126:} ㅋㅋㅋ')).toEqual(['laugh']);
  });

  it.each([
    '안녕하세요',
    'ㅋ',
    '오늘 몇 시에 끝나요?',
    '아이템 뭐 가요',
    '굿즈 언제 나와요',
    '그 나이사람들',
    'pizza',
    '',
  ])('반응이 아닌 채팅은 비워 둔다: %s', (text) => {
    expect(reactionsIn(text)).toEqual([]);
  });

  it('화면에 쓸 이름과 뜻이 모두 있다', () => {
    expect(REACTIONS.map((r) => [r.kind, r.label, r.meaning])).toEqual([
      ['laugh', 'ㅋㅋ', '웃김'],
      ['wow', '캬/ㄷㄷ', '감탄'],
      ['what', '??', '황당'],
      ['pity', 'ㄲㅂ', '아쉬움'],
      ['emote', '이모티콘', ''],
    ]);
  });
});

describe('뽑힌 이유 적기', () => {
  const all: Reason = { reaction: 'all', people: 84, usual: 31, atMs: 0 };
  const laugh: Reason = { reaction: 'laugh', people: 56, usual: 3, atMs: 0 };
  const word: Reason = { reaction: 'word', word: '참지마', people: 55, usual: 0, atMs: 0 };
  const voice: Reason = { reaction: 'voice', louderDb: 9, atMs: 0 };

  it('무엇이 몇 명인지 적는다', () => {
    expect([all, laugh, word, voice].map(reasonText)).toEqual([
      '채팅 84명',
      'ㅋㅋ 56명',
      '‘참지마’ 55명',
      '목소리 9dB 크게',
    ]);
  });

  it('좁은 자리에는 채팅 전체의 사람 수를 빼고, 장면을 떠올리기 쉬운 유행어부터 적는다', () => {
    expect(shortReasons([all, laugh, word])).toBe('‘참지마’ 55명 · ㅋㅋ 56명');
    expect(shortReasons([voice])).toBe('목소리 9dB 크게');
  });

  it('까닭을 모르면 채팅 전체의 사람 수를 적는다', () => {
    expect(shortReasons([all])).toBe('채팅 84명');
  });
});

describe('영어 방송의 반응', () => {
  it.each([
    ['lol', ['laugh']],
    ['LMAOOO not again', ['laugh']],
    ['hahahaha', ['laugh']],
    ['KEKW', ['laugh']],
    ['that jump {:face_with_tears_of_joy:}', ['laugh']],
    ['{:skull:}', ['laugh', 'emote']],
    ['W', ['wow']],
    ['WWWW', ['wow']],
    ['W stream', ['wow']],
    ['omggg', ['wow']],
    ["let's gooo", ['wow']],
    ['POGGERS', ['wow']],
    ['niceee', ['wow']],
    ['??', ['what']],
    ['wtf was that', ['what']],
    ['huh', ['what']],
    ['rip', ['pity']],
    ['F', ['pity']],
    ['L take', ['pity']],
    ['noooo', ['pity']],
    ['oh no', ['pity']],
    // 반응처럼 보이는 다른 말
    ['hello everyone', []],
    ['what are you playing', []],
    ['who is winning', []],
    ['no problem', []],
    ['for real', []],
    ['nice to meet you', []],
    ['she sells clips', []],
    ['let us go home', []],
    ['the trip was long', []],
  ])('%s', (text, expected) => {
    expect(reactionsIn(text, 'en')).toEqual(expected);
  });

  it('한국어 방송에서는 lol을 웃음으로 세지 않는다. 게임 이름이다', () => {
    expect(reactionsIn('LOL')).toEqual([]);
  });
});
