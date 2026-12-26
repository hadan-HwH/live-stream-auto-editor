import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CENTER, emptyBoard, isSameVideo, type Clip } from '@/core/edit';
import { MIGRATIONS, Store } from '@/main/store';
import { at, board, effect, file, text } from '../support/board';
import { MIN, SEC } from '../support/chat';

let folder: string;
let store: Store;
let broadcastId: number;
const open = () => new Store(join(folder, 'lorecut.db'));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-edits-'));
  store = open();
  broadcastId = addBroadcast('1');
});
afterEach(() => {
  vi.useRealTimers();
  store.close();
  rmSync(folder, { recursive: true });
});

const addBroadcast = (videoNo: string) =>
  store.saveBroadcast(
    { platform: 'chzzk', videoNo },
    { title: `방송 ${videoNo}`, channel: '새벽곰', startedAt: null, durationMs: 60 * MIN },
    { messages: [], stoppedAtMs: null },
  );
const addMeme = (file: string) =>
  store.addMeme({ broadcastId, name: file, tags: [], startMs: 0, endMs: 3 * SEC, file });

const scene = (id: number, startMs = 0): Clip => ({
  id,
  kind: 'scene',
  broadcastId,
  startMs,
  endMs: startMs + 40 * SEC,
  framing: CENTER,
});
const meme = (id: number, memeId: number): Clip => ({
  id,
  kind: 'meme',
  memeId,
  startMs: 500,
  endMs: 2_500,
  framing: { fit: 'whole', x: 0.25 },
});

describe('편집본', () => {
  it('앱을 껐다 켜도 이름과 클립이 놓은 순서대로 남아 있다', () => {
    const clips = [scene(3, 60 * SEC), meme(1, addMeme('a.mp4')), scene(2)];
    const id = store.edits.create(broadcastId, '젤리컵', clips);
    store.close();
    store = open();
    expect(store.edits.get(id)).toEqual({ id, broadcastId, name: '젤리컵', ...emptyBoard(clips) });
  });

  it('고치면 이름과 클립이 통째로 바뀐다', () => {
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1), scene(2, 90 * SEC)]);
    store.edits.save(id, { name: '한타 모음', ...emptyBoard([scene(2, 95 * SEC)]) });
    expect(store.edits.get(id)).toMatchObject({
      name: '한타 모음',
      clips: [scene(2, 95 * SEC)],
    });
  });

  it('클립의 모습, 얹은 화면, 소리, 효과, 글자, 화면 비율도 그대로 남는다', () => {
    const fileId = store.addFile({
      ...{ path: '/음악/신남.mp3', kind: 'sound', firstMs: 0, durationMs: 60 * SEC },
      ...{ width: 0, height: 0 },
    });
    const full = board({
      clips: [{ ...scene(1), speed: 2, volume: 0.5, tone: { filter: 'mono' }, still: 3 * SEC }],
      over: [at(meme(2, addMeme('a.mp4')), 3)],
      sounds: [at({ ...file(4, fileId, 30), fadeOutMs: 500 }, 0)],
      effects: [
        effect(6, 'blur', 1, 2, { area: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } }),
        effect(7, 'fadeOut', 2, 3, { amount: 0.5 }),
      ],
      texts: [text(5, 1, 3, { beats: [0, 500] })],
      canvas: { ratio: '1:1', background: 'blur' },
    });
    const id = store.edits.create(broadcastId, '젤리컵', []);
    store.edits.save(id, { name: '젤리컵', ...full });
    expect(store.edits.get(id)).toEqual({ id, broadcastId, name: '젤리컵', ...full });
    // 길이와 개수는 이어지는 화면만 센다. 두 배로 빨리 돌린 40초는 20초다.
    expect(store.edits.all()[0]).toMatchObject({ clipCount: 1, lengthMs: 20 * SEC });
  });

  it('고치다가 실패하면 예전 클립이 그대로 남는다', () => {
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1)]);
    const broken = [scene(1, 5 * SEC), { ...scene(2), broadcastId: 999 } as Clip];
    expect(() => store.edits.save(id, { name: '새 이름', ...emptyBoard(broken) })).toThrow();
    expect(store.edits.get(id)).toMatchObject({ name: '젤리컵', clips: [scene(1)] });
  });

  it('최근에 고친 것부터, 몇 개를 얼마나 이었는지와 함께 보여준다', () => {
    vi.useFakeTimers({ now: new Date('2024-12-24T10:00:00Z') });
    const first = store.edits.create(broadcastId, '첫째', [scene(1), meme(2, addMeme('a.mp4'))]);
    vi.advanceTimersByTime(1_000);
    const second = store.edits.create(addBroadcast('2'), '둘째', []);
    expect(store.edits.all().map((e) => e.id)).toEqual([second, first]);

    vi.advanceTimersByTime(1_000);
    store.edits.save(first, store.edits.get(first)!);
    expect(store.edits.all()).toEqual([
      {
        id: first,
        name: '첫째',
        title: '방송 1',
        clipCount: 2,
        lengthMs: 42 * SEC,
        shortCount: 0,
        changedAt: '2024-12-24T10:00:02.000Z',
      },
      expect.objectContaining({ id: second, title: '방송 2', clipCount: 0, lengthMs: 0 }),
    ]);
  });

  it('방송에서 마지막으로 고친 편집본을 찾는다', () => {
    vi.useFakeTimers({ now: new Date('2024-12-24T10:00:00Z') });
    expect(store.edits.of(broadcastId)).toEqual([]);
    const first = store.edits.create(broadcastId, '첫째', []);
    vi.advanceTimersByTime(1_000);
    const second = store.edits.create(broadcastId, '둘째', []);
    store.edits.create(addBroadcast('2'), '다른 방송', []);
    expect(store.edits.of(broadcastId).map((e) => e.id)).toEqual([second, first]);
  });

  it('지우면 클립도 지워지고, 장면을 고른 방송과 짤은 남는다', () => {
    const memeId = addMeme('a.mp4');
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1), meme(2, memeId)]);
    store.edits.delete(id);
    expect(store.edits.get(id)).toBeUndefined();
    expect(store.edits.all()).toEqual([]);
    expect(store.broadcast(broadcastId)).toBeDefined();
    expect(store.meme(memeId)?.usedIn).toEqual([]);
  });
});

