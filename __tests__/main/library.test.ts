import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertClips, memeClip } from '@/core/edit';
import type { MemeLabel } from '@/core/meme';
import type { JudgedCandidate } from '@/core/types';
import { Library } from '@/main/library';
import { Store } from '@/main/store';
import { makeVideo, secondsShown } from '../support/video';

let folder: string;
let store: Store;
let library: Library;
let broadcastId: number;
const memeFolder = () => join(folder, '동영상', '짤');

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-library-'));
  store = new Store(join(folder, 'lorecut.db'));
  library = new Library(store, memeFolder());
  const info = { title: '젤리컵', channel: '새벽곰', startedAt: null };
  broadcastId = store.saveBroadcast(
    { platform: 'chzzk', videoNo: '1' },
    { ...info, durationMs: 5_000 },
    { messages: [], stoppedAtMs: null },
  );
  const path = join(folder, '방송.mp4');
  makeVideo(path);
  // 이 파일은 다시보기보다 1초 먼저 시작한다.
  const size = { firstMs: 0, width: 64, height: 36, fps: 10 };
  store.linkSource(broadcastId, { path, offsetMs: 1_000, durationMs: 6_000, ...size });
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const candidate: JudgedCandidate = {
  startMs: 0,
  endMs: 4_000,
  peakMs: 2_000,
  reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: 2_000 }],
  verdict: 'unseen',
};
const draft = { name: '이걸 이긴다고', tags: ['웃김'], startMs: 1_000, endMs: 3_000 };
const save = (more = {}) => library.save(broadcastId, candidate, { ...draft, ...more });

describe('짤로 저장', () => {
  it('고친 구간만 잘라 짤 폴더에 이름대로 저장한다', async () => {
    const { id } = await save();
    expect(library.all()).toEqual([
      expect.objectContaining({ ...draft, id, file: '이걸 이긴다고.mp4', missing: false }),
    ]);
    const shown = secondsShown(join(memeFolder(), '이걸 이긴다고.mp4'));
    expect(shown).toEqual([...Array(10).fill(2), ...Array(10).fill(3)]);
  });

  it('저장한 후보는 고른 것이 되고, 저장한 구간이 남는다', async () => {
    const { candidateId } = await save();
    expect(store.judged(broadcastId)).toMatchObject([
      {
        id: candidateId,
        verdict: 'picked',
        scene: { startMs: 1_000, endMs: 3_000 },
        memeCount: 1,
      },
    ]);
  });

  it('저장하는 동안 구간을 또 고치면 나중에 고친 것이 남는다', async () => {
    const saving = save();
    store.trim(broadcastId, candidate, { startMs: 500, endMs: 3_500 });
    await saving;
    expect(store.judged(broadcastId)[0]?.scene).toEqual({ startMs: 500, endMs: 3_500 });
    expect(library.all()).toMatchObject([{ startMs: 1_000, endMs: 3_000 }]);
  });

  it('저장하는 동안 마음을 바꿔 버려도 짤은 저장되고, 판단은 바꾼 대로 남는다', async () => {
    const saving = save();
    store.judge(broadcastId, { ...candidate, verdict: 'dropped' });
    await saving;
    expect(store.judged(broadcastId)).toMatchObject([{ verdict: 'dropped', memeCount: 1 }]);
  });

  it('같은 이름으로 한꺼번에 저장해도 서로 덮어쓰지 않는다', async () => {
    await Promise.all([save(), save({ startMs: 0 })]);
    await save();
    expect(readdirSync(memeFolder()).sort()).toEqual([
      '이걸 이긴다고 2.mp4',
      '이걸 이긴다고 3.mp4',
      '이걸 이긴다고.mp4',
    ]);
    expect(new Set(library.all().map((m) => m.file)).size).toBe(3);
  });

  it('파일을 지운 짤의 이름도 다시 쓰지 않는다', async () => {
    await save();
    rmSync(join(memeFolder(), '이걸 이긴다고.mp4'));
    await save();
    expect(library.all().map((m) => [m.file, m.missing])).toEqual([
      ['이걸 이긴다고 2.mp4', false],
      ['이걸 이긴다고.mp4', true],
    ]);
  });

  it('원본 파일이 없으면 이유를 알려주고, 연결 기록은 지우지 않는다', async () => {
    rmSync(join(folder, '방송.mp4'));
    await expect(save()).rejects.toMatchObject({ reason: 'missing' });
    expect(store.source(broadcastId)).toBeDefined();
    expect(library.all()).toEqual([]);
  });

  it('자르지 못하면 보관함에도 남지 않는다', async () => {
    const options = { folders: [join(folder, '없는 폴더')] };
    await expect(library.save(broadcastId, candidate, draft, options)).rejects.toMatchObject({
      reason: 'noTool',
    });
    expect(library.all()).toEqual([]);
  });
});

