import { describe, expect, it } from 'vitest';
import {
  addEffects,
  addLaid,
  addText,
  boardMs,
  copyItems,
  cutSide,
  detachSound,
  edgesOf,
  freeze,
  keepCopied,
  keepMaterials,
  liftClip,
  moveItem,
  pasteItems,
  patchClips,
  patchEffects,
  patchTexts,
  placeOf,
  putClips,
  removeItems,
  settleClip,
  splitItems,
  trackOf,
  trimBy,
} from '@/core/board';
import { insertClips, isSameVideo, moveClip, type Board } from '@/core/edit';
import { FIRST_AREA, type EffectKind } from '@/core/effect';
import { layOut, lengthOf } from '@/core/timeline';
import { at, board, effect, file, meme, scene, text } from '../support/board';
import { SEC } from '../support/chat';

/** 0~10초 장면, 10~13초 짤, 13~53초 장면 */
const clips = [scene(1, 10, 20), meme(2, 7, 3), scene(3, 50, 90)];
const full = board({
  clips,
  texts: [text(11, 2, 5), text(12, 11, 12), text(13, 20, 25)],
  over: [at(meme(21, 8, 2), 3), at(meme(22, 8, 2), 10.5)],
  sounds: [at(file(31, 1, 60), 0), at(file(32, 2, 1), 11), at(file(33, 2, 1), 30)],
});
const texts = (b: Board) => b.texts.map((t) => [t.id, t.startMs / SEC, t.endMs / SEC]);
const laid = (list: { id: number; atMs: number }[]) => list.map((c) => [c.id, c.atMs / SEC]);
const ids = (list: { id: number }[]) => list.map((c) => c.id);
const places = (b: Board) => layOut(b.clips).map((p) => [p.clip.id, p.fromMs / SEC, p.toMs / SEC]);
const anywhere = () => ({ startMs: 0, endMs: 1_000 * SEC });

describe('위에 얹은 것은 아래 장면을 따라간다', () => {
  it('장면을 빼면 그 위의 글자와 화면도 빠지고, 뒤의 것은 당겨진다. 소리는 남는다', () => {
    const next = removeItems(full, [2]);
    expect(texts(next)).toEqual([
      [11, 2, 5],
      [13, 17, 22],
    ]);
    expect(laid(next.over)).toEqual([[21, 3]]);
    expect(laid(next.sounds)).toEqual([
      [31, 0],
      [32, 10],
      [33, 27],
    ]);
  });

  it('장면을 옮기면 같이 옮겨진다. 처음부터 깔린 음악은 그대로다', () => {
    const next = putClips(full, moveClip(clips, 3, 0));
    expect(texts(next)).toEqual([
      [11, 42, 45],
      [12, 51, 52],
      [13, 7, 12],
    ]);
    expect(laid(next.sounds)).toEqual([
      [31, 0],
      [32, 51],
      [33, 17],
    ]);
  });

  it('앞을 잘라 내면 잘린 만큼 줄고, 빨리 돌리면 같이 짧아진다', () => {
    expect(texts(trimBy(full, 1, 'start', 4 * SEC, anywhere))[0]).toEqual([11, 0, 1]);
    const fast = patchClips(full, [1], () => ({ speed: 2 }));
    expect(texts(fast)[0]).toEqual([11, 1, 2.5]);
    expect(texts(fast)[1]).toEqual([12, 6, 7]);
  });

  it('여러 장면에 걸친 글자는 가운데를 빼면 그만큼만 짧아진다', () => {
    const wide = board({ clips, texts: [text(11, 0, 53)] });
    expect(texts(removeItems(wide, [2]))).toEqual([[11, 0, 50]]);
  });

  it('나눠도 자리가 그대로이고, 나눈 뒤쪽을 빼면 그 위의 것만 빠진다', () => {
    const split = splitItems(full, [3], 22 * SEC);
    expect(texts(split)).toEqual(texts(full));
    const back = split.clips.at(-1)!.id;
    expect(texts(removeItems(split, [back]))).toEqual([
      [11, 2, 5],
      [12, 11, 12],
      [13, 20, 22],
    ]);
  });

  it('같은 장면을 하나 더 넣어도 글자는 원래 장면에 남는다', () => {
    const { id: _, ...copy } = clips[2]!;
    const next = putClips(full, insertClips(clips, 0, [copy]));
    expect(texts(next)[2]).toEqual([13, 60, 65]);
  });

  it('연결을 끄면 움직이지 않는다', () => {
    expect(texts(removeItems(full, [2], false))).toEqual(texts(full));
  });
});

