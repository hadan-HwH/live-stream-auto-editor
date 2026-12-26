import { describe, expect, it } from 'vitest';
import type { EditView } from '@/core/api';
import { AI_RULES, AI_TOOLS, runTool, type AiState } from '@/core/ai-tools';
import { boardMs, retypeText } from '@/core/board';
import type { Board } from '@/core/edit';
import { at, board, effect, file, scene, text } from '../support/board';
import { fileMeme, media, memeCard } from '../support/shelf';

const say = (...list: [string, number, number][]) =>
  list.map(([said, from, to]) => ({ text: said, startMs: from * 1000, endMs: to * 1000 }));

const state = (more: Partial<EditView> = {}): AiState => ({
  view: {
    edit: { ...board({}), id: 1, broadcastId: 1, name: '편집본' },
    broadcasts: [
      {
        id: 1,
        title: '롤 솔랭',
        channel: '두부방송국',
        durationMs: 600_000,
        scenes: [{ id: 7, startMs: 10_000, endMs: 30_000, reasons: [] }],
      },
      { id: 2, title: '남의 방송', channel: '감자', durationMs: 600_000, scenes: [] },
    ],
    memes: [
      memeCard(3, { name: '내 짤', channel: '두부방송국' }),
      memeCard(4, { name: '남의 짤', channel: '감자' }),
    ],
    fileMemes: [
      fileMeme(5, { name: '띠로리' }),
      fileMeme(6, { name: '남의 파일 짤', channel: '감자' }),
      fileMeme(8, { name: '없는 짤', media: media(108, { missing: true }) }),
    ],
    files: [
      media(105, { kind: 'sound', name: '띠로리.mp3' }),
      media(106, { name: '감자.mp4' }),
      media(20, { name: '배경.mp4' }),
    ],
    ...more,
  },
  speeches: {
    1: {
      words: say(['안녕', 11, 11.5], ['하세요', 11.5, 12], ['파는', 20, 20.5], ['졌다', 20.5, 21]),
      untilMs: 600_000,
      isRunning: false,
      percent: 100,
    },
  },
  chats: { 1: [{ atMs: 12_000, text: '안녕ㅋㅋ' }] },
});

const edit = (on: Board, steps: unknown, from = state()) => runTool(on, 'edit', { steps }, from);
const look = (what: string, on = board({}), from = state()) =>
  runTool(on, 'look', { what }, from).text;

describe('AI가 읽는 것', () => {
  it('고른 장면의 말과 채팅, 이 방송인의 짤, 공용 밈, 가져온 파일을 적는다', () => {
    const read = look('material');
    for (const part of [
      '롤 솔랭',
      'scene:7',
      '안녕 하세요',
      '안녕ㅋㅋ',
      'meme:3',
      'file:105',
      'file:20',
    ])
      expect(read).toContain(part);
  });
  it('다른 방송인의 짤과 채널 이름, 없어진 파일은 적지 않는다', () => {
    const read = look('material');
    for (const part of ['남의', '감자', '두부방송국', '없는 짤', '/밈/'])
      expect(read).not.toContain(part);
  });
  it('모르는 도구나 잘못된 값에는 까닭을 돌려주고 편집본을 그대로 둔다', () => {
    const on = board({ clips: [scene(1, 10, 30)] });
    for (const [name, input] of [
      ['delete', {}],
      ['look', { what: '비밀' }],
      ['edit', {}],
      ['edit', null],
    ] as const) {
      const made = runTool(on, name, input, state());
      expect(made.board).toBe(on);
      expect(made.isError).toBe(true);
    }
  });
});