describe('짤에서 한 말', () => {
  const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });
  /** 시각은 파일의 시각이다. 짤로 저장한 구간은 파일의 2초부터 4초까지다 */
  const words = [
    word('앞', 1_000, 1_400),
    word('이걸', 2_100, 2_500),
    word('이긴다고?', 2_600, 3_200),
    word('뒤', 4_100, 4_500),
  ];

  it('받아쓴 글에서 짤 구간에 한 말을 읽는다', async () => {
    await save();
    store.savePiece(broadcastId, { piece: 0, words });
    expect(library.all()).toMatchObject([{ said: '이걸 이긴다고?' }]);
  });

  it('받아쓴 글이 없거나 그 구간에 말이 없으면 비어 있다', async () => {
    await save();
    expect(library.all()[0]).not.toHaveProperty('said');
    store.savePiece(broadcastId, { piece: 0, words: [words[0]!, words[3]!] });
    expect(library.all()[0]).not.toHaveProperty('said');
  });

  it('시작이 다른 녹화본을 연결하고 다시 받아써도 같은 구간의 말을 읽는다', async () => {
    await save();
    const { path, ...size } = store.source(broadcastId)!;
    store.linkSource(broadcastId, { ...size, path: `${path}.mkv`, offsetMs: -500 });
    const later = words
      .slice(1)
      .map(({ text, startMs, endMs }) => word(text, startMs - 1_500, endMs - 1_500));
    store.savePiece(broadcastId, { piece: 0, words: later });
    expect(library.all()).toMatchObject([{ said: '이걸 이긴다고?' }]);
  });

  it('원본 파일을 옮겼어도 받아쓴 글은 읽는다', async () => {
    await save();
    store.savePiece(broadcastId, { piece: 0, words });
    rmSync(join(folder, '방송.mp4'));
    expect(library.all()).toMatchObject([{ said: '이걸 이긴다고?' }]);
  });

  it('긴 방송이어도 짤 구간에 걸친 조각만 읽는다', () => {
    const MIN = 60_000;
    const id = store.saveBroadcast(
      { platform: 'chzzk', videoNo: '2' },
      { title: '긴 방송', channel: '새벽곰', startedAt: null, durationMs: 300 * MIN },
      { messages: [], stoppedAtMs: null },
    );
    const size = { firstMs: 0, width: 64, height: 36, fps: 10 };
    const file = { path: '/없는 파일.mp4', offsetMs: 0, durationMs: 300 * MIN, ...size };
    store.linkSource(id, file);
    for (let piece = 0; piece < 60; piece++) {
      const startMs = (piece * 5 + 2) * MIN;
      store.savePiece(id, { piece, words: [word(`${piece}번`, startMs, startMs + 400)] });
    }
    const meme = { broadcastId: id, name: '긴 방송의 짤', tags: [], file: '긴 방송의 짤.mp4' };
    store.addMeme({ ...meme, startMs: 101 * MIN, endMs: 103 * MIN });
    const read = vi.spyOn(store, 'transcript');
    expect(library.all()).toMatchObject([{ said: '20번' }]);
    const pieces = read.mock.results.flatMap(({ value }) => value as { piece: number }[]);
    expect(pieces.map(({ piece }) => piece)).toEqual([20]);
  });
});

