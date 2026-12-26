import { describe, expect, it } from 'vitest';
import { freeze, liftClip } from '@/core/board';
import {
  CHAT_LOOK,
  chatIn,
  chatLines,
  chatShown,
  hideLine,
  linesAt,
  placeChat,
  reshapeChat,
  showChat,
  styleChat,
  type ChatLook,
} from '@/core/chat-overlay';
import { CANVAS, type Clip } from '@/core/edit';
import type { MemeCard } from '@/core/meme';
import { sizeOf } from '@/core/stage';
import { layOut } from '@/core/timeline';
import type { ChatKind, ChatMessage } from '@/core/types';
import { board, file, meme, scene } from '../support/board';

const chat = (atS: number, text: string, kind: ChatKind = 'chat'): ChatMessage => ({
  atMs: Math.round(atS * 1_000),
  kind,
  text,
  userNo: 1,
});
const kept = (...messages: ChatMessage[]) =>
  chatLines(messages).map(({ atMs, text }) => [atMs / 1_000, text]);
/** 채팅을 앞당기지 않고 세 줄까지 */
const look: ChatLook = { ...CHAT_LOOK, x: 0.5, y: 0.5, rows: 3, earlyMs: 0 };

describe('띄울 채팅 고르기', () => {
  it('이모티콘을 뺀 글만 남긴다. 주소, 부른 이름, 거친 말이 있으면 뺀다', () => {
    expect(
      kept(
        chat(1, '{:d_1:} 이걸  이긴다고 {:d_2:}'),
        chat(2, '{:d_1:}'),
        chat(3, '@누구 이거 봐'),
        chat(4, 'https://example.com'),
        chat(5, '와 씨발'),
        chat(6, '천 원 드려요', 'donation'),
        chat(7, '미쳤다'),
      ),
    ).toEqual([
      [1, '이걸 이긴다고'],
      [7, '미쳤다'],
    ]);
  });

  it('한꺼번에 올라오면 읽을 수 있게 0.35초에 하나만 남긴다', () => {
    const rush = Array.from({ length: 10 }, (_, i) => chat(i / 10, `글 ${i}`));
    expect(kept(...rush)).toEqual([
      [0, '글 0'],
      [0.4, '글 4'],
      [0.8, '글 8'],
    ]);
  });

  it('같은 글이 이어지면 하나만 남기고, 길게 늘인 글자는 줄인다', () => {
    expect(
      kept(chat(1, '이겼다'), chat(2, '이겼다'), chat(3, 'ㅋ'.repeat(40)), chat(4, '이겼다')),
    ).toEqual([
      [1, '이겼다'],
      [3, 'ㅋ'.repeat(10)],
      [4, '이겼다'],
    ]);
  });

  it('너무 긴 글은 뺀다', () => {
    expect(kept(chat(1, '가나다라마바사아자차'.repeat(5)))).toEqual([]);
  });
});

describe('그 순간에 보이는 줄', () => {
  const lines = chatLines([1, 2, 3, 4].map((s) => chat(s, `${s}초`)));
  const at = (ms: number, more: Partial<ChatLook> = {}) =>
    linesAt(lines, { ...look, ...more }, ms).map((l) => l.text);

  it('새 줄이 아래에 붙고, 정한 줄 수만 보인다', () => {
    expect(at(999)).toEqual([]);
    expect(at(1_000)).toEqual(['1초']);
    expect(at(4_500)).toEqual(['2초', '3초', '4초']);
  });

  it('앞당긴 만큼 먼저 나온다', () => {
    expect(at(1_000, { earlyMs: 2_000 })).toEqual(['1초', '2초', '3초']);
  });

  it('12초가 지난 줄은 사라지고, 숨긴 줄은 나오지 않는다', () => {
    expect(at(14_500)).toEqual(['3초', '4초']);
    expect(at(4_500, { hidden: [3_000] })).toEqual(['1초', '2초', '4초']);
  });
});

