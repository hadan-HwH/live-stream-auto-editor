import { describe, expect, it } from 'vitest';
import {
  applyUpdate,
  candidateAt,
  findSpeech,
  heardSpan,
  indexLines,
  measuredPieces,
  ownWords,
  pieceCount,
  piecesOver,
  progressOf,
  saidFor,
  saidIn,
  sceneFrom,
  toLines,
  toText,
  wordsInReplay,
  type Word,
} from '@/core/transcript';
import type { Candidate, JudgedCandidate } from '@/core/types';
import { MIN, SEC } from '../support/chat';

const word = (text: string, startMs: number, endMs = startMs + 400): Word => ({
  text,
  startMs,
  endMs,
});
/** 0.5초마다 한 낱말씩, 쉬지 않고 한 말 */
const speech = (text: string, startMs = 0) =>
  text.split(' ').map((each, i) => word(each, startMs + i * 500));
const textOf = (lines: { text: string }[]) => lines.map((line) => line.text);
/** 파일의 그 시각에 한 말이 조각의 늦춘 소리에서 들린 것 */
const heardIn = (piece: number, text: string, startMs: number, endMs: number) => {
  const from = heardSpan(piece, 60 * MIN).startMs;
  return word(text, (startMs - from) / 0.8, (endMs - from) / 0.8);
};

describe('조각 나누기', () => {
  it('파일을 5분씩 나눈다. 마지막 조각은 남은 만큼이다', () => {
    expect([1, 5 * MIN, 5 * MIN + 1, 334 * MIN].map(pieceCount)).toEqual([1, 1, 2, 67]);
  });

  it('조각마다 앞뒤로 10초를 더 들려준다. 파일 밖은 들려주지 않는다', () => {
    const heard = (piece: number) => heardSpan(piece, 12 * MIN);
    expect(heard(0)).toEqual({ startMs: 0, endMs: 5 * MIN + 10 * SEC });
    expect(heard(1)).toEqual({ startMs: 5 * MIN - 10 * SEC, endMs: 10 * MIN + 10 * SEC });
    expect(heard(2)).toEqual({ startMs: 10 * MIN - 10 * SEC, endMs: 12 * MIN });
  });

  const pieces = (count: number) =>
    Array.from({ length: count }, (_, piece) => ({ piece, words: [] }));

  it('방송의 어디까지 받아썼는지 안다', () => {
    const progress = (count: number) =>
      progressOf(pieces(count), { offsetMs: 0, durationMs: 12 * MIN }, 12 * MIN);
    const endMs = 12 * MIN;
    expect(progress(0)).toEqual({ untilMs: 0, endMs, percent: 0, isDone: false });
    expect(progress(2)).toEqual({ untilMs: 10 * MIN, endMs, percent: 66, isDone: false });
    expect(progress(3)).toEqual({ untilMs: 12 * MIN, endMs, percent: 100, isDone: true });
  });

  it('시작을 맞춘 만큼 옮기고, 방송 밖의 시각은 알리지 않는다', () => {
    // 30분짜리 방송보다 7분 먼저 시작해 5분 늦게 끝낸 녹화
    const until = (count: number) => {
      const { untilMs, endMs } = progressOf(
        pieces(count),
        { offsetMs: 7 * MIN, durationMs: 42 * MIN },
        30 * MIN,
      );
      return [untilMs, endMs];
    };
    expect(until(1)).toEqual([0, 30 * MIN]);
    expect(until(2)).toEqual([3 * MIN, 30 * MIN]);
    expect(until(9)).toEqual([30 * MIN, 30 * MIN]);
  });
});