describe('고른 것에 하는 일', () => {
  it('글자, 얹은 화면, 소리도 나누고 뺀다', () => {
    const split = splitItems(full, [11, 21, 31], 4 * SEC);
    expect(texts(split).filter(([, , end]) => end! <= 5)).toEqual([
      [11, 2, 4],
      [34, 4, 5],
    ]);
    expect(laid(split.over).slice(0, 2)).toEqual([
      [21, 3],
      [35, 4],
    ]);
    expect(split.over.map((c) => [c.startMs / SEC, c.endMs / SEC]).slice(0, 2)).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(laid(split.sounds).slice(0, 2)).toEqual([
      [31, 0],
      [36, 4],
    ]);
    expect(ids(removeItems(full, [11, 21]).texts)).toEqual([12, 13]);
    expect(ids(removeItems(full, [11, 21]).over)).toEqual([22]);
  });

  it('서서히 나타나고 사라지는 얹은 화면을 나누면 앞은 나타나기만, 뒤는 사라지기만 한다', () => {
    const slow = patchClips(full, [21], () => ({ appearMs: 500, vanishMs: 300 }));
    const [front, back] = splitItems(slow, [21], 4 * SEC).over;
    expect([front!.appearMs, front!.vanishMs]).toEqual([500, undefined]);
    expect([back!.appearMs, back!.vanishMs]).toEqual([undefined, 300]);
    const plain = patchClips(slow, [21], () => ({ appearMs: 0, vanishMs: 0 }));
    expect(plain.over[0]).toEqual(full.over[0]);
  });

  it('재생 위치의 왼쪽이나 오른쪽을 잘라 낸다', () => {
    expect(places(cutSide(full, [1], 'start', 4 * SEC))[0]).toEqual([1, 0, 6]);
    expect(places(cutSide(full, [1], 'end', 4 * SEC))[0]).toEqual([1, 0, 4]);
    expect(texts(cutSide(full, [11], 'start', 4 * SEC))[0]).toEqual([11, 4, 5]);
    expect(laid(cutSide(full, [21], 'start', 4 * SEC).over)[0]).toEqual([21, 4]);
    expect(cutSide(full, [11], 'start', 30 * SEC)).toBe(full);
  });

  it('양쪽 끝을 끌어 늘이고 줄인다. 앞을 줄여도 뒤는 제자리다', () => {
    const short = trimBy(full, 21, 'start', SEC, anywhere);
    expect(laid(short.over)[0]).toEqual([21, 4]);
    expect(lengthOf(short.over[0]!)).toBe(SEC);
    expect(texts(trimBy(full, 11, 'end', 3 * SEC, anywhere))[0]).toEqual([11, 2, 8]);
    // 0초보다 앞으로 가거나 0.2초보다 짧아질 수 없다.
    expect(texts(trimBy(full, 11, 'start', -9 * SEC, anywhere))[0]).toEqual([11, 0, 5]);
    expect(texts(trimBy(full, 11, 'end', -9 * SEC, anywhere))[0]).toEqual([11, 2, 2.2]);
    // 빨리 돌린 클립은 타임라인에서 1초가 원본의 2초다.
    const fast = patchClips(full, [1], () => ({ speed: 2 }));
    expect(trimBy(fast, 1, 'end', -SEC, anywhere).clips[0]!.endMs).toBe(18 * SEC);
  });

  it('쓸 수 있는 영상보다 길게 늘일 수 없다', () => {
    const limits = () => ({ startMs: 0, endMs: 3 * SEC });
    expect(trimBy(full, 21, 'end', 9 * SEC, limits).over[0]!.endMs).toBe(3 * SEC);
  });

  it('옮긴 자리에 놓인다. 0초보다 앞으로는 가지 않는다', () => {
    expect(texts(moveItem(full, 11, 30 * SEC))[0]).toEqual([11, 30, 33]);
    expect(laid(moveItem(full, 21, -SEC).over)[0]).toEqual([21, 0]);
    expect(moveItem(full, 11, 2 * SEC)).toBe(full);
  });

  it('복사해서 재생 위치에 붙인다. 이어진 화면은 그 클립 뒤에 들어간다', () => {
    const copied = copyItems(full, [11, 21]);
    const next = pasteItems(full, copied, 40 * SEC);
    expect(texts(next.board).at(-1)).toEqual([34, 40, 43]);
    expect(laid(next.board.over).at(-1)).toEqual([35, 41]);
    expect(next.added).toEqual([34, 35]);
    const again = pasteItems(full, copyItems(full, [2]), 5 * SEC);
    expect(ids(again.board.clips)).toEqual([1, 34, 2, 3]);
  });

  it('원래 값으로 되돌리면 적지 않은 것과 같다', () => {
    const fast = patchClips(full, [1], () => ({ speed: 2, volume: 0.5 }));
    const back = patchClips(fast, [1], () => ({ speed: 1, volume: 1 }));
    expect(back.clips[0]).toEqual(clips[0]);
    expect(isSameVideo(back, full)).toBe(true);
    expect(isSameVideo(fast, full)).toBe(false);
    expect(patchClips(full, [1], () => ({ speed: 1 }))).toBe(full);
  });

  it('글자를 여러 개 한꺼번에 고친다', () => {
    const next = patchTexts(full, [11, 13], () => ({ y: 0.2 }));
    expect(next.texts.map((t) => t.y)).toEqual([0.2, 0.8, 0.2]);
    expect(patchTexts(full, [11], () => ({ y: 0.8 }))).toBe(full);
  });
});

