import { expect, it } from 'vitest';
import { changesOf } from '@/core/ai-changes';
import type { Board } from '@/core/edit';
import { at, board, effect, file, scene, text } from '../support/board';
import { fileMeme, media } from '../support/shelf';

const names = { memes: [], fileMemes: [fileMeme(5, { name: '띠로리' })], files: [media(20)] };
const base = board({ clips: [scene(1, 0, 10), scene(2, 20, 30)] });
const lines = (before: Board, after: Board) => changesOf(before, after, names).map((c) => c.text);

it('길이와 뺀 장면을 편집본에서 센다', () => {
  expect(lines(base, { ...base, clips: [scene(1, 0, 6)] })).toEqual([
    '길이 0:20.0 → 0:06.0',
    '장면 1개를 뺐어요',
    '남은 장면에서 4초를 잘라냈어요',
  ]);
});
it('넣은 것은 시각과 함께 적는다', () => {
  const after = {
    ...base,
    sounds: [at(file(3, 105, 2), 4)],
    effects: [effect(4, 'mono', 4, 20)],
    texts: [text(5, 0, 1), text(6, 1, 2, { isCaption: true })],
  };
  expect(changesOf(base, after, names)).toEqual([
    { atMs: 4_000, text: '‘띠로리’를 깔았어요' },
    { atMs: 4_000, text: '끝까지 흑백' },
    { text: '자막 1개를 깔았어요' },
    { atMs: 0, text: '글자 ‘글자 5’을(를) 넣었어요' },
  ]);
});
it('모습만 바뀌어도 빠뜨리지 않는다', () => {
  const [a, b] = base.clips;
  const look = (more: object) => lines(base, { ...base, clips: [{ ...a!, ...more }, b!] });
  expect(look({ volume: 0.5 })).toEqual(['클립 1개의 소리 크기를 바꿨어요']);
  expect(look({ tone: { filter: 'mono' } })).toEqual(['클립 1개의 색을 바꿨어요']);
  expect(look({ motion: 'zoomIn' })).toEqual(['클립 1개의 움직임을 바꿨어요']);
  expect(lines(base, { ...base, clips: [b!, a!] })).toEqual(['순서를 바꿨어요']);
  expect(lines(base, { ...base, canvas: { ...base.canvas, ratio: '16:9' } })).toEqual([
    '화면 비율을 16:9로 바꿨어요',
  ]);
});
it('뺀 것과 고친 글자, 그대로 둔 자막을 알린다', () => {
  const kept = text(7, 2, 3, { isCaption: true, byHand: true });
  const before = { ...base, effects: [effect(4, 'mono', 0, 5)], texts: [text(5, 0, 1), kept] };
  const after = { ...base, texts: [text(5, 0, 1, { text: '새 글' }), kept] };
  expect(lines(before, after)).toEqual([
    '효과 1개를 뺐어요',
    '글자 ‘글자 5’ → ‘새 글’',
    '직접 고친 자막 1개는 그대로예요',
  ]);
});
it('같으면 아무것도 없고, 알아보지 못한 변화도 바뀌었다고 알린다', () => {
  expect(lines(base, structuredClone(base))).toEqual([]);
  const moved = { ...base, canvas: { ...base.canvas, background: '#123456' } };
  expect(lines(base, moved)).toEqual(['배경을 바꿨어요']);
});