describe('받아쓴 소식 더하기', () => {
  const piece = (no: number) => ({ piece: no, words: [word('안녕', no * 5 * MIN)] });
  const now = { pieces: [piece(0)], isRunning: true };

  it('막 받아쓴 조각을 뒤에 더하고, 멈추거나 실패한 것을 옮긴다', () => {
    const added = applyUpdate(now, { broadcastId: 1, isRunning: true, added: piece(1) });
    expect(added).toEqual({ pieces: [piece(0), piece(1)], isRunning: true });
    const failed = applyUpdate(added, { broadcastId: 1, isRunning: false, problem: 'failed' });
    expect(failed).toEqual({ ...added, isRunning: false, problem: 'failed' });
    expect(applyUpdate(failed, { broadcastId: 1, isRunning: true }).problem).toBeUndefined();
  });

  // 방송을 연 답에 이미 들어 있는 조각의 소식이 답보다 늦게 올 때가 있다. 4,000번에 4번 그랬다.
  it('같은 조각이 또 와도 한 번만 넣는다', () => {
    const update = { broadcastId: 1, isRunning: true, added: piece(1) };
    const added = applyUpdate(now, update);
    expect(applyUpdate(added, update)).toEqual(added);
  });

  it('이미 있는 조각을 다시 받아썼으면 그 조각만 바꾼다', () => {
    const all = { ...now, pieces: [piece(0), piece(1), piece(2)] };
    const again = { piece: 1, words: [word('다시', 6 * MIN)] };
    const { pieces } = applyUpdate(all, { broadcastId: 1, isRunning: true, added: again });
    expect(pieces).toEqual([piece(0), again, piece(2)]);
  });

  it('시작할 때 알려준 조각으로 바꾼다. 다른 녹화본을 연결했으면 비어 있다', () => {
    const started = applyUpdate(now, { broadcastId: 1, isRunning: true, pieces: [] });
    expect(started.pieces).toEqual([]);
  });
});

describe('제 조각의 낱말만 남기기', () => {
  it('0.8배로 늦춘 소리의 시각을 파일의 시각으로 바꾼다. 정수 밀리초다', () => {
    expect(ownWords([word('안녕', 333, 1_000)], 0)).toEqual([word('안녕', 266, 800)]);
    // 두 번째 조각은 4분 50초부터 들려준다.
    expect(ownWords([word('안녕', 100 * SEC, 101 * SEC)], 1)).toEqual([
      word('안녕', 370 * SEC, 370 * SEC + 800),
    ]);
  });

  it('잰 말소리의 크기는 낱말에 그대로 남는다', () => {
    const heard = [{ ...word('안녕', 0, 1_000), loudDb: -21.5 }, word('여러분', 2_000, 3_000)];
    const words = ownWords(heard, 0);
    expect(words).toEqual([
      { ...word('안녕', 0, 800), loudDb: -21.5 },
      word('여러분', 1_600, 2_400),
    ]);
    const [first] = wordsInReplay([{ piece: 0, words }], { offsetMs: -1_000 }, 60 * MIN);
    expect(first).toEqual({ ...word('안녕', 1_000, 1_800), loudDb: -21.5 });
  });

  it('조각의 끝에 걸친 낱말은 가운데가 들어올 때만 남긴다', () => {
    const own = (startMs: number, endMs: number) =>
      textOf(ownWords([heardIn(0, '걸친말', startMs, endMs)], 0));
    expect(own(5 * MIN - 600, 5 * MIN + 200)).toEqual(['걸친말']);
    expect(own(5 * MIN - 200, 5 * MIN + 600)).toEqual([]);
    expect(own(5 * MIN - 400, 5 * MIN + 400)).toEqual([]);
  });

  // 같은 낱말도 조각마다 조금 다른 때에 들린다. 가운데만 보고 가르면 두 번 나오거나 빠진다.
  it('뒤 조각은 앞 조각의 마지막 낱말이 끝난 다음부터 잇는다', () => {
    const last = word('조금', 5 * MIN - 200, 5 * MIN + 100);
    const heard = [
      heardIn(1, '이번에는', 5 * MIN - 900, 5 * MIN - 200),
      heardIn(1, '조금', 5 * MIN - 100, 5 * MIN + 200),
      heardIn(1, '더', 5 * MIN + 200, 5 * MIN + 400),
    ];
    expect(textOf(ownWords(heard, 1, last))).toEqual(['더']);
  });

  it('앞 조각에서 경계 너머로 들려 빠진 낱말을 뒤 조각이 챙긴다', () => {
    const last = word('이번에는', 5 * MIN - 900, 5 * MIN - 200);
    const heard = [
      heardIn(1, '이번에는', 5 * MIN - 950, 5 * MIN - 250),
      heardIn(1, '조금', 5 * MIN - 190, 5 * MIN + 90),
    ];
    expect(textOf(ownWords(heard, 1, last))).toEqual(['조금']);
  });

  it('앞 조각에 말이 없었어도 경계에서 0.5초 넘게 앞의 낱말은 남기지 않는다', () => {
    const heard = [
      heardIn(1, '먼말', 5 * MIN - 2_000, 5 * MIN - 1_500),
      heardIn(1, '가까운말', 5 * MIN - 600, 5 * MIN - 200),
    ];
    expect(textOf(ownWords(heard, 1))).toEqual(['가까운말']);
  });

  it('앞 조각의 마지막 낱말이 터무니없이 길어도 뒤 조각의 말을 잃지 않는다', () => {
    const last = word('음', 4 * MIN + 40 * SEC, 5 * MIN + 15 * SEC);
    expect(textOf(ownWords([heardIn(1, '안녕', 5 * MIN + 700, 5 * MIN + 900)], 1, last))).toEqual([
      '안녕',
    ]);
  });
});