describe('클립으로 하는 일', () => {
  it('재생 위치의 화면을 멈춰 끼운다', () => {
    const next = freeze(full, 1, 4 * SEC, 2 * SEC);
    expect(places(next)).toEqual([
      [1, 0, 4],
      [35, 4, 6],
      [34, 6, 12],
      [2, 12, 15],
      [3, 15, 55],
    ]);
    expect(next.clips[1]!.still).toBe(14 * SEC);
    // 멈춘 화면 앞에 있던 글자는 그대로, 뒤의 것은 밀린다.
    expect(texts(next)[1]).toEqual([12, 13, 14]);
    // 맨 끝에서 멈추면 나누지 않고 뒤에 붙인다.
    expect(places(freeze(full, 1, 10 * SEC, 2 * SEC)).slice(0, 2)).toEqual([
      [1, 0, 10],
      [34, 10, 12],
    ]);
  });

  it('소리만 떼어 아래에 놓고, 원래 클립은 조용해진다', () => {
    const next = detachSound(
      patchClips(full, [1], () => ({
        volume: 0.5,
        bleeps: [{ startMs: 11 * SEC, endMs: 12 * SEC }],
      })),
      1,
    );
    expect(next.clips[0]!.volume).toBe(0);
    expect(next.sounds.at(-1)).toMatchObject({
      kind: 'scene',
      atMs: 0,
      startMs: 10 * SEC,
      volume: 0.5,
      bleeps: [{ startMs: 11 * SEC, endMs: 12 * SEC }],
    });
  });

  it('이어진 화면을 위로 올려 얹고, 다시 내려 끼운다', () => {
    const up = liftClip(full, 2, 20 * SEC);
    expect(ids(up.clips)).toEqual([1, 3]);
    expect(laid(up.over).at(-1)).toEqual([2, 20]);
    const down = settleClip(up, 2, 0);
    expect(ids(down.clips)).toEqual([2, 1, 3]);
    expect(down.over.some((c) => c.id === 2)).toBe(false);
    expect('atMs' in down.clips[0]!).toBe(false);
  });

  it('보관함에서 지운 짤과 뺀 파일은 어디에 놓았든 빠진다', () => {
    const next = keepMaterials(full, { memes: [{ id: 7 }], files: [{ id: 1 }] });
    expect(ids(next.clips)).toEqual([1, 2, 3]);
    expect(ids(next.over)).toEqual([]);
    expect(ids(next.sounds)).toEqual([31]);
    const all = { memes: [{ id: 7 }, { id: 8 }], files: [{ id: 1 }, { id: 2 }] };
    expect(keepMaterials(full, all)).toBe(full);
  });

  it('새로 얹는 것에 겹치지 않는 번호를 매긴다', () => {
    const { id: _, ...added } = meme(0, 7, 2);
    const over = addLaid(full, 'over', added, 6 * SEC);
    expect(over.over.at(-1)).toMatchObject({ id: 34, atMs: 6 * SEC });
    const { id: __, ...block } = text(0, 6, 9);
    expect(addText(full, [block]).texts.at(-1)!.id).toBe(34);
  });
});

