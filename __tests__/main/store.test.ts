import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Replay } from '@/core/replay-link';
import type { ChatMessage, JudgedCandidate } from '@/core/types';
import { MIGRATIONS, Store } from '@/main/store';
import { crowd, MIN, SEC } from '../support/chat';

let folder: string;
let store: Store;
const open = () => new Store(join(folder, 'lorecut.db'));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-test-'));
  store = open();
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const replay: Replay = { platform: 'chzzk', videoNo: '1' };
const info = {
  title: '젤리컵',
  channel: '새벽곰',
  startedAt: '2024-12-23T18:00:21+09:00',
  durationMs: 60 * MIN,
};
const save = (messages: ChatMessage[], stoppedAtMs: number | null = null, of = replay) =>
  store.saveBroadcast(of, info, { messages, stoppedAtMs });

const candidate: JudgedCandidate = {
  startMs: 100 * SEC,
  endMs: 140 * SEC,
  peakMs: 120 * SEC,
  reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: 120 * SEC }],
  verdict: 'picked',
};

describe('방송과 채팅', () => {
  it('앱을 껐다 켜도 남아 있다', () => {
    const chats = crowd('ㅋㅋㅋ', 5 * MIN, 3);
    const id = save(chats);
    store.close();
    store = open();
    expect(store.broadcast(id)).toEqual({
      ...replay,
      ...info,
      id,
      language: 'ko',
      chatStatus: 'ready',
      chatUntilMs: 60 * MIN,
    });
    expect(store.messages(id)).toEqual(chats);
  });

  it('중간까지만 받았으면 어디까지인지 남긴다', () => {
    const id = save(crowd('ㅋㅋㅋ', 0, 3), 12 * MIN);
    expect(store.broadcast(id)).toMatchObject({ chatStatus: 'partial', chatUntilMs: 12 * MIN });
  });

  it('같은 방송을 다시 받으면 채팅만 바꾸고, 고른 후보는 남긴다', () => {
    const id = save(crowd('옛 채팅', 0, 3), 12 * MIN);
    store.judge(id, candidate);
    expect(save(crowd('새 채팅', 0, 2))).toBe(id);
    expect(store.messages(id).map((m) => m.text)).toEqual(['새 채팅', '새 채팅']);
    expect(store.broadcast(id)?.chatStatus).toBe('ready');
    expect(store.judged(id)).toHaveLength(1);
  });

  it('바꾸다가 실패하면 예전 채팅이 그대로 남는다', () => {
    const id = save(crowd('옛 채팅', 0, 3));
    const broken = [...crowd('새 채팅', 0, 2), { atMs: null } as unknown as ChatMessage];
    expect(() => save(broken)).toThrow();
    expect(store.messages(id).map((m) => m.text)).toEqual(['옛 채팅', '옛 채팅', '옛 채팅']);
  });

  it('이미 받은 방송을 찾는다. 번호가 같아도 올라온 곳이 다르면 다른 방송이다', () => {
    const soop: Replay = { platform: 'soop', videoNo: '1' };
    const id = save([]);
    expect(store.find(replay)?.id).toBe(id);
    expect(store.find(soop)).toBeUndefined();
    expect(save([], null, soop)).not.toBe(id);
    expect(store.find(soop)).toMatchObject(soop);
    expect(store.find({ ...replay, videoNo: '2' })).toBeUndefined();
  });

  it('최근에 받은 방송부터, 고른 후보 수와 함께 보여준다', () => {
    const first = save([]);
    const second = save([], null, { ...replay, videoNo: '2' });
    store.judge(first, candidate);
    store.judge(first, { ...candidate, peakMs: 500 * SEC, verdict: 'dropped' });
    expect(store.broadcasts().map((b) => [b.id, b.pickedCount])).toEqual([
      [second, 0],
      [first, 1],
    ]);
  });
});

