import { describe, expect, it } from 'vitest';
import { entryFor, MEME_ENTRIES, searchEntries } from '@/core/meme-dictionary';

describe('밈 사전', () => {
  it('밈마다 무슨 밈인지와 언제 쓰나가 적혀 있고, 이름이 겹치지 않는다', () => {
    expect(MEME_ENTRIES.length).toBeGreaterThanOrEqual(12);
    for (const { name, line, when } of MEME_ENTRIES) {
      expect(name.trim()).toBe(name);
      expect(line.length, `${name}의 한 줄`).toBeGreaterThan(3);
      expect(line.length, `${name}의 한 줄`).toBeLessThanOrEqual(40);
      expect(when, `${name}의 언제 쓰나`).toMatch(/(때|직전|직후)$/);
    }
    const names = MEME_ENTRIES.flatMap(({ name, also = [] }) => [name, ...also]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('파일 이름으로 어느 밈인지 알아낸다. 띄어쓰기와 뒤에 붙은 말은 보지 않는다', () => {
    const nameOf = (file: string) => entryFor(file)?.name;
    expect(nameOf('무야호.mp4')).toBe('무야호');
    expect(nameOf('무 야 호 원본(1080p).mov')).toBe('무야호');
    // 맥은 파일 이름의 자음과 모음을 나눠 적는다.
    expect(nameOf('무야호.mp4'.normalize('NFD'))).toBe('무야호');
    expect(nameOf('휴가 영상.mp4')).toBeUndefined();
    expect(nameOf('.mp4')).toBeUndefined();
  });

  it('흔한 말이 든 파일 이름을 밈으로 잘못 알아보지 않는다', () => {
    const others = [
      '강아지 사달라고 조르기',
      '24달러 스테이크',
      '전화벨 띠리리링',
      '국밥 아저씨',
      '땡땡이 무늬',
    ];
    for (const name of others) expect(entryFor(`${name}.mp4`)?.name, name).toBeUndefined();
  });

  it('이름, 다른 이름, 적힌 글로 찾는다', () => {
    const entries = [
      { name: '무야호', also: ['그만큼 신나시는거지'], line: '신나서 외침', when: '신났을 때' },
      { name: '관짝춤', line: '관을 메고 춤춤', when: '크게 망했을 때' },
    ];
    const found = (query: string) => searchEntries(entries, query).map((entry) => entry.name);
    expect(found('')).toEqual(['무야호', '관짝춤']);
    expect(found('신나시는 거지')).toEqual(['무야호']);
    expect(found('크게 관을')).toEqual(['관짝춤']);
    expect(found('없는 말')).toEqual([]);
  });

  it('사전에 있는 이름을 그대로 적은 파일은 모두 알아낸다', () => {
    for (const { name, also = [] } of MEME_ENTRIES) {
      for (const one of [name, ...also]) {
        expect(entryFor(`${one.replace(/[/:]/g, '-')}.mp4`)?.name).toBe(name);
      }
    }
  });
});