describe('AI가 고치는 것', () => {
  it('장면을 넣고, 말 끝에 맞춰 자르고, 자막을 깐다', () => {
    const { board: made } = edit(board({}), [
      { do: 'put', source: 'scene:7' },
      { do: 'keep', clip: 1, spans: [[11.2, 11.9]] },
      { do: 'captions' },
    ]);
    expect(made.clips).toMatchObject([{ startMs: 10_900, endMs: 12_100 }]);
    expect(made.texts.map((t) => t.text)).toEqual(['안녕 하세요']);
  });
  it('글로 싸서 보낸 할 일도 읽는다', () => {
    const steps = JSON.stringify([{ do: 'put', source: 'scene:7' }]);
    expect(edit(board({}), steps).board.clips).toHaveLength(1);
  });
  it('쓸 수 없는 값은 그 일만 건너뛰고 까닭을 적는다', () => {
    const on = board({ clips: [scene(1, 10, 30)] });
    const wrong = [
      { do: 'set', speed: '빠르게' },
      { do: 'set', filter: '무지개' },
      { do: 'set', layout: 'side' },
      { do: 'set', motion: 'spin' },
      { do: 'set', enter: 'boom' },
      { do: 'canvas', ratio: '21:9' },
      { do: 'remove', ids: 1 },
      { do: 'remove' },
      { do: 'keep', clip: 1, spans: [['가', 3]] },
      { do: 'text', text: '가', clip: 1, entrance: 'spin' },
      { do: 'sound', source: 'file:105', clip: 1, at: 11, volume: 'loud' },
      { do: 'export' },
      '흑백',
    ];
    const made = edit(on, wrong);
    expect(made.board).toEqual(on);
    expect(made.text.match(/못 함/g)).toHaveLength(wrong.length);
    // 잘못된 것 다음에 있는 할 일은 한다.
    expect(edit(on, [...wrong, { do: 'set', speed: '2' }]).board.clips[0]!.speed).toBe(2);
  });
  it('보여주지 않은 짤과 방송은 쓰지 못한다', () => {
    for (const source of ['meme:4', 'file:106', 'broadcast:2', 'file:108'])
      expect(
        edit(board({ clips: [scene(1, 10, 30)] }), [{ do: 'put', source, from: 1, to: 2 }]).text,
      ).toContain('못 함');
  });
  it('효과와 소리를 그 말이 나온 곳에 놓는다', () => {
    const { board: made } = edit(board({ clips: [scene(1, 10, 30)] }), [
      { do: 'effect', kind: 'mono', clip: 1, from: 20, to: 30 },
      { do: 'sound', source: 'file:105', clip: 1, at: 20 },
    ]);
    expect(made.effects).toMatchObject([{ kind: 'mono', startMs: 10_000, endMs: 20_000 }]);
    expect(made.sounds).toMatchObject([{ fileId: 105, atMs: 10_000 }]);
  });
});

describe('사람이 고친 자막', () => {
  const caption = { isCaption: true, startMs: 10_000, endMs: 11_000 };
  const on = retypeText(
    board({
      clips: [scene(1, 10, 30)],
      texts: [text(9, 10, 11, { ...caption, text: '파는 졌다' })],
    }),
    9,
    '판은 졌다',
  );
  const texts = (b: Board) => b.texts.map((t) => t.text);

  it('고친 자막에 표시가 남고, 보통 글자에는 남지 않는다', () => {
    expect(on.texts[0]).toMatchObject({ text: '판은 졌다', byHand: true });
    const plain = retypeText(board({ texts: [text(2, 0, 1)] }), 2, '가');
    expect(plain.texts[0]).not.toHaveProperty('byHand');
  });
  it('고치거나, 빼거나, 새로 깔라고 해도 그대로 둔다', () => {
    for (const step of [
      { do: 'rewrite', id: 9, text: '파는 졌다' },
      { do: 'remove', ids: [9] },
      { do: 'captions', again: true },
    ])
      expect(texts(edit(on, [step]).board)).toContain('판은 졌다');
    expect(look('edit', on)).toContain('사람이 고침');
  });
  it('사람이 부탁했으면 바꿀 수 있다', () => {
    const asked = { do: 'rewrite', id: 9, text: '판은 이겼다', asked: true };
    expect(texts(edit(on, [asked]).board)).toEqual(['판은 이겼다']);
  });
  it('받아쓴 말과 다르기만 한 자막은 사람이 고친 것으로 보지 않는다', () => {
    const ai = board({
      clips: [scene(1, 10, 30)],
      texts: [text(9, 10, 11, { ...caption, text: '다름' })],
    });
    expect(look('edit', ai)).not.toContain('사람이 고침');
  });
});

it('도구는 읽기와 고치기 둘뿐이고, 지울 수 있는 것은 편집본에 놓인 것뿐이다', () => {
  expect(AI_TOOLS.map((t) => t.name)).toEqual(['look', 'edit']);
  expect(AI_RULES).toContain('방송 편집 프로그램');
  const on = board({
    clips: [scene(1, 10, 30), file(2, 20, 3)],
    sounds: [at(file(3, 105, 2), 1)],
    effects: [effect(4, 'mono', 0, 5)],
  });
  const { board: made } = edit(on, [{ do: 'remove', ids: [2, 3, 4] }]);
  expect(boardMs(made)).toBe(20_000);
  expect([made.sounds, made.effects]).toEqual([[], []]);
});