describe('예전 기록', () => {
  it('처음 버전에서 만든 기록을 열면 고른 후보까지 그대로 남는다', () => {
    const file = join(folder, 'old.db');
    const old = new DatabaseSync(file);
    old.exec(`${MIGRATIONS[0]}
      PRAGMA user_version = 1;
      INSERT INTO broadcast VALUES (1, 'chzzk', '7', '옛 방송', '새벽곰', NULL, 1000, 'ready', 1000, '');
      INSERT INTO candidate VALUES (5, 1, 0, 1000, 500, '[]', 'picked');`);
    old.close();
    const opened = new Store(file);
    expect(opened.find({ platform: 'chzzk', videoNo: '7' })?.title).toBe('옛 방송');
    expect(opened.judged(1)).toMatchObject([{ id: 5, verdict: 'picked', memeCount: 0 }]);
    expect(opened.memes()).toEqual([]);
    expect(opened.transcript(1)).toEqual([]);
    opened.close();
  });

  it('종류와 언제 쓰나가 없던 때에 저장한 짤과 파일도 그대로 남는다', () => {
    const file = join(folder, 'old.db');
    const old = new DatabaseSync(file);
    old.exec(`${MIGRATIONS.slice(0, 6).join('\n')}
      PRAGMA user_version = 6;
      INSERT INTO broadcast VALUES (1, 'chzzk', '7', '옛 방송', '새벽곰', NULL, 1000, 'ready', 1000, '');
      INSERT INTO meme VALUES (3, 1, NULL, '옛 짤', '["웃김"]', 0, 500, '옛 짤.mp4', '2024-12-24');
      INSERT INTO media VALUES (4, '/그림.png', 'image', 0, 0, 100, 100);`);
    old.close();
    const opened = new Store(file);
    expect(opened.memes()).toEqual([
      {
        ...{ id: 3, broadcastId: 1, name: '옛 짤', tags: ['웃김'], startMs: 0, endMs: 500 },
        ...{ file: '옛 짤.mp4', createdAt: '2024-12-24', title: '옛 방송', channel: '새벽곰' },
        ...{ startedAt: null, usedIn: [], isMuted: false, words: [] },
      },
    ]);
    expect(opened.files()).toMatchObject([{ id: 4, path: '/그림.png' }]);
    expect(opened.fileMemes()).toEqual([]);
    opened.close();
  });
});

describe('영상 파일', () => {
  const file = {
    path: '/Volumes/disk/방송.mp4',
    offsetMs: 0,
    firstMs: 500,
    durationMs: 60 * MIN,
    width: 1920,
    height: 1080,
    fps: 59.94,
  };

  it('방송마다 파일 위치를 저장하고, 채팅을 다시 받아도 남는다', () => {
    const id = save([], 12 * MIN);
    expect(store.source(id)).toBeUndefined();
    store.linkSource(id, file);
    save([]);
    expect(store.source(id)).toEqual(file);
  });

  it('시작이 다르면 그 차이만 고친다', () => {
    const id = save([]);
    store.linkSource(id, file);
    store.moveSource(id, -5_500);
    expect(store.source(id)).toEqual({ ...file, offsetMs: -5_500 });
  });

  it('다른 파일을 연결하면 바뀐다', () => {
    const id = save([]);
    store.linkSource(id, { ...file, offsetMs: 100 });
    store.linkSource(id, { ...file, path: '/다른.mkv' });
    expect(store.source(id)).toEqual({ ...file, path: '/다른.mkv' });
  });
});

describe('받아쓴 글', () => {
  const words = [{ text: '안녕하세요', startMs: 1_000, endMs: 1_600 }];

  it('방송마다 조각을 차례대로 저장하고, 다시 열어도 남아 있다', () => {
    const id = save([]);
    const other = save([], null, { ...replay, videoNo: '2' });
    store.savePiece(id, { piece: 0, words });
    store.savePiece(id, { piece: 1, words: [] });
    store.savePiece(other, { piece: 0, words: [] });
    store.close();
    store = open();
    expect(store.transcript(id)).toEqual([
      { piece: 0, words },
      { piece: 1, words: [] },
    ]);
  });

  it('같은 조각을 다시 받아쓰면 새 것으로 바뀐다', () => {
    const id = save([]);
    store.savePiece(id, { piece: 0, words });
    store.savePiece(id, { piece: 1, words });
    const again = { piece: 0, words: [{ ...words[0]!, loudDb: -20.5 }] };
    store.savePiece(id, again);
    expect(store.transcript(id)).toEqual([again, { piece: 1, words }]);
  });

  it('채팅을 다시 받아도 남고, 지우면 그 방송 것만 없어진다', () => {
    const id = save([], 12 * MIN);
    const other = save([], null, { ...replay, videoNo: '2' });
    store.savePiece(id, { piece: 0, words });
    store.savePiece(other, { piece: 0, words });
    save([]);
    expect(store.transcript(id)).toHaveLength(1);
    store.deleteTranscript(id);
    expect(store.transcript(id)).toEqual([]);
    expect(store.transcript(other)).toHaveLength(1);
  });
});