describe('짤을 쓴 기록', () => {
  it('짤마다 어느 편집본에 썼는지 안다. 한 편집본에 두 번 써도 한 번만 센다', () => {
    const [used, unused] = [addMeme('a.mp4'), addMeme('b.mp4')];
    store.edits.create(broadcastId, '첫째', [meme(1, used), scene(2), meme(3, used)]);
    store.edits.create(broadcastId, '따옴표 "둘째"', [meme(1, used)]);
    expect(store.meme(used)?.usedIn).toEqual(['첫째', '따옴표 "둘째"']);
    expect(store.meme(unused)?.usedIn).toEqual([]);
  });

  it('짤을 지우면 편집본에서 그 짤만 빠진다', () => {
    const memeId = addMeme('a.mp4');
    const id = store.edits.create(broadcastId, '젤리컵', [
      scene(1),
      meme(2, memeId),
      scene(3, 90 * SEC),
    ]);
    store.deleteMeme(memeId);
    expect(store.edits.get(id)?.clips).toEqual([scene(1), scene(3, 90 * SEC)]);
  });
});

describe('뽑은 숏츠', () => {
  it('편집본에서 마지막으로 뽑은 것을 안다', () => {
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1)]);
    expect(store.edits.lastShort(id)).toBeUndefined();
    store.edits.addShort(id, '젤리컵.mp4', 40 * SEC, emptyBoard([scene(1)]));
    const clips = [scene(1), meme(2, addMeme('a.mp4'))];
    const last = store.edits.addShort(id, '젤리컵 2.mp4', 30 * SEC, emptyBoard(clips));
    expect(last).toEqual({
      id: expect.any(Number),
      editId: id,
      file: '젤리컵 2.mp4',
      durationMs: 30 * SEC,
      createdAt: expect.any(String),
      board: emptyBoard(clips),
    });
    expect(store.edits.lastShort(id)).toEqual(last);
    expect(store.edits.short(last.id)).toEqual(last);
    expect(store.edits.all()[0]?.shortCount).toBe(2);
  });
});

