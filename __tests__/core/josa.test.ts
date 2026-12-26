import { expect, it } from 'vitest';
import { josa } from '@/core/josa';

it('받침이 있으면 앞의 것, 없으면 뒤의 것을 붙인다. 띄어 쓴 말은 마지막 글자를 본다', () => {
  expect(josa('삼초만', '이', '가')).toBe('이');
  expect(josa('참지마', '이', '가')).toBe('가');
  expect(josa('이걸 이긴다고?!', '이', '가')).toBe('가');
});

it('‘로’는 ㄹ 받침 뒤에서도 ‘로’다', () => {
  expect(josa('관짝춤', '으로', '로')).toBe('으로');
  expect(josa('두부의 짤', '으로', '로')).toBe('로');
  expect(josa('무야호', '으로', '로')).toBe('로');
});

it('한글이 아니면 소리를 알 수 없어서 둘 다 적는다', () => {
  expect(josa('gg', '이', '가')).toBe('이(가)');
  expect(josa('ㅋㅋ', '이', '가')).toBe('이(가)');
  expect(josa('', '이', '가')).toBe('이(가)');
});