describe('장면', () => {
  const scene = { startMs: 110 * SEC, endMs: 130 * SEC };

  it('시작과 끝을 고치면 고른 후보가 되고, 다시 열어도 남아 있다', () => {
    const id = save([]);
    const candidateId = store.trim(id, { ...candidate, verdict: 'unseen' }, scene);
    store.close();
    store = open();
    expect(store.judged(id)).toEqual([{ ...candidate, id: candidateId, scene, memeCount: 0 }]);
  });

  it('여러 번 고쳐도 마지막 것 하나만 남는다', () => {
    const id = save([]);
    const first = store.trim(id, candidate, scene);
    expect(store.trim(id, candidate, { ...scene, endMs: 135 * SEC })).toBe(first);
    expect(store.judged(id).map((c) => c.scene?.endMs)).toEqual([135 * SEC]);
  });

  it('버리거나 판단을 지워도 고친 것은 남는다', () => {
    const id = save([]);
    const candidateId = store.trim(id, candidate, scene);
    store.judge(id, { ...candidate, verdict: 'dropped' });
    expect(store.judged(id)).toMatchObject([{ verdict: 'dropped', scene }]);
    expect(store.judge(id, { ...candidate, verdict: 'unseen' })).toBe(candidateId);
    expect(store.judged(id)).toMatchObject([{ id: candidateId, verdict: 'unseen', scene }]);
    expect(store.broadcasts()[0]?.pickedCount).toBe(0);
  });
});

describe('짤', () => {
  const draft = { name: '이걸 이긴다고', tags: ['감탄', '한타'], ...{ startMs: 0, endMs: 5_000 } };

  it('어느 방송에서 왔는지와 함께, 최근에 저장한 것부터 보여준다', () => {
    const id = save([]);
    const first = store.addMeme({ ...draft, broadcastId: id, file: 'a.mp4' });
    const second = store.addMeme({ ...draft, broadcastId: id, file: 'b.mp4', name: '둘째' });
    expect(store.memes().map((m) => m.id)).toEqual([second, first]);
    expect(store.memes()[1]).toMatchObject({
      ...draft,
      broadcastId: id,
      file: 'a.mp4',
      title: '젤리컵',
      channel: '새벽곰',
    });
  });

  it('후보에 짤을 몇 개 저장했는지 안다', () => {
    const id = save([]);
    const candidateId = store.trim(id, candidate, candidate);
    store.addMeme({ ...draft, broadcastId: id, candidateId, file: 'a.mp4' });
    expect(store.judged(id)[0]?.memeCount).toBe(1);
  });

  it('후보를 버리거나 판단을 지워도 짤은 남는다', () => {
    const id = save([]);
    const candidateId = store.trim(id, candidate, candidate);
    store.addMeme({ ...draft, broadcastId: id, candidateId, file: 'a.mp4' });
    store.judge(id, { ...candidate, verdict: 'unseen' });
    expect(store.memes()).toHaveLength(1);
    expect(store.judged(id)).toMatchObject([{ verdict: 'unseen', memeCount: 1 }]);
  });

  it('종류, 한 줄, 언제 쓰나를 적고 지운다', () => {
    const id = save([]);
    const noted = { kind: 'boast', line: '안 죽겠다고 함', when: '바로 죽었을 때' } as const;
    const memeId = store.addMeme({ ...draft, ...noted, broadcastId: id, file: 'a.mp4' });
    expect(store.meme(memeId)).toMatchObject(noted);
    store.changeMeme(memeId, { ...draft, kind: 'event', when: '또 죽었을 때', file: 'a.mp4' });
    expect(store.meme(memeId)).toMatchObject({ kind: 'event', when: '또 죽었을 때' });
    expect(store.meme(memeId)).not.toHaveProperty('line');
  });

  it('저장한 장면에서 채팅에 쏟아진 유행어를 안다', () => {
    const id = save([]);
    const word = {
      reaction: 'word',
      word: '삼초만',
      people: 9,
      usual: 0,
      atMs: 120 * SEC,
    } as const;
    const reasons = [...candidate.reasons, word];
    const candidateId = store.trim(id, { ...candidate, reasons }, candidate);
    const cut = { ...draft, startMs: 112 * SEC, endMs: 119 * SEC };
    store.addMeme({ ...cut, broadcastId: id, candidateId, file: 'a.mp4' });
    store.addMeme({ ...cut, broadcastId: id, file: 'b.mp4' });
    expect(store.memes().map((m) => m.words)).toEqual([[], ['삼초만']]);
    // 같은 후보에서 다른 때를 잘라 냈으면 그 말이 쏟아진 짤이 아니다.
    const early = { startMs: 60 * SEC, endMs: 70 * SEC };
    store.addMeme({ ...draft, ...early, broadcastId: id, candidateId, file: 'c.mp4' });
    expect(store.memes()[0]!.words).toEqual([]);
  });

  it('추천하지 말라고 하면 앱을 껐다 켜도 그대로고, 되돌릴 수 있다', () => {
    const id = save([]);
    const memeId = store.addMeme({ ...draft, broadcastId: id, file: 'a.mp4' });
    store.muteMeme(memeId, true);
    store.close();
    store = open();
    expect(store.meme(memeId)?.isMuted).toBe(true);
    // 이름을 고쳐도 다시 추천하지 않는다.
    store.changeMeme(memeId, { ...draft, name: '다른 이름', file: 'a.mp4' });
    expect(store.meme(memeId)?.isMuted).toBe(true);
    store.muteMeme(memeId, false);
    expect(store.meme(memeId)?.isMuted).toBe(false);
  });

  it('지운 짤은 나오지 않는다', () => {
    const id = save([]);
    const memeId = store.addMeme({ ...draft, broadcastId: id, file: 'a.mp4' });
    store.deleteMeme(memeId);
    expect(store.memes()).toEqual([]);
    expect(store.meme(memeId)).toBeUndefined();
  });
});

