import { describe, expect, it } from 'vitest';
import {
  fileNameFor,
  parseTags,
  saidParts,
  searchMemes,
  shelvesOf,
  tagsFor,
  type MemeCard,
} from '@/core/meme';
import { fileMeme, media, memeCard } from '../support/shelf';

describe('태그', () => {
  it('쉼표나 #으로 나누고, 빈 것과 겹치는 것은 뺀다', () => {
    expect(parseTags('웃김, 한타 대승 ,, 웃김')).toEqual(['웃김', '한타 대승']);
    expect(parseTags('#웃김 #표정')).toEqual(['웃김', '표정']);
    expect(parseTags('  ')).toEqual([]);
  });

  it('반응의 뜻을 처음 태그로 쓴다. 이모티콘은 뜻을 몰라서 뺀다', () => {
    const reason = { people: 10, usual: 0, atMs: 0 };
    expect(
      tagsFor([
        { ...reason, reaction: 'emote' },
        { ...reason, reaction: 'laugh' },
        { ...reason, reaction: 'wow' },
      ]),
    ).toEqual(['웃김', '감탄']);
  });

  it('목소리로 찾은 장면은 왜 크게 말했는지 몰라서 태그를 넣어 두지 않는다', () => {
    expect(tagsFor([{ reaction: 'voice', louderDb: 9, atMs: 0 }])).toEqual([]);
  });
});

describe('짤 파일 이름', () => {
  const none = () => false;

  it('이름을 그대로 쓴다', () => {
    expect(fileNameFor('이걸 이긴다고?!', none)).toBe('이걸 이긴다고?!.mp4');
  });

  it('파일 이름에 쓸 수 없는 글자는 바꾼다', () => {
    expect(fileNameFor('4:53:30 1/2 ', none)).toBe('4-53-30 1-2.mp4');
    expect(fileNameFor('..\u0000숨김', none)).toBe('숨김.mp4');
    expect(fileNameFor('///', none)).toBe('---.mp4');
    expect(fileNameFor('...', none)).toBe('짤.mp4');
  });

  it('너무 긴 이름은 자른다', () => {
    const name = fileNameFor('가'.repeat(300), none);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name.endsWith('.mp4')).toBe(true);
  });

  it('같은 이름이 있으면 번호를 붙인다', () => {
    const taken = ['한타.mp4', '한타 2.mp4'];
    expect(fileNameFor('한타', (file) => taken.includes(file))).toBe('한타 3.mp4');
  });
});

describe('짤 찾기', () => {
  const meme = (id: number, name: string, tags: string[], title = '젤리컵') =>
    ({ id, name, tags, title, channel: '새벽곰' }) as MemeCard;
  const memes = [meme(1, '이걸 이긴다고', ['감탄']), meme(2, '표정', ['웃김'], '솔로랭크')];
  const found = (query: string) => searchMemes(memes, query).map((m) => m.id);

  it('이름, 태그, 방송 제목, 채널에서 찾는다', () => {
    expect(found('이긴')).toEqual([1]);
    expect(found('웃김')).toEqual([2]);
    expect(found('솔로')).toEqual([2]);
    expect(found('새벽곰')).toEqual([1, 2]);
  });

  it('여러 낱말을 쓰면 모두 들어 있는 것만 찾는다', () => {
    expect(found('새벽곰 감탄')).toEqual([1]);
    expect(found('웃김 감탄')).toEqual([]);
  });

  it('비어 있으면 모두 보여준다', () => {
    expect(found('  ')).toEqual([1, 2]);
  });

  it('#을 붙여 찾아도 되고, 대문자와 소문자를 가리지 않는다', () => {
    expect(found('#웃김')).toEqual([2]);
    expect(searchMemes([meme(3, 'GG', [])], 'gg')).toHaveLength(1);
  });

  it('띄어쓰기와 문장 부호를 가리지 않는다', () => {
    expect(found('이걸이긴다고?!')).toEqual([1]);
    expect(found('이긴다고 ?!')).toEqual([1]);
  });

  it('이모지나 문장 부호로만 된 태그는 적은 그대로 찾는다', () => {
    const cards = [meme(3, '표정', ['😂']), meme(4, '한타', ['???']), meme(5, '웃음', ['^_^'])];
    const tagged = (tag: string) => searchMemes(cards, tag).map((m) => m.id);
    expect(tagged('😂')).toEqual([3]);
    expect(tagged('#???')).toEqual([4]);
    expect(tagged('^_^')).toEqual([5]);
  });

  it('무슨 일이었는지, 언제 쓰나, 종류에 적은 말로도 찾는다', () => {
    const cards = [
      memeCard(3, { line: '한 번도 안 죽겠다고 장담함', when: '바로 죽었을 때', kind: 'boast' }),
      memeCard(4, { line: '한숨을 쉼', when: '말이 안 통할 때', kind: 'reaction' }),
    ];
    const noted = (query: string) => searchMemes(cards, query).map((m) => m.id);
    expect(noted('장담')).toEqual([3]);
    expect(noted('안 통할때')).toEqual([4]);
    expect(noted('큰소리')).toEqual([3]);
    expect(noted('리액션 한숨')).toEqual([4]);
  });

  it('파일로 넣은 짤은 파일 이름으로도 찾는다. 공용 밈은 ‘공용 밈’으로 찾는다', () => {
    const cards = [
      fileMeme(3, { name: '관짝춤', media: media(103, { name: 'coffin dance.mp4' }) }),
      fileMeme(4, { name: '한숨', channel: '두부' }),
    ];
    const noted = (query: string) => searchMemes(cards, query).map((m) => m.id);
    expect(noted('coffin')).toEqual([3]);
    expect(noted('두부')).toEqual([4]);
    expect(noted('공용 밈')).toEqual([3]);
  });

  describe('한 말로 찾기', () => {
    const spoken = [
      { ...meme(3, '한타', ['감탄']), said: '아니 이걸, 이긴다고? GG' },
      { ...meme(4, '표정', ['웃김']), said: '밥 먹고 올게요' },
      meme(5, '받아쓴 글이 없는 짤', []),
    ];
    const heard = (query: string) => searchMemes(spoken, query).map((m) => m.id);

    it('짤에서 방송인이 한 말로 찾는다. 띄어쓰기와 문장 부호는 보지 않는다', () => {
      expect(heard('이걸 이긴다고')).toEqual([3]);
      expect(heard('이걸이긴다고!')).toEqual([3]);
      expect(heard('gg')).toEqual([3]);
      expect(heard('올게')).toEqual([4]);
      expect(heard('진다고')).toEqual([]);
    });

    it('낱말이 이름, 태그, 말에 나뉘어 있어도 찾는다', () => {
      expect(heard('한타 이긴')).toEqual([3]);
      expect(heard('이긴 웃김')).toEqual([]);
    });

    it('자음과 모음이 나뉜 글자로 적어도 찾는다', () => {
      expect(heard('이긴다고'.normalize('NFD'))).toEqual([3]);
    });

    it('이름의 끝과 말의 처음을 이어서 읽지 않는다', () => {
      expect(heard('한타아니')).toEqual([]);
    });

    it('문장 부호만 적으면 말에서는 찾지 않는다', () => {
      expect(heard('?')).toEqual([]);
    });
  });
});

