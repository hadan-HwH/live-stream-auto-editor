import { describe, expect, it } from 'vitest';
import {
  formatAgo,
  formatClock,
  formatDate,
  formatExactTime,
  formatLength,
  formatSceneLength,
  formatTime,
  parseTime,
} from '@/core/time';

describe('formatTime', () => {
  it('방송 안의 시각을 시:분:초로 쓴다', () => {
    expect(formatTime(17_610_000)).toBe('4:53:30');
    expect(formatTime(0)).toBe('0:00:00');
  });

  it('1초가 안 되는 부분은 버린다', () => {
    expect(formatTime(59_999)).toBe('0:00:59');
  });
});

describe('formatLength', () => {
  it('방송 길이를 시간과 분으로 쓴다', () => {
    expect(formatLength(32_497_000)).toBe('9시간 2분');
    expect(formatLength(2 * 3_600_000)).toBe('2시간');
    expect(formatLength(47 * 60_000)).toBe('47분');
  });
});

describe('formatAgo', () => {
  const now = Date.parse('2024-12-25T00:30:00+09:00');
  it('한국 날짜로 며칠 전인지 쓴다', () => {
    expect(formatAgo('2024-12-25T00:10:00+09:00', now)).toBe('오늘');
    expect(formatAgo('2024-12-24T23:50:00+09:00', now)).toBe('어제');
    expect(formatAgo('2024-12-04T20:00:00+09:00', now)).toBe('21일 전');
  });

  it('오래된 것은 달과 해로 쓴다', () => {
    expect(formatAgo('2024-09-20T20:00:00+09:00', now)).toBe('3달 전');
    expect(formatAgo('2022-06-01T20:00:00+09:00', now)).toBe('2년 전');
  });
});

describe('formatDate', () => {
  it('방송한 날을 한국 날짜로 쓴다', () => {
    expect(formatDate('2024-12-23T18:00:21+09:00')).toBe('2024년 12월 23일');
    expect(formatDate('2024-12-24T00:30:00+09:00')).toBe('2024년 12월 24일');
  });
});

describe('편집본의 시각', () => {
  it('분:초로 쓴다', () => {
    expect(formatClock(5_300)).toBe('0:05');
    expect(formatClock(125_000)).toBe('2:05');
    expect(formatClock(3_725_000)).toBe('62:05');
  });

  it('재생 위치는 0.1초까지 쓴다', () => {
    expect(formatClock(5_390, true)).toBe('0:05.3');
    expect(formatClock(0, true)).toBe('0:00.0');
  });
});

describe('장면을 고칠 때 쓰는 시각', () => {
  it('0.1초까지 쓴다', () => {
    expect(formatExactTime(17_590_390)).toBe('4:53:10.3');
    expect(formatExactTime(-10_000)).toBe('-0:00:10.0');
  });

  it('장면 길이를 분과 초로 쓴다', () => {
    expect(formatSceneLength(36_400)).toBe('36.4초');
    expect(formatSceneLength(40_000)).toBe('40초');
    expect(formatSceneLength(65_200)).toBe('1분 5.2초');
    expect(formatSceneLength(120_000)).toBe('2분');
  });

  it('사람이 쓴 시각을 읽는다', () => {
    expect(parseTime('0:03:05')).toBe(185_000);
    expect(parseTime(' 3:05.5 ')).toBe(185_500);
    expect(parseTime('-10')).toBe(-10_000);
    expect(parseTime(formatExactTime(-185_500))).toBe(-185_500);
  });

  it('시각이 아니면 null이다', () => {
    for (const text of ['', '3분', '1:2:3:4', '1:75', '-']) expect(parseTime(text)).toBeNull();
  });
});
