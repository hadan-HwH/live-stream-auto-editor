import { describe, expect, it } from 'vitest';
import { spokenIn, widthOf } from '@/core/spoken';
import { crowd } from '../support/chat';

const english = crowd('that was so close', 0, 90);

describe('방송에서 쓰는 말 고르기', () => {
  it('채팅이 거의 다 영어면 영어 방송이다. 한국어 채팅이 조금 섞여도 그렇다', () => {
    expect(spokenIn(english)).toBe('en');
    expect(spokenIn([...english, ...crowd('안녕하세요', 0, 10)])).toBe('en');
  });

  it('한국어 채팅이 5분의 1을 넘으면 한국어 방송이다. 자음만 쳐도 한국어다', () => {
    expect(spokenIn([...english, ...crowd('ㅋㅋㅋ', 0, 30)])).toBe('ko');
    expect(spokenIn(crowd('이걸 이긴다고 lol', 0, 50))).toBe('ko');
  });

  it('이모티콘, 숫자, 후원은 세지 않고, 글자가 든 채팅이 20개가 안 되면 한국어로 둔다', () => {
    expect(spokenIn(crowd('{:face_with_tears_of_joy:}', 0, 90))).toBe('ko');
    expect(spokenIn(crowd('1', 0, 90))).toBe('ko');
    expect(spokenIn(crowd('nice one', 0, 90, { kind: 'donation' }))).toBe('ko');
    expect(spokenIn(english.slice(0, 19))).toBe('ko');
    expect(spokenIn(english.slice(0, 20))).toBe('en');
  });
});

it('영어 글자의 너비는 한글의 절반이고, 띄어쓰기는 한 칸이다', () => {
  expect([widthOf('가나다'), widthOf('abcd'), widthOf('가 a')]).toEqual([3, 2, 2.5]);
});