describe('클립 위의 채팅', () => {
  const chats = { 1: chatLines([10, 11, 12, 13].map((s) => chat(s, `${s}초`))) };
  const memes = [{ id: 7, broadcastId: 1, startMs: 11_000, endMs: 14_000 }] as MemeCard[];
  const shown = (clips: Clip[]) =>
    chatShown({ clips }, memes, chats).map((s) => [
      s.startMs / 1_000,
      s.endMs / 1_000,
      s.texts.join(' '),
    ]);

  it('놓인 자리와 빠르기에 맞춰, 보이는 줄이 바뀔 때마다 나눈다', () => {
    const clips = [scene(1, 0, 2), scene(2, 10.5, 12.5, { speed: 2, chat: look })];
    expect(shown(clips)).toEqual([
      [2, 2.25, '10초'],
      [2.25, 2.75, '10초 11초'],
      [2.75, 3, '10초 11초 12초'],
    ]);
  });

  it('짤은 원래 방송의 채팅을 쓰고, 멈춘 화면에서는 채팅도 멈춘다', () => {
    expect(shown([meme(1, 7, 1.5, { chat: look })])).toEqual([
      [0, 1, '10초 11초'],
      [1, 1.5, '10초 11초 12초'],
    ]);
    expect(shown([scene(1, 0, 3, { still: 12_000, chat: look })])).toEqual([
      [0, 3, '10초 11초 12초'],
    ]);
    expect(shown([file(1, 3, 5, { chat: look })])).toEqual([]);
  });

  it('클립에서 언제 어떤 줄이 나오는지 늘어놓는다. 숨긴 줄도 알려준다', () => {
    const early = { ...look, earlyMs: 1_000, hidden: [12_000] };
    const [placed] = layOut([scene(1, 10, 12, { chat: early })]);
    expect(chatIn(placed!, memes, chats, early)).toEqual([
      // 시작할 때 이미 떠 있는 줄
      { atMs: 10_000, editMs: -1_000, text: '10초', isHidden: false },
      { atMs: 11_000, editMs: 0, text: '11초', isHidden: false },
      { atMs: 12_000, editMs: 1_000, text: '12초', isHidden: true },
    ]);
  });

  it('시작할 때 떠 있는 줄은 보이는 만큼만 센다. 숨긴 줄은 줄 수에 넣지 않는다', () => {
    const at = (clip: Clip, more: Partial<ChatLook>) =>
      chatIn(layOut([clip])[0]!, memes, chats, { ...look, ...more }).map(({ text }) => text);
    expect(at(scene(1, 12.5, 12.8), { rows: 2 })).toEqual(['11초', '12초']);
    expect(at(scene(1, 12.5, 12.8), { rows: 2, hidden: [11_000] })).toEqual([
      ...['10초', '11초', '12초'],
    ]);
    expect(at(scene(1, 0, 3, { still: 12_000 }), {})).toEqual(['10초', '11초', '12초']);
    expect(at(scene(1, 24.5, 26), {})).toEqual(['13초']);
  });

  it('오래된 줄이 사라지는 순간에도 나눈다', () => {
    expect(shown([scene(1, 22.5, 24.5, { chat: look })])).toEqual([
      [0, 0.5, '11초 12초 13초'],
      [0.5, 1.5, '12초 13초'],
      [1.5, 2, '13초'],
    ]);
  });
});

describe('채팅 띄우고 고치기', () => {
  const stage = sizeOf(CANVAS, 1_080);
  const on = board({ clips: [scene(1, 0, 5), scene(2, 10, 15), file(3, 4, 5)] });

  it('켜면 다른 클립에 맞춰 둔 모양을 따라간다. 가져온 파일에는 띄우지 않는다', () => {
    const first = showChat(on, [1], true);
    expect(first.clips[0]!.chat).toEqual(CHAT_LOOK);
    const styled = hideLine(styleChat(first, { size: 60 }), 5_000);
    const second = showChat(styled, [2, 3], true);
    expect(second.clips[1]!.chat).toEqual({ ...CHAT_LOOK, size: 60, hidden: [5_000] });
    expect(second.clips[2]).not.toHaveProperty('chat');
  });

  it('모양과 자리는 띄운 클립이 모두 같이 바뀌고, 끄면 그 클립에서만 사라진다', () => {
    const both = showChat(on, [1, 2], true);
    const small = styleChat(both, { rows: 2 });
    expect(small.clips.map((c) => c.chat?.rows)).toEqual([2, 2, undefined]);
    const off = showChat(small, [1], false);
    expect(off.clips[0]).toEqual(scene(1, 0, 5));
    expect(off.clips[1]!.chat?.rows).toBe(2);
  });

  it('네 귀퉁이에 놓으면 화면 밖으로 나가지 않는다', () => {
    const left = placeChat(CHAT_LOOK, stage, 'left', 'top');
    const right = placeChat(CHAT_LOOK, stage, 'right', 'bottom');
    expect(left.x + right.x).toBeCloseTo(1);
    expect(left.x).toBeGreaterThan(0.2);
    expect(left.y).toBeLessThan(right.y);
  });

  it('귀퉁이에 놓은 채로 키우거나 줄을 늘려도 그 귀퉁이에 붙어 있다', () => {
    const at = placeChat(CHAT_LOOK, stage, 'right', 'top');
    const big = { ...at, ...reshapeChat(at, { size: 64 }, stage) };
    expect(big).toEqual(placeChat({ ...at, size: 64 }, stage, 'right', 'top'));
    // 끌어서 옮긴 것은 가운데를 그대로 두고 키운다.
    const moved = { ...at, x: 0.5, y: 0.5 };
    expect(reshapeChat(moved, { rows: 7 }, stage)).toEqual({ rows: 7 });
  });

  it('한 줄을 숨기면 띄운 클립 모두에서 사라지고, 다시 누르면 보인다', () => {
    const shown = showChat(on, [1, 2], true);
    const hidden = hideLine(hideLine(shown, 3_000), 4_000);
    expect(hidden.clips.map((c) => c.chat?.hidden)).toEqual([
      ...[[3_000, 4_000], [3_000, 4_000], undefined],
    ]);
    expect(hideLine(hideLine(hidden, 3_000), 4_000)).toEqual(shown);
    expect(hideLine(on, 3_000)).toBe(on);
  });

  it('멈춘 화면에는 따라가고, 위에 얹으면 사라진다', () => {
    const shown = showChat(on, [1], true);
    expect(freeze(shown, 1, 2_000, 1_000).clips[1]).toMatchObject({
      still: 2_000,
      chat: CHAT_LOOK,
    });
    expect(liftClip(shown, 1, 0).over[0]).not.toHaveProperty('chat');
  });
});

it('영어 채팅은 한글의 두 배 길이까지 띄운다', () => {
  expect(kept(chat(1, 'ab'.repeat(30)), chat(2, 'ab'.repeat(31)))).toEqual([[1, 'ab'.repeat(30)]]);
});