describe('말하는 낱말', () => {
  const said = text(5, 1, 5, { text: '하나 둘 셋 넷', beats: [0, 1_000, 2_000, 3_000] });
  const on = board({ clips: [scene(1, 0, 10)], texts: [said] });

  it('클립을 빨리 돌리면 낱말의 때도 같이 당겨진다', () => {
    const fast = patchClips(on, [1], () => ({ speed: 2 }));
    expect(fast.texts[0]).toMatchObject({
      startMs: 500,
      endMs: 2_500,
      beats: [0, 500, 1_000, 1_500],
    });
  });

  it('클립의 앞을 자르면 잘린 낱말은 지나간 것이 된다', () => {
    const cut = trimBy(on, 1, 'start', 2_500, () => ({ startMs: 0, endMs: 10_000 }));
    expect(cut.texts[0]).toMatchObject({ startMs: 0, endMs: 2_500, beats: [0, 0, 500, 1_500] });
  });

  it('자막의 앞을 자르거나 늘려도 낱말은 제때 켜진다', () => {
    const cut = trimBy(on, 5, 'start', 1_500, () => ({ startMs: 0, endMs: 0 }));
    expect(cut.texts[0]).toMatchObject({ startMs: 2_500, beats: [0, 0, 500, 1_500] });
    const longer = trimBy(on, 5, 'start', -500, () => ({ startMs: 0, endMs: 0 }));
    expect(longer.texts[0]).toMatchObject({ startMs: 500, beats: [500, 1_500, 2_500, 3_500] });
  });
});

it('복사해 둔 뒤에 지운 짤과 파일은 붙이지 않는다', () => {
  const copied = copyItems(
    board({ clips: [scene(1, 0, 1), file(2, 7, 1), meme(3, 9, 1)] }),
    [1, 2, 3],
  );
  const kept = keepCopied(copied, { memes: [], files: [{ id: 7 }] });
  expect(pasteItems(board({}), kept, 0).board.clips.map((c) => c.kind)).toEqual(['scene', 'file']);
});

