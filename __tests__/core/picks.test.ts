import { describe, expect, it } from 'vitest';
import type { EditBroadcast } from '@/core/api';
import type { Board } from '@/core/edit';
import type { FileMeme, MemeCard } from '@/core/meme';
import { linkByWords, type PickFrom } from '@/core/picks';
import type { ChatReason } from '@/core/types';
import { at, board, file, meme, scene } from '../support/board';
import { SEC } from '../support/chat';
import { fileMeme, media, memeCard } from '../support/shelf';

const word = (text: string, atS = 120, people = 34): ChatReason => ({
  ...{ reaction: 'word', word: text, people, usual: 1 },
  atMs: atS * SEC,
});
const laugh: ChatReason = { reaction: 'laugh', people: 50, usual: 3, atMs: 121 * SEC };

/** 두부의 오늘 방송. 고른 장면은 100초부터 140초까지다 */
const today = (...reasons: ChatReason[]): EditBroadcast => ({
  ...{ id: 1, title: '오늘 방송', channel: '두부', durationMs: 3_600 * SEC },
  scenes: [{ id: 7, startMs: 100 * SEC, endMs: 140 * SEC, reasons }],
});
const placed = board({ clips: [scene(1, 100, 140)] });

interface From {
  memes?: MemeCard[];
  fileMemes?: FileMeme[];
  broadcast?: EditBroadcast;
  on?: Board;
  from?: PickFrom;
}
const link = ({ memes = [], fileMemes = [], broadcast, on = placed, from }: From) =>
  linkByWords(on, { broadcasts: [broadcast ?? today(word('삼초만'))], memes, fileMemes }, from);
/** 첫 장면에 이은 짤의 이름 */
const picked = (what: From) => link(what)[0]!.picks.map((pick) => pick.meme.name);
/** 이름이 name인 짤을 word가 나온 장면에 잇는지 */
const links = (said: string, name: string) =>
  picked({ memes: [memeCard(1, { name })], broadcast: today(word(said)) }).length > 0;

describe('유행어가 같은 짤 잇기', () => {
  it('지난번에 같은 말이 쏟아진 짤을 잇는다', () => {
    const memes = [memeCard(1, { words: ['삼초만'] }), memeCard(2, { words: ['참지마'] })];
    expect(link({ memes, broadcast: today(laugh, word('삼초만')) })).toMatchObject([
      {
        broadcastId: 1,
        scene: { id: 7 },
        clipIds: [1],
        words: [{ word: '삼초만', people: 34 }],
        picks: [{ meme: { id: 1 }, word: '삼초만', why: 'chat' }],
      },
    ]);
  });

  it('후보에 유행어가 있어도, 고른 장면과 다른 때에 쏟아졌으면 잇지 않는다', () => {
    const memes = [memeCard(1, { words: ['삼초만'] })];
    expect(picked({ memes, broadcast: today(laugh, word('삼초만', 175)) })).toEqual([]);
  });

  it('늘여 쓰거나 띄어 쓰거나 부호를 붙여도 같은 말이다', () => {
    const memes = [memeCard(1, { words: ['크아악'] }), memeCard(2, { words: ['삼초 만!'] })];
    expect(picked({ memes })).toEqual(['짤 2']);
    expect(picked({ memes, broadcast: today(word('크아ㅏㅏ아악')) })).toEqual(['짤 1']);
  });

  it('이름이나 태그에 그 말이 있거나 짤에서 그 말을 했으면 잇는다. 채팅까지 같은 짤이 먼저다', () => {
    const memes = [
      memeCard(1, { said: '자 삼초만 버티면 됩니다' }),
      memeCard(2, { tags: ['삼초만'] }),
      memeCard(3, { name: '삼초만 버티기' }),
      memeCard(4, { words: ['삼초만'] }),
    ];
    const [{ picks }] = link({ memes }) as [ReturnType<typeof link>[number]];
    expect(picks.map(({ meme: { id }, why }) => [id, why])).toEqual([
      [4, 'chat'],
      [2, 'label'],
      [3, 'label'],
    ]);
    expect(link({ memes: memes.slice(0, 1) })[0]!.picks).toMatchObject([{ why: 'said' }]);
  });

  it('두 글자 말은 낱말이 똑같을 때만, 한 글자 말로는 잇지 않는다', () => {
    expect(links('가자', '이제 가자!')).toBe(true);
    expect(links('가자', '가자미 먹방')).toBe(false);
    expect(links('어', '어 이게 되네')).toBe(false);
    expect(
      picked({ memes: [memeCard(1, { words: ['어'] })], broadcast: today(word('어')) }),
    ).toEqual([]);
    // 짤에서 한 말은 길어서, 짧은 말은 우연히 들어 있기 쉽다.
    const said = [memeCard(1, { said: '이제 가자 얘들아' })];
    expect(picked({ memes: said, broadcast: today(word('가자')) })).toEqual([]);
  });

  it('위로하거나 사과하는 말로는 잇지 않는다', () => {
    for (const said of [
      '힘내세요',
      '쾌차하세요',
      '삼가 고인의 명복을',
      '죄송합니다',
      '건강이 최고',
    ]) {
      expect(links(said, said), said).toBe(false);
    }
    expect(links('사과나무', '사과나무')).toBe(true);
  });

  it('다른 방송인의 짤은 잇지 않는다', () => {
    const other = { channel: '새벽곰', words: ['삼초만'] };
    const files = [fileMeme(1, { name: '삼초만', channel: '새벽곰' })];
    expect(picked({ memes: [memeCard(1, other)], fileMemes: files })).toEqual([]);
  });

  it('파일로 넣은 이 방송인의 짤과 공용 밈도 잇는다', () => {
    const fileMemes = [
      fileMeme(1, { name: '삼초만 모음', channel: '두부' }),
      fileMeme(2, { name: '삼초만' }),
    ];
    expect(picked({ fileMemes })).toEqual(['삼초만 모음', '삼초만']);
  });

  it('장면마다 3개까지고, 공용 밈은 그 가운데 1개까지다. 이 방송인의 짤이 먼저다', () => {
    const memes = [1, 2, 3, 4].map((id) => memeCard(id, { words: ['삼초만'] }));
    const fileMemes = [1, 2].map((id) => fileMeme(id, { name: `삼초만 ${id}` }));
    expect(picked({ memes, fileMemes })).toEqual(['짤 1', '짤 2', '짤 3']);
    expect(picked({ memes: memes.slice(0, 1), fileMemes })).toEqual(['짤 1', '삼초만 1']);
    expect(picked({ fileMemes })).toEqual(['삼초만 1']);
  });

  it('이 방송인의 짤만, 또는 공용 밈만 고를 수 있다', () => {
    const memes = [memeCard(1, { words: ['삼초만'] })];
    const fileMemes = [fileMeme(1, { name: '삼초만' })];
    expect(picked({ memes, fileMemes, from: 'own' })).toEqual(['짤 1']);
    expect(picked({ memes, fileMemes, from: 'common' })).toEqual(['삼초만']);
  });

  it('파일이 없거나 편집본에 이미 놓은 짤은 뺀다', () => {
    const memes = [1, 2, 3].map((id) => memeCard(id, { words: ['삼초만'], missing: id === 1 }));
    const fileMemes = [
      fileMeme(1, { name: '삼초만', media: media(101, { missing: true }) }),
      fileMeme(2, { name: '삼초만 소리' }),
    ];
    const on = board({
      clips: [scene(1, 100, 140), meme(2, 2, 5)],
      sounds: [at(file(3, 102, 3), 0)],
    });
    expect(picked({ memes, fileMemes, on })).toEqual(['짤 3']);
  });

  it('놓은 장면에서 저장한 짤은 같은 화면이라 뺀다. 같은 방송의 다른 곳은 남긴다', () => {
    const memes = [
      memeCard(1, { broadcastId: 1, startMs: 110 * SEC, endMs: 120 * SEC, words: ['삼초만'] }),
      memeCard(2, { broadcastId: 1, startMs: 10 * SEC, endMs: 20 * SEC, words: ['삼초만'] }),
    ];
    expect(picked({ memes })).toEqual(['짤 2']);
  });

  it('이제 추천하지 말라고 한 짤은 뺀다', () => {
    const memes = [memeCard(1, { words: ['삼초만'], isMuted: true })];
    const fileMemes = [fileMeme(1, { name: '삼초만', isMuted: true })];
    expect(picked({ memes, fileMemes })).toEqual([]);
  });
});