describe('고르기와 버리기', () => {
  it('고른 후보는 다시 열어도 남아 있다', () => {
    const id = save([]);
    const candidateId = store.judge(id, candidate);
    store.close();
    store = open();
    expect(store.judged(id)).toEqual([{ ...candidate, id: candidateId, memeCount: 0 }]);
  });

  it('마음을 바꾸면 같은 후보의 판단만 바뀐다', () => {
    const id = save([]);
    const candidateId = store.judge(id, candidate);
    expect(store.judge(id, { ...candidate, id: candidateId, verdict: 'dropped' })).toBe(
      candidateId,
    );
    expect(store.judged(id).map((c) => c.verdict)).toEqual(['dropped']);
  });

  it('답이 오기 전에 빠르게 두 번 눌러도 하나만 저장한다', () => {
    const id = save([]);
    const first = store.judge(id, candidate);
    expect(store.judge(id, { ...candidate, verdict: 'dropped' })).toBe(first);
    expect(store.judged(id).map((c) => c.verdict)).toEqual(['dropped']);
    store.judge(id, { ...candidate, verdict: 'unseen' });
    expect(store.judged(id)).toEqual([]);
  });

  it('판단을 지우면 저장한 것도 없어진다', () => {
    const id = save([]);
    const candidateId = store.judge(id, candidate);
    expect(store.judge(id, { ...candidate, id: candidateId, verdict: 'unseen' })).toBeUndefined();
    expect(store.judged(id)).toEqual([]);
  });
});

describe('방송에서 쓰는 말', () => {
  const english = crowd('that was so close', 0, 50);
  const words = (text: string) => [{ text, startMs: 0, endMs: 100 }];

  it('처음 받을 때 채팅을 보고 고른다', () => {
    expect(store.broadcast(save(crowd('안녕하세요', 0, 50)))?.language).toBe('ko');
    const other = save(english, null, { ...replay, videoNo: '2' });
    expect(store.broadcast(other)?.language).toBe('en');
  });

  it('사람이 바꾼 말은 채팅을 다시 받아도 그대로다', () => {
    const id = save(english, 12 * MIN);
    store.setLanguage(id, 'ko');
    save(english);
    expect(store.broadcast(id)?.language).toBe('ko');
  });

  it('받아쓴 글은 말마다 따로 남아서, 되돌리면 다시 나온다', () => {
    const id = save(english);
    store.savePiece(id, { piece: 0, words: words('hello') });
    store.setLanguage(id, 'ko');
    expect(store.transcript(id)).toEqual([]);
    store.savePiece(id, { piece: 0, words: words('안녕') });
    store.setLanguage(id, 'en');
    expect(store.transcript(id)).toEqual([{ piece: 0, words: words('hello') }]);
  });

  it('말을 고르기 전에 만든 기록은 받아쓴 글까지 한국어로 남는다', () => {
    const file = join(folder, 'old.db');
    const old = new DatabaseSync(file);
    const before = MIGRATIONS.length - 1;
    old.exec(`${MIGRATIONS.slice(0, before).join('\n')}
      PRAGMA user_version = ${before};
      INSERT INTO broadcast VALUES (1, 'chzzk', '7', '옛 방송', '새벽곰', NULL, 1000, 'ready', 1000, '');
      INSERT INTO transcript (broadcast_id, piece, words)
        VALUES (1, 0, '[{"text":"안녕","startMs":0,"endMs":100}]');`);
    old.close();
    const opened = new Store(file);
    expect(opened.broadcast(1)?.language).toBe('ko');
    expect(opened.transcript(1)).toEqual([{ piece: 0, words: words('안녕') }]);
    opened.close();
  });
});