describe('장면 위에 씌운 효과', () => {
  const on = board({
    ...full,
    effects: [
      effect(41, 'blur', 2, 5),
      effect(42, 'mosaic', 11, 12),
      effect(43, 'fadeOut', 52, 53),
    ],
  });
  const effects = (b: Board) => b.effects.map((e) => [e.id, e.startMs / SEC, e.endMs / SEC]);

  it('글자처럼 아래 장면을 따라간다. 연결을 끄면 그대로 있다', () => {
    expect(effects(removeItems(on, [2]))).toEqual([
      [41, 2, 5],
      [43, 49, 50],
    ]);
    expect(effects(removeItems(on, [2], false))).toEqual(effects(on));
    expect(effects(patchClips(on, [1], () => ({ speed: 2 })))[0]).toEqual([41, 1, 2.5]);
  });

  it('옮기고, 끝을 끌고, 자르고, 뺀다', () => {
    expect([trackOf(on, 41), placeOf(on, 41)]).toMatchObject(['effects', { startMs: 2 * SEC }]);
    expect(effects(moveItem(on, 41, 30 * SEC))[0]).toEqual([41, 30, 33]);
    expect(effects(trimBy(on, 41, 'end', 3 * SEC, anywhere))[0]).toEqual([41, 2, 8]);
    expect(effects(trimBy(on, 41, 'start', 9 * SEC, anywhere))[0]).toEqual([41, 4.8, 5]);
    expect(effects(cutSide(on, [41], 'start', 4 * SEC))[0]).toEqual([41, 4, 5]);
    expect(ids(removeItems(on, [41, 43]).effects)).toEqual([42]);
    expect(edgesOf(on)).toEqual(expect.arrayContaining([11 * SEC, 52 * SEC]));
  });

  it('나누면 둘 다 같은 효과다. 서서히 바뀌는 것은 나누면 두 번 바뀌므로 나누지 않는다', () => {
    const split = splitItems(on, [41, 43], 4 * SEC);
    expect(effects(split).slice(0, 2)).toEqual([
      [41, 2, 4],
      [44, 4, 5],
    ]);
    expect(split.effects.map((e) => e.kind)).toEqual(['blur', 'blur', 'mosaic', 'fadeOut']);
    expect(splitItems(on, [43], 52.5 * SEC)).toBe(on);
  });

  it('다른 것과 함께 복사해 붙이면 사이가 그대로다', () => {
    const next = pasteItems(on, copyItems(on, [11, 42]), 30 * SEC);
    expect(texts(next.board).at(-1)).toEqual([44, 30, 33]);
    expect(effects(next.board).at(-1)).toEqual([45, 39, 40]);
    expect(next.added).toEqual([44, 45]);
  });

  it('정도를 고친다. 바뀐 것이 없으면 그대로다', () => {
    const next = patchEffects(on, [41, 42], () => ({ amount: 0.3 }));
    expect(next.effects.map((e) => e.amount)).toEqual([0.3, 0.3, 1]);
    expect(patchEffects(on, [41], () => ({ amount: 1 }))).toBe(on);
  });

  it('효과가 다르면 다른 영상이다. 효과가 없던 때에 뽑은 영상은 효과가 없는 것과 같다', () => {
    expect(isSameVideo(on, full)).toBe(false);
    const { effects: _, ...old } = full;
    expect(isSameVideo(old as Board, full)).toBe(true);
  });

  describe('씌울 자리', () => {
    const where = (...from: Parameters<typeof addEffects>) => {
      const next = addEffects(...from);
      const spans = next.ids.map((id) => placeOf(next.board, id)!);
      return spans.map((s) => [s.startMs / SEC, s.endMs / SEC]);
    };

    it('고른 것이 있으면 그 길이만큼이다. 붙어 있으면 하나로, 떨어져 있으면 따로 씌운다', () => {
      expect(where(full, 'blur', [2], 0)).toEqual([[10, 13]]);
      expect(where(full, 'blur', [2, 1], 0)).toEqual([[0, 13]]);
      expect(where(full, 'blur', [11, 13], 0)).toEqual([
        [2, 5],
        [20, 25],
      ]);
    });

    it('페이드아웃은 고른 것의 끝에, 페이드인과 번쩍은 처음에 들어간다', () => {
      expect(where(full, 'fadeOut', [1], 0)).toEqual([[9, 10]]);
      expect(where(full, 'fadeIn', [3], 0)).toEqual([[13, 14]]);
      expect(where(full, 'flash', [2], 0)).toEqual([[10, 10.4]]);
      const short = board({ clips: [scene(1, 0, 0.5)] });
      expect(where(short, 'fadeOut', [1], 0)).toEqual([[0, 0.5]]);
    });

    it('고른 것이 없으면 재생 위치부터 3초다. 페이드는 보고 있는 장면에 맞춘다', () => {
      expect(where(full, 'blur', [], 4 * SEC)).toEqual([[4, 7]]);
      expect(where(full, 'flash', [], 4 * SEC)).toEqual([[4, 4.4]]);
      expect(where(full, 'fadeOut', [], 4 * SEC)).toEqual([[9, 10]]);
      expect(where(full, 'fadeIn', [], 11 * SEC)).toEqual([[10, 11]]);
    });

    it('페이드나 번쩍을 고르고 다른 것을 누르면 그 짧은 동안이 아니라 아래 장면에 씌운다', () => {
      const faded = board({ ...full, effects: [effect(41, 'fadeOut', 12, 13)] });
      expect(where(faded, 'blur', [41], 0)).toEqual([[10, 13]]);
      expect(where(faded, 'fadeIn', [41], 0)).toEqual([[10, 11]]);
    });

    it('영상 밖으로 나가지 않는다', () => {
      expect(where(full, 'blur', [], boardMs(full))).toEqual([[50, 53]]);
      expect(where(full, 'fadeOut', [], boardMs(full))).toEqual([[52, 53]]);
      expect(where(full, 'blur', [31], 0)).toEqual([[0, 53]]);
      expect(where(board({ clips: [scene(1, 0, 1)] }), 'dim', [], 500)).toEqual([[0, 1]]);
      expect(where(board({}), 'blur', [], 0)).toEqual([]);
    });
  });

  it('씌우면 새 번호가 붙고 처음 정도로 시작한다. 같은 자리에 같은 효과를 두 번 씌우지 않는다', () => {
    const once = addEffects(full, 'fadeIn', [2], 0);
    expect(once.board.effects).toEqual([
      { id: 34, kind: 'fadeIn', startMs: 10 * SEC, endMs: 11 * SEC, amount: 1 },
    ]);
    expect(once.ids).toEqual([34]);
    const twice = addEffects(once.board, 'fadeIn', [2], 0);
    expect(twice.board).toBe(once.board);
    expect(twice.ids).toEqual([34]);
    expect(addEffects(once.board, 'mosaic', [2], 0).ids).toEqual([35]);
  });

  it('일부만 가린 곳에 한 번 더 씌우면 다른 곳을 하나 더 가린다', () => {
    const area = { x: 0, y: 0, width: 0.2, height: 0.2 };
    const hidden = board({ ...full, effects: [{ ...effect(41, 'mosaic', 10, 13), area }] });
    const next = addEffects(hidden, 'mosaic', [2], 0);
    expect(next.ids).toEqual([42]);
    expect(next.board.effects[0]!.area).toEqual(area);
    const [second, third] = [next, addEffects(next.board, 'mosaic', [2], 0)].map(
      (made) => made.board.effects.at(-1)!.area,
    );
    expect(second).toMatchObject({ width: FIRST_AREA.width, height: FIRST_AREA.height });
    expect(third).toMatchObject({ width: FIRST_AREA.width, height: FIRST_AREA.height });
    expect(third).not.toEqual(second);
  });

  it('뒤에 까는 효과는 얹은 화면을 그대로 둔다. 얹은 화면을 골라 씌우면 함께 씌운다', () => {
    const spares = (kind: EffectKind, picked: number[]) =>
      addEffects(full, kind, picked, 0).board.effects.map((e) => e.sparesOver);
    for (const kind of ['blur', 'mosaic', 'mono', 'dim'] as const) {
      expect(spares(kind, [2])).toEqual([true]);
      expect(spares(kind, [])).toEqual([true]);
      expect(spares(kind, [22])).toEqual([undefined]);
    }
    for (const kind of ['fadeOut', 'fadeIn', 'flash', 'edges', 'lines'] as const)
      expect(spares(kind, [2])).toEqual([undefined]);
  });
});