describe('놓은 장면', () => {
  it('유행어가 나온 때를 편집본의 시각으로 알려준다. 그때를 잘라 냈으면 장면의 처음이다', () => {
    const atOf = (on: Board) => link({ on }).map(({ atMs }) => atMs / SEC);
    expect(atOf(placed)).toEqual([20]);
    const later = [file(1, 5, 10), scene(2, 100, 140, { speed: 2 })];
    expect(atOf(board({ clips: later }))).toEqual([20]);
    expect(atOf(board({ clips: [file(1, 5, 10), scene(2, 125, 140)] }))).toEqual([10]);
  });

  it('편집본에 놓인 차례대로, 나눠 놓은 장면은 한 번만 나온다', () => {
    const broadcast = today(word('삼초만'));
    broadcast.scenes.push({ id: 8, startMs: 500 * SEC, endMs: 520 * SEC, reasons: [laugh] });
    const on = board({ clips: [scene(1, 505, 510), scene(2, 100, 110), scene(3, 115, 140)] });
    expect(
      link({ broadcast, on }).map((one) => [one.scene.id, one.clipIds, one.words.length]),
    ).toEqual([
      [8, [1], 0],
      [7, [2, 3], 1],
    ]);
  });

  it('얹은 화면과 멈춘 화면은 장면으로 보지 않는다', () => {
    expect(link({ on: board({ over: [at(scene(1, 100, 140), 0)] }) })).toEqual([]);
    expect(link({ on: board({ clips: [scene(1, 100, 140, { still: 110 * SEC })] }) })).toEqual([]);
  });
});

describe('영어 유행어', () => {
  it('다른 낱말의 일부이면 잇지 않는다', () => {
    expect(links('ace', 'Ace!')).toBe(true);
    expect(links('ace', 'that ACE clip')).toBe(true);
    expect(links('ace', 'funny place')).toBe(false);
    expect(links('three seconds', 'Three Seconds later')).toBe(true);
  });

  it('위로하는 말이면 잇지 않는다', () => {
    expect(links('condolences', 'condolences')).toBe(false);
  });
});