describe('보관함의 칸', () => {
  const day = (n: number) => `2024-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
  const shown = (first?: string) =>
    shelvesOf(
      [
        memeCard(1, { channel: '두부', createdAt: day(1) }),
        memeCard(2, { channel: '새벽곰', createdAt: day(3) }),
        memeCard(3, { channel: '두부', createdAt: day(5) }),
      ],
      [
        fileMeme(1, { createdAt: day(2) }),
        fileMeme(2, { channel: '두부', createdAt: day(4) }),
        fileMeme(3, { createdAt: day(6) }),
      ],
      first,
    ).map(({ channel, memes }) => [
      channel,
      memes.map((m) => ('media' in m ? `파일 ${m.id}` : `짤 ${m.id}`)),
    ]);

  it('방송인마다 한 칸이고, 맨 아래가 공용 밈이다. 칸마다 최근에 넣은 것부터다', () => {
    expect(shown()).toEqual([
      ['두부', ['짤 3', '파일 2', '짤 1']],
      ['새벽곰', ['짤 2']],
      [null, ['파일 3', '파일 1']],
    ]);
  });

  it('편집하던 방송인을 맨 위에 둔다. 아직 짤이 없어도 칸은 있다', () => {
    expect(shown('새벽곰').map(([channel]) => channel)).toEqual(['새벽곰', '두부', null]);
    expect(shown('순두부')[0]).toEqual(['순두부', []]);
  });

  it('아무것도 없어도 공용 밈 칸은 있다', () => {
    expect(shelvesOf([], [])).toEqual([{ channel: null, memes: [] }]);
  });
});

describe('짤에서 한 말 보여주기', () => {
  const said = '안녕하세요 오늘은 어려운 판인데 이걸, 이긴다고? 와 진짜 이긴다고 GG';
  /** 찾은 말은 [ ]로 묶는다 */
  const shown = (query: string, text = said) =>
    saidParts(text, query)
      .map(({ text: part, isMatch }) => (isMatch ? `[${part}]` : part))
      .join('');

  it('찾지 않거나 말에 없는 것을 찾으면 처음부터 그대로다', () => {
    expect(shown('')).toBe(said);
    expect(shown('?!')).toBe(said);
    expect(shown('웃김')).toBe(said);
  });

  it('찾은 말을 모두 가려내고, 처음 찾은 곳의 바로 앞부터 보여준다', () => {
    expect(shown('이긴')).toBe('…이걸, [이긴]다고? 와 진짜 [이긴]다고 GG');
    expect(shown('gg')).toBe('…이긴다고 [GG]');
  });

  it('띄어쓰기와 문장 부호를 건너 이어진 말은 한 곳으로 묶는다', () => {
    const joined = '…판인데 [이걸, 이긴다고]? 와 진짜 [이긴다고] GG';
    expect(shown('이걸 이긴다고')).toBe(joined);
    expect(shown('이걸이긴다고')).toBe('…판인데 [이걸, 이긴다고]? 와 진짜 이긴다고 GG');
  });

  it('찾은 말이 앞에 있으면 자르지 않는다', () => {
    expect(shown('안녕')).toBe(`[안녕]${said.slice(2)}`);
    expect(shown('이긴', '이걸 이긴다고')).toBe('이걸 [이긴]다고');
  });

  it('바로 앞 낱말이 길면 뒷부분만 남긴다', () => {
    expect(shown('끝', `${'가나다라'.repeat(10)} 끝`)).toMatch(/^…[가나다라]{1,8} \[끝\]$/);
  });
});