describe('말소리의 크기까지 잰 조각', () => {
  const measured = { ...word('안녕', 0), loudDb: -20 };
  const piece = (no: number, words: Word[]) => ({ piece: no, words });

  it('크기가 없는 낱말이 있는 조각 앞까지다. 말이 없는 조각은 잴 것이 없다', () => {
    const pieces = [piece(0, [measured]), piece(1, []), piece(2, [measured, word('옛말', 500)])];
    expect(measuredPieces([...pieces, piece(3, [measured])])).toEqual(pieces.slice(0, 2));
    expect(measuredPieces(pieces.slice(0, 2))).toEqual(pieces.slice(0, 2));
    expect(measuredPieces([])).toEqual([]);
  });
});

describe('방송의 시각으로 바꾸기', () => {
  const pieces = [
    { piece: 0, words: [word('하나', 1 * SEC), word('둘', 10 * SEC)] },
    { piece: 1, words: [word('셋', 5 * MIN + 20 * SEC)] },
  ];
  const startsOf = (words: Word[]) => words.map(({ text, startMs }) => [text, startMs]);

  it('시작을 맞춘 만큼 옮긴다', () => {
    const words = wordsInReplay(pieces, { offsetMs: -30 * MIN }, 60 * MIN);
    expect(startsOf(words)).toEqual([
      ['하나', 30 * MIN + 1 * SEC],
      ['둘', 30 * MIN + 10 * SEC],
      ['셋', 35 * MIN + 20 * SEC],
    ]);
    expect(words[0]!.endMs).toBe(30 * MIN + 1 * SEC + 400);
  });

  it('방송이 시작하기 전과 끝난 뒤에 한 말은 뺀다', () => {
    const words = wordsInReplay(pieces, { offsetMs: 10 * SEC }, 5 * MIN + 10 * SEC);
    expect(startsOf(words)).toEqual([['둘', 0]]);
  });
});

describe('줄 나누기', () => {
  it('1초 넘게 쉬면 줄을 바꾼다', () => {
    const words = [word('가', 0, 500), word('나', 1_500, 2_000), word('다', 3_001, 3_400)];
    expect(toLines(words)).toEqual([
      { text: '가 나', startMs: 0, endMs: 2_000 },
      { text: '다', startMs: 3_001, endMs: 3_400 },
    ]);
  });

  it('45자가 넘으면 줄을 바꾼다. 띄어쓰기도 센다', () => {
    const nine = '아홉글자짜리낱말임';
    // 9자 네 낱말과 빈칸 넷에 다섯 자를 더하면 45자다.
    expect(textOf(toLines(speech(`${nine} ${nine} ${nine} ${nine} 다섯글자임 끝`)))).toEqual([
      `${nine} ${nine} ${nine} ${nine} 다섯글자임`,
      '끝',
    ]);
  });

  it('45자보다 긴 낱말도 한 줄이다', () => {
    const long = '하'.repeat(60);
    expect(textOf(toLines(speech(`가 ${long} 나`)))).toEqual(['가', long, '나']);
  });

  it('말이 없으면 줄도 없다', () => {
    expect(toLines([])).toEqual([]);
  });
});

