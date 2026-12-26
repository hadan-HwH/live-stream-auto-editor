import { globSync, readFileSync } from 'node:fs';
import { parseSync } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rulesIn } from '@/core/ai-tools';
import { emptyBoard } from '@/core/edit';
import { EN } from '@/core/en';
import { EN_MEMES } from '@/core/en-memes';
import { translate } from '@/core/language';
import { MEME_ENTRIES } from '@/core/meme-dictionary';
import { scene } from '../support/board';

/** 언어를 고르는 자리. 어느 언어로 켜도 읽을 수 있게 그대로 둔다 */
const OWN_NAMES = ['라이브 방송 자동 편집기', '언어 / Language', '한국어'];
const KOREAN = /[가-힣ㄱ-ㅎ]/;
/**
 * 화면에 나오지 않는 한국어가 든 파일: AI에 보내는 글, 채팅에서 찾는 말, SQL, 폴더 이름,
 * 기록에만 남는 오류, 글꼴을 알아보는 글자
 */
const NOT_SHOWN =
  /core\/(ai-edit|ai-look|ai-tools|samples|swear|en|en-memes|meme-dictionary)\.ts$|renderer\/fonts\.ts$|main\/(store|settings|ffmpeg|replay-pages|replay-player|site|video-file|yap|ai-settings|soop|youtube)\.ts$/;

type Node = { type: string; [key: string]: unknown };

/** 코드에 적힌 한국어 문구. pieces는 문장이 조각나서 옮길 수 없는 것이다 */
function koreanIn(file: string) {
  const whole: string[] = [];
  const pieces: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (typeof value !== 'object' || value === null) return;
    const node = value as Node;
    // 조사를 고르는 말은 영어에 없다.
    const name = (node.callee as Node | undefined)?.name;
    if (name === 'josa' || name === 'quoted') return walk((node.arguments as Node[])[0]);
    if (file.endsWith('josa.ts')) return;
    if (node.type === 'Literal' && typeof node.value === 'string') whole.push(node.value);
    if (node.type === 'JSXText') pieces.push(node.value as string);
    if (node.type === 'TemplateElement') pieces.push((node.value as { raw: string }).raw);
    Object.values(node).forEach(walk);
  };
  walk(parseSync(file, readFileSync(file, 'utf8')).program);
  return {
    whole: whole.filter((s) => KOREAN.test(s)),
    pieces: pieces.filter((s) => KOREAN.test(s)),
  };
}

const files = globSync('src/**/*.{ts,tsx}').filter((file) => !NOT_SHOWN.test(file));
const found = files.map((file) => ({ file, ...koreanIn(file) }));

describe('영어 사전', () => {
  it('화면에 나오는 한국어 문구는 모두 영어가 있다', () => {
    const missing = found.flatMap(({ file, whole }) =>
      whole.filter((s) => !EN[s] && !OWN_NAMES.includes(s)).map((s) => `${file}: ${s}`),
    );
    expect(missing).toEqual([]);
  });

  it('문구를 조각내지 않는다. 조각나면 영어 어순으로 옮길 수 없다', () => {
    expect(found.flatMap(({ file, pieces }) => pieces.map((s) => `${file}: ${s}`))).toEqual([]);
  });

  it('쓰지 않는 문구가 사전에 남아 있지 않고, 영어에는 한국어가 섞이지 않는다', () => {
    const used = new Set(found.flatMap(({ whole }) => whole));
    expect(Object.keys(EN).filter((key) => KOREAN.test(key) && !used.has(key))).toEqual([]);
    const mixed = Object.values({ ...EN, ...EN_MEMES }).filter((s) => /[가-힣]/.test(s));
    expect(mixed).toEqual([]);
  });

  it('밈 사전의 글도 모두 영어가 있다', () => {
    const texts = MEME_ENTRIES.flatMap(({ name, line, when }) => [name, line, when]);
    expect(texts.filter((s) => KOREAN.test(s) && !EN_MEMES[s])).toEqual([]);
  });
});

describe('문구 바꾸기', () => {
  it('값을 넣고, 하나인지 여럿인지에 맞춰 낱말을 고른다', () => {
    expect(translate('ko', '클립 {0}개', 1)).toBe('클립 1개');
    expect(translate('en', '클립 {0}개', 1)).toBe('1 clip');
    expect(translate('en', '클립 {0}개', 3)).toBe('3 clips');
    expect(translate('en', '‘{0}’ {1}명', '{1}', 2)).toBe('‘{1}’ 2 viewers');
    expect(translate('en', '사전에 없는 말 {0}', 7)).toBe('사전에 없는 말 7');
  });
});

describe('영어로 켰을 때', () => {
  afterEach(() => vi.resetModules());

  it('이름표, 길이, 날짜, 바뀐 것이 영어로 나온다', async () => {
    vi.resetModules();
    (await import('@/core/language')).setLanguage('en');
    const { EFFECTS } = await import('@/core/effect');
    const { formatDate, formatLength, formatSceneLength } = await import('@/core/time');
    const { changesOf } = await import('@/core/ai-changes');
    const { searchEntries } = await import('@/core/meme-dictionary');
    expect(EFFECTS[0]!.label).toBe('Blur');
    expect(formatLength(9 * 3_600_000 + 120_000)).toBe('9h 2m');
    expect(formatSceneLength(65_200)).toBe('1m 5.2s');
    expect(formatDate('2024-12-23T15:30:00Z')).toBe('December 24, 2024');
    expect(searchEntries(MEME_ENTRIES, 'coffin').map((e) => e.name)).toEqual(['관짝춤']);

    const before = { ...emptyBoard(), clips: [scene(1, 0, 10), scene(2, 20, 30)] };
    const style = {} as never;
    const text = { id: 9, text: '안녕', startMs: 0, endMs: 1_000, x: 0.5, y: 0.5, style };
    const after = { ...before, clips: [before.clips[0]!], texts: [text] };
    expect(changesOf(before, after, { memes: [], fileMemes: [], files: [] })).toEqual([
      { text: 'Length 0:20.0 → 0:10.0' },
      { text: 'Removed 1 scene' },
      { text: 'Added text ‘안녕’', atMs: 0 },
    ]);
  });

  it('AI에는 시험한 지시문을 그대로 주고, 사람에게 하는 말만 영어로 쓰게 한다', () => {
    expect(rulesIn('en')).toContain('쉬운 영어로');
    expect(rulesIn('en')).toContain('“All done.”');
    expect(rulesIn('en')).not.toContain('한국말');
    expect(rulesIn('ko')).toContain('쉬운 한국말로');
  });
});