describe('예전 기록', () => {
  it('편집이 없던 버전에서 만든 기록을 열면 고른 후보와 짤이 그대로 남는다', () => {
    const file = join(folder, 'old.db');
    const old = new DatabaseSync(file);
    old.exec(`${MIGRATIONS[0]} ${MIGRATIONS[1]}
      PRAGMA user_version = 2;
      INSERT INTO broadcast VALUES (1, 'soop', '7', '옛 방송', '리헨즈', NULL, 1000, 'ready', 1000, '');
      INSERT INTO candidate VALUES (5, 1, 0, 1000, 500, '[]', 'picked');
      INSERT INTO meme VALUES (9, 1, 5, '옛 짤', '[]', 0, 1000, '옛 짤.mp4', '');`);
    old.close();
    const opened = new Store(file);
    expect(opened.judged(1)).toMatchObject([{ id: 5, verdict: 'picked', memeCount: 1 }]);
    expect(opened.memes()).toMatchObject([{ id: 9, name: '옛 짤', usedIn: [] }]);
    expect(opened.edits.all()).toEqual([]);
    opened.close();
  });

  it('클립만 있던 버전에서 만든 편집본과 뽑은 숏츠가 그대로 열린다', () => {
    const path = join(folder, 'old.db');
    const old = new DatabaseSync(path);
    old.exec(`${MIGRATIONS.slice(0, 4).join('')}
      PRAGMA user_version = 4;
      INSERT INTO broadcast VALUES (1, 'soop', '7', '옛 방송', '리헨즈', NULL, 1000, 'ready', 1000, '');
      INSERT INTO meme VALUES (9, 1, NULL, '옛 짤', '[]', 0, 1000, '옛 짤.mp4', '');
      INSERT INTO edit VALUES (3, 1, '옛 편집본', '', '');
      INSERT INTO clip VALUES (3, 2, 0, NULL, 9, 0, 1000, 'whole', 0.25);
      INSERT INTO clip VALUES (3, 1, 1, 1, NULL, 0, 900, 'fill', 0.5);`);
    const clips = [
      {
        id: 2,
        kind: 'meme',
        memeId: 9,
        startMs: 0,
        endMs: 1_000,
        framing: { fit: 'whole', x: 0.25 },
      },
      { id: 1, kind: 'scene', broadcastId: 1, startMs: 0, endMs: 900, framing: CENTER },
    ];
    old
      .prepare("INSERT INTO short VALUES (1, 3, '옛.mp4', 1900, '', ?)")
      .run(JSON.stringify(clips));
    old.close();
    const opened = new Store(path);
    const edit = opened.edits.get(3)!;
    expect(edit).toEqual({
      ...{ id: 3, broadcastId: 1, name: '옛 편집본' },
      ...emptyBoard(clips as Clip[]),
    });
    expect(isSameVideo(opened.edits.lastShort(3)!.board, edit)).toBe(true);
    expect(opened.meme(9)?.usedIn).toEqual(['옛 편집본']);
    opened.close();
  });

  it('효과가 없던 버전에서 만든 편집본과 뽑은 숏츠가 그대로 열린다', () => {
    const path = join(folder, 'old.db');
    const old = new DatabaseSync(path);
    old.exec(`${MIGRATIONS.slice(0, 5).join('')}
      PRAGMA user_version = 5;
      INSERT INTO broadcast VALUES (1, 'soop', '7', '옛 방송', '리헨즈', NULL, 1000, 'ready', 1000, '');
      INSERT INTO edit (id, broadcast_id, name, created_at, changed_at, texts, canvas)
        VALUES (3, 1, '옛 편집본', '', '', '[]', '{"ratio":"1:1","background":"blur"}');`);
    const canvas = { ratio: '1:1', background: 'blur' };
    const board = { clips: [], over: [], sounds: [], texts: [], canvas };
    old
      .prepare("INSERT INTO short VALUES (1, 3, '옛.mp4', 1900, '', ?)")
      .run(JSON.stringify(board));
    old.close();
    const opened = new Store(path);
    expect(opened.edits.get(3)).toEqual({
      ...{ id: 3, broadcastId: 1, name: '옛 편집본' },
      ...board,
      effects: [],
    });
    expect(opened.edits.lastShort(3)!.board).toEqual({ ...board, effects: [] });
    opened.close();
  });
});

describe('지운 파일', () => {
  let store: Store;
  const size = { firstMs: 0, durationMs: 9_000, width: 1, height: 1, kind: 'video' } as const;
  const file = (id: number, fileId: number): Clip => ({
    ...{ id, kind: 'file', fileId, startMs: 0, endMs: 1_000, framing: CENTER },
  });
  let broadcast: number;
  beforeEach(() => {
    store = new Store(':memory:');
    broadcast = store.saveBroadcast(
      { platform: 'chzzk', videoNo: '9' },
      { title: '방송', channel: '', startedAt: null, durationMs: 5_000 },
      { messages: [], stoppedAtMs: null },
    );
  });
  afterEach(() => store.close());

  it('없는 파일의 클립이 섞여 있어도 나머지는 저장된다', () => {
    const id = store.edits.create(broadcast, '가', []);
    const kept = store.addFile({ ...size, path: '/a.mp4' });
    store.edits.save(id, { name: '나', ...emptyBoard([file(1, kept), file(2, 999)]) });
    expect(store.edits.get(id)).toMatchObject({ name: '나', clips: [{ id: 1 }] });
    expect(store.edits.get(id)!.clips).toHaveLength(1);
  });

  it('다른 편집본에서 쓰는 파일은 목록에서 빼지 않는다', () => {
    const used = store.addFile({ ...size, path: '/a.mp4' });
    const free = store.addFile({ ...size, path: '/b.mp4' });
    const id = store.edits.create(broadcast, '가', [file(1, used)]);
    expect(store.files().map((f) => [f.id, f.usedIn])).toEqual([
      [free, []],
      [used, [id]],
    ]);
    store.removeFile(used);
    store.removeFile(free);
    expect(store.files().map((f) => f.id)).toEqual([used]);
    expect(store.edits.get(id)!.clips).toHaveLength(1);
  });
});