describe('말로 찾기', () => {
  const lines = toLines([
    ...speech('안녕하세요 자기 소개부터 할게요'),
    ...speech('그 게임 FPS 아니고 진짜 재밌어 진짜', 10 * SEC),
    ...speech('이건 자기소', 20 * SEC),
    ...speech('개 아니잖아', 30 * SEC),
  ]);
  const find = (typed: string) => findSpeech(indexLines(lines), typed);
  /** 찾은 말은 [ ]로 묶는다 */
  const shown = (typed: string) =>
    find(typed)?.rows.map(({ parts }) =>
      parts.map(({ text, isMatch }) => (isMatch ? `[${text}]` : text)).join(''),
    );

  it('그 말을 한 줄만 남기고, 찾은 곳을 가려낸다', () => {
    expect(find('안녕')?.rows).toEqual([
      {
        line: 0,
        parts: [
          { text: '안녕', isMatch: true },
          { text: '하세요 자기 소개부터 할게요', isMatch: false },
        ],
      },
    ]);
  });

  it('띄어쓰기, 문장 부호, 대문자와 소문자를 가리지 않는다', () => {
    expect(shown('게임fps')).toEqual(['그 [게임 FPS] 아니고 진짜 재밌어 진짜']);
    expect(shown(' 할게요! ')).toEqual(['안녕하세요 자기 소개부터 [할게요]']);
  });

  it('두 줄에 걸친 말도 찾고 한 곳으로 센다', () => {
    expect(shown('자기소개')).toEqual([
      '안녕하세요 [자기 소개]부터 할게요',
      '이건 [자기소]',
      '[개] 아니잖아',
    ]);
    expect(find('자기소개')?.count).toBe(2);
  });

  it('한 줄에서 여러 번 말해도 한 곳이다', () => {
    expect(shown('진짜')).toEqual(['그 게임 FPS 아니고 [진짜] 재밌어 [진짜]']);
    expect(find('진짜')?.count).toBe(1);
  });

  it('자음과 모음이 나뉜 글자로 적어도 찾는다', () => {
    expect(find('안녕'.normalize('NFD'))?.count).toBe(1);
  });

  it('없는 말이면 0곳이다. 글자를 적지 않았으면 찾지 않는다', () => {
    expect(find('고래')).toEqual({ rows: [], count: 0 });
    expect(find('  ?! ')).toBeUndefined();
  });

  it('앞의 200곳만 보여주고, 몇 곳인지는 끝까지 센다', () => {
    const many = toLines(Array.from({ length: 312 }, (_, i) => word('진짜', i * 10 * SEC)));
    const { rows, count } = findSpeech(indexLines(many), '진짜')!;
    expect(count).toBe(312);
    expect(rows.map((row) => row.line)).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });
});

describe('그때 한 말', () => {
  const words = [
    word('앞', 5 * SEC - 1),
    word('처음', 5 * SEC),
    word('가운데', 20 * SEC),
    word('끝', 25 * SEC - 1),
    word('뒤', 25 * SEC),
    word('장면끝', 30 * SEC - 1),
    word('장면뒤', 30 * SEC),
  ];

  it('반응이 튀기 15초 전부터 5초 뒤까지 한 말이다', () => {
    const at = (peakMs: number): Candidate => ({
      startMs: peakMs - 20 * SEC,
      endMs: peakMs + 20 * SEC,
      peakMs,
      reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: peakMs }],
    });
    expect(saidFor(words, at(20 * SEC))).toBe('처음 가운데 끝');
    expect(saidFor(words, at(60 * SEC))).toBe('');
  });

  it('말로 찾은 장면이면 찾은 말부터 장면이 끝날 때까지다', () => {
    const scene = sceneFrom(20 * SEC, { startMs: 0, endMs: 60 * MIN });
    expect(saidFor(words, scene)).toBe('가운데 끝 뒤 장면끝');
  });
});