describe('짤 고치기', () => {
  const files = () => readdirSync(memeFolder()).sort();
  const at = (file: string) => join(memeFolder(), file);

  it('이름을 고치면 파일 이름도 바뀐다. 영상은 그대로다', async () => {
    const { id } = await save();
    const video = readFileSync(library.pathOf(id)!);
    library.change(id, { name: '역전 1/2', tags: ['감탄', '한타'] });
    expect(library.all()).toMatchObject([
      { id, name: '역전 1/2', tags: ['감탄', '한타'], file: '역전 1-2.mp4', missing: false },
    ]);
    expect(files()).toEqual(['역전 1-2.mp4']);
    expect(readFileSync(library.pathOf(id)!).equals(video)).toBe(true);
  });

  it('종류, 한 줄, 언제 쓰나도 고친다', async () => {
    const { id } = await save({ kind: 'reaction', line: '한숨을 쉼' });
    expect(library.all()).toMatchObject([{ kind: 'reaction', line: '한숨을 쉼' }]);
    const label: MemeLabel = { name: '역전', tags: [], kind: 'event', when: '또 이겼을 때' };
    library.change(id, label);
    expect(library.all()).toMatchObject([label]);
    expect(library.all()[0]).not.toHaveProperty('line');
  });

  it('태그만 고치면 파일 이름은 그대로다', async () => {
    await save();
    const { id } = await save();
    library.change(id, { name: draft.name, tags: [] });
    expect(library.all()[0]).toMatchObject({ id, tags: [], file: '이걸 이긴다고 2.mp4' });
    expect(files()).toEqual(['이걸 이긴다고 2.mp4', '이걸 이긴다고.mp4']);
  });

  it('같은 이름이 있으면 번호를 붙이고, 있던 파일을 덮어쓰지 않는다', async () => {
    const { id } = await save();
    await save({ name: '역전' });
    writeFileSync(at('내가 넣은 것.mp4'), '짤이 아니다');
    library.change(id, { name: '역전', tags: [] });
    expect(files()).toEqual(['내가 넣은 것.mp4', '역전 2.mp4', '역전.mp4']);
    library.change(id, { name: '내가 넣은 것', tags: [] });
    expect(files()).toEqual(['내가 넣은 것 2.mp4', '내가 넣은 것.mp4', '역전.mp4']);
    expect(readFileSync(at('내가 넣은 것.mp4'), 'utf8')).toBe('짤이 아니다');
  });

  it('저장하는 중인 짤과 이름이 같아도 서로 덮어쓰지 않는다', async () => {
    const { id } = await save();
    const saving = save({ name: '역전' });
    library.change(id, { name: '역전', tags: [] });
    await saving;
    expect(files()).toEqual(['역전 2.mp4', '역전.mp4']);
    expect(library.all().map((m) => m.missing)).toEqual([false, false]);
  });

  it('대문자와 소문자만 바꿔도 번호를 붙이지 않는다', async () => {
    const { id } = await save({ name: 'gg' });
    library.change(id, { name: 'GG', tags: [] });
    expect(files()).toEqual(['GG.mp4']);
    expect(library.all()).toMatchObject([{ name: 'GG', file: 'GG.mp4', missing: false }]);
  });

  it('파일 이름이 그대로인 이름으로 고치면 번호를 붙이지 않는다', async () => {
    const { id } = await save({ name: '1/2' });
    library.change(id, { name: '1:2', tags: [] });
    expect(library.all()).toMatchObject([{ name: '1:2', file: '1-2.mp4', missing: false }]);
    expect(files()).toEqual(['1-2.mp4']);
  });

  it('파일을 옮긴 짤의 이름은 대문자와 소문자만 달라도 다시 쓰지 않는다', async () => {
    await save({ name: 'gg' });
    renameSync(at('gg.mp4'), join(folder, '옮긴 짤.mp4'));
    const { id } = await save();
    library.change(id, { name: 'GG', tags: [] });
    expect(library.all().map((m) => [m.file, m.missing])).toEqual([
      ['GG 2.mp4', false],
      ['gg.mp4', true],
    ]);
  });

  it('파일이 없으면 기록만 고친다. 제자리에 돌려놓으면 다시 찾는다', async () => {
    const { id } = await save();
    renameSync(library.pathOf(id)!, join(folder, '옮긴 짤.mp4'));
    library.change(id, { name: '역전', tags: ['감탄'] });
    expect(library.all()).toMatchObject([
      { name: '역전', tags: ['감탄'], file: '이걸 이긴다고.mp4', missing: true },
    ]);
    renameSync(join(folder, '옮긴 짤.mp4'), library.pathOf(id)!);
    expect(library.all()).toMatchObject([{ name: '역전', missing: false }]);
  });

  it('파일 이름을 바꾸지 못하면 기록도 그대로 둔다', async () => {
    const { id } = await save();
    const before = library.all();
    chmodSync(memeFolder(), 0o500);
    try {
      expect(() => library.change(id, { name: '역전', tags: ['감탄'] })).toThrow('EACCES');
    } finally {
      chmodSync(memeFolder(), 0o700);
    }
    expect(library.all()).toEqual(before);
    expect(files()).toEqual(['이걸 이긴다고.mp4']);
  });

  it('기록을 고치지 못하면 파일 이름을 되돌린다', async () => {
    const { id } = await save();
    const before = library.all();
    vi.spyOn(store, 'changeMeme').mockImplementation(() => {
      throw new Error('디스크가 가득 참');
    });
    expect(() => library.change(id, { name: '역전', tags: [] })).toThrow('디스크가 가득 참');
    expect(library.all()).toEqual(before);
    expect(files()).toEqual(['이걸 이긴다고.mp4']);
  });

  it('짤을 쓰는 편집본은 그대로 이어진다', async () => {
    const { id } = await save();
    const clips = insertClips([], 0, [memeClip({ id, startMs: 1_000, endMs: 3_000 })]);
    const editId = store.edits.create(broadcastId, '숏츠', clips);
    library.change(id, { name: '역전', tags: [] });
    expect(store.edits.get(editId)?.clips).toEqual(clips);
    expect(library.all()).toMatchObject([{ name: '역전', usedIn: ['숏츠'] }]);
    expect(existsSync(library.pathOf(id)!)).toBe(true);
  });

  it('이미 지운 짤이면 아무 일도 하지 않는다', async () => {
    const { id } = await save();
    await library.remove(id, async (path) => rmSync(path));
    library.change(id, { name: '역전', tags: [] });
    expect(library.all()).toEqual([]);
    expect(files()).toEqual([]);
  });
});

describe('짤 지우기', () => {
  it('파일을 휴지통으로 보낸 뒤에 기록을 지운다', async () => {
    const { id } = await save();
    const trashed: string[] = [];
    await library.remove(id, async (path) => void trashed.push(path));
    expect(trashed).toEqual([join(memeFolder(), '이걸 이긴다고.mp4')]);
    expect(library.all()).toEqual([]);
  });

  it('휴지통으로 보내지 못하면 기록을 남겨 둔다', async () => {
    const { id } = await save();
    const refuse = async () => Promise.reject(new Error('권한 없음'));
    await expect(library.remove(id, refuse)).rejects.toThrow('권한 없음');
    expect(library.all()).toHaveLength(1);
    expect(existsSync(library.pathOf(id)!)).toBe(true);
  });

  it('파일이 이미 없으면 기록만 지운다', async () => {
    const { id } = await save();
    rmSync(library.pathOf(id)!);
    await library.remove(id, async () => Promise.reject(new Error('파일 없음')));
    expect(library.all()).toEqual([]);
  });
});