describe('구간에서 한 말', () => {
  it('구간에 걸친 조각만 고른다', () => {
    const over = (startMs: number, endMs: number) => piecesOver({ startMs, endMs });
    expect(over(0, 2 * MIN)).toEqual({ first: 0, last: 0 });
    expect(over(4 * MIN, 11 * MIN)).toEqual({ first: 0, last: 2 });
    expect(over(6 * MIN, 9 * MIN)).toEqual({ first: 1, last: 1 });
  });

  it('조각이 끊기는 곳에서 한 말은 앞뒤 어느 조각에나 있을 수 있어서 둘 다 고른다', () => {
    // 앞 조각이 못 들은 낱말을 뒤 조각이 챙겼다.
    const words = ownWords([heardIn(1, '조금', 5 * MIN - 190, 5 * MIN + 90)], 1);
    const before = { startMs: 4 * MIN, endMs: 5 * MIN };
    expect(piecesOver(before)).toEqual({ first: 0, last: 1 });
    expect(saidIn([{ piece: 1, words }], before)).toBe('조금');
    expect(piecesOver({ startMs: 5 * MIN, endMs: 6 * MIN })).toEqual({ first: 0, last: 1 });
  });

  it('시작을 맞춘 뒤 구간이 파일보다 앞이 되면 고를 조각이 없다', () => {
    const { first, last } = piecesOver({ startMs: -2 * MIN, endMs: -1 * MIN });
    expect(last).toBeLessThan(first);
  });

  it('구간에서 들리는 말만 잇는다. 끝에 걸친 낱말은 절반 넘게 들어올 때만 넣는다', () => {
    const pieces = [
      { piece: 0, words: [word('앞', 9 * SEC), word('가운데', 12 * SEC)] },
      { piece: 1, words: [word('걸친말', 19_500, 20_300), word('걸친뒤', 19_600, 20_400)] },
    ];
    expect(saidIn(pieces, { startMs: 10 * SEC, endMs: 20 * SEC })).toBe('가운데 걸친말');
    expect(saidIn(pieces, { startMs: 30 * SEC, endMs: 40 * SEC })).toBe('');
  });

  // 말이 시작하는 곳에 딱 맞춰 자르는 짤이 많다. 10초에 말을 시작한 소리를 진짜 yap으로 받아쓴 값이다.
  it('조용하다가 처음 한 말은 실제보다 일찍 적혀 있어도 빠지지 않는다', () => {
    const words = [
      word('아니', 8_928, 10_176),
      word('이걸', 10_176, 10_512),
      word('이긴다고', 10_512, 11_424),
    ];
    const scene = { startMs: 10_000, endMs: 11_368 };
    expect(saidIn([{ piece: 0, words }], scene)).toBe('아니 이걸 이긴다고');
  });
});

describe('말로 장면 만들기', () => {
  const reach = { startMs: 0, endMs: 60 * MIN };

  it('그 줄이 시작하기 5초 앞부터 10초 뒤까지다. 반응한 이유는 비어 있다', () => {
    expect(sceneFrom(10 * MIN, reach)).toEqual({
      startMs: 10 * MIN - 5 * SEC,
      endMs: 10 * MIN + 10 * SEC,
      peakMs: 10 * MIN,
      reasons: [],
      verdict: 'picked',
    });
  });

  it('쓸 수 있는 범위를 넘지 않는다', () => {
    expect(sceneFrom(2 * SEC, reach)).toMatchObject({ startMs: 0, endMs: 12 * SEC });
    expect(sceneFrom(60 * MIN - 3 * SEC, reach)).toMatchObject({
      startMs: 60 * MIN - 8 * SEC,
      endMs: 60 * MIN,
    });
  });

  it('그 시각에 이미 있는 후보를 찾는다. 시작과 끝을 고쳤으면 고친 구간에서 본다', () => {
    const candidate = (peakMs: number, scene?: { startMs: number; endMs: number }) =>
      ({
        startMs: peakMs - 20 * SEC,
        endMs: peakMs + 20 * SEC,
        peakMs,
        scene,
      }) as JudgedCandidate;
    const first = candidate(10 * MIN);
    const moved = candidate(20 * MIN, { startMs: 21 * MIN, endMs: 22 * MIN });
    const at = (atMs: number) => candidateAt([first, moved], atMs);
    expect(at(10 * MIN - 20 * SEC)).toBe(first);
    expect(at(10 * MIN + 20 * SEC)).toBeUndefined();
    expect(at(21 * MIN)).toBe(moved);
    expect(at(20 * MIN + 1)).toBeUndefined();
    // 기록은 튄 시각으로 후보를 가린다. 같은 시각에 두 개를 만들 수 없다.
    expect(at(20 * MIN)).toBe(moved);
  });
});

describe('받아쓴 글 복사', () => {
  it('줄마다 앞에 방송의 시각을 적는다', () => {
    const lines = toLines([...speech('안녕하세요'), ...speech('자 시작합니다', 83 * MIN)]);
    expect(toText(lines)).toBe('[0:00:00] 안녕하세요\n[1:23:00] 자 시작합니다');
  });
});

it('영어로 한 말은 한 줄에 더 많은 글자를 담는다', () => {
  const said = speech(Array.from({ length: 30 }, () => 'okay').join(' '));
  const [first] = textOf(toLines(said));
  expect(first!.length).toBeGreaterThan(45);
  expect(first!.length).toBeLessThanOrEqual(90);
});
