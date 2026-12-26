import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CANVAS, CENTER, emptyBoard, fileClip, type Clip } from '@/core/edit';
import type { JudgedCandidate } from '@/core/types';
import { Editor } from '@/main/editor';
import { Library } from '@/main/library';
import { Store } from '@/main/store';
import { effect } from '../support/board';
import { SEC } from '../support/chat';
import { colorAt, makeImage, makeVideo, secondsShown, shapeOf, soundIn } from '../support/video';

let folder: string;
let store: Store;
let library: Library;
let editor: Editor;
let broadcastId: number;
const shortFolder = () => join(folder, '동영상', '숏츠');

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-editor-'));
  store = new Store(join(folder, 'lorecut.db'));
  library = new Library(store, join(folder, '동영상'));
  editor = new Editor(store, library, shortFolder());
  broadcastId = addBroadcast('1', '젤리컵');
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const addBroadcast = (videoNo: string, title: string) =>
  store.saveBroadcast(
    { platform: 'chzzk', videoNo },
    { title, channel: '새벽곰', startedAt: null, durationMs: 5_000 },
    { messages: [], stoppedAtMs: null },
  );
/** 방송보다 1초 먼저 시작하는 6초짜리 파일을 연결한다. */
const linkVideo = (id = broadcastId, name = '방송.mp4') => {
  const path = join(folder, name);
  makeVideo(path);
  const size = { firstMs: 0, width: 64, height: 36, fps: 10 };
  store.linkSource(id, { path, offsetMs: 1_000, durationMs: 6_000, ...size });
  return path;
};

const candidate = (startMs: number, endMs: number): JudgedCandidate => ({
  startMs,
  endMs,
  peakMs: startMs + 500,
  reasons: [{ reaction: 'laugh', people: 20, usual: 1, atMs: startMs + 500 }],
  verdict: 'picked',
});
const scene = (id: number, startMs: number, endMs: number): Clip => ({
  id,
  kind: 'scene',
  broadcastId,
  startMs,
  endMs,
  framing: CENTER,
});

describe('게임과 캠을 나눠 놓은 배치', () => {
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  const panes = (width: number) => [
    { from: whole, to: whole },
    { from: { x: 0, y: 0, width, height: 0.3 }, to: { ...whole, height: 0.35 } },
  ];
  const panesOf = (id: number, of: number) =>
    editor.open(id)!.broadcasts.find((b) => b.id === of)!.panes;

  it('같은 채널에서 마지막으로 맞춘 배치를 다른 방송에서도 알려준다', () => {
    const first = editor.startNew(broadcastId);
    expect(panesOf(first, broadcastId)).toBeUndefined();
    const put = (id: number, width: number) =>
      store.edits.save(id, {
        name: '맞춤',
        ...emptyBoard([{ ...scene(1, 0, 1_000), panes: panes(width) }, scene(2, 2_000, 3_000)]),
      });
    put(first, 0.2);
    const today = addBroadcast('2', '오늘 방송');
    const next = editor.startNew(today);
    expect(panesOf(next, today)).toEqual(panes(0.2));
    put(editor.startNew(broadcastId), 0.3);
    expect(panesOf(next, today)).toEqual(panes(0.3));
  });

  it('다른 채널이나 다른 사이트의 배치는 섞이지 않는다', () => {
    const id = editor.startNew(broadcastId);
    const board = emptyBoard([{ ...scene(1, 0, 1_000), panes: panes(0.2) }]);
    store.edits.save(id, { name: '맞춤', ...board });
    const other = store.saveBroadcast(
      { platform: 'soop', videoNo: '1' },
      { title: '동시 송출', channel: '새벽곰', startedAt: null, durationMs: 5_000 },
      { messages: [], stoppedAtMs: null },
    );
    expect(panesOf(id, other)).toBeUndefined();
  });
});

describe('편집 시작', () => {
  it('처음이면 고른 장면을 고친 구간대로, 방송 순서대로 깐다', () => {
    store.judge(broadcastId, candidate(3_000, 4_000));
    store.trim(broadcastId, candidate(1_000, 2_000), { startMs: 500, endMs: 1_800 });
    store.judge(broadcastId, { ...candidate(4_000, 5_000), verdict: 'dropped' });
    const id = editor.start(broadcastId);
    expect(store.edits.get(id)).toEqual({
      id,
      broadcastId,
      name: '젤리컵',
      ...emptyBoard([scene(1, 500, 1_800), scene(2, 3_000, 4_000)]),
    });
  });

  it('다시 누르면 하던 편집본이 열린다. 그사이 고른 장면을 멋대로 넣지 않는다', () => {
    store.judge(broadcastId, candidate(1_000, 2_000));
    const id = editor.start(broadcastId);
    store.judge(broadcastId, candidate(3_000, 4_000));
    expect(editor.start(broadcastId)).toBe(id);
    expect(store.edits.get(id)?.clips).toHaveLength(1);
  });

  it('영상 파일로 시작한 방송에서 고른 장면이 없으면 영상 전체를 깐다', () => {
    const path = join(folder, '짧은 것.mp4');
    const size = { firstMs: 0, width: 64, height: 36, fps: 10 };
    const video = { path, offsetMs: 0, durationMs: 4_064, ...size };
    const id = store.addVideoBroadcast('짧은 것', 'ko', video);
    expect(store.edits.get(editor.start(id))?.clips).toEqual([
      { ...scene(1, 0, 4_064), broadcastId: id },
    ]);
  });

  it('영상 파일로 시작했어도 고른 장면이 있으면 그 장면만 깐다', () => {
    const path = join(folder, '짧은 것.mp4');
    const size = { firstMs: 0, width: 64, height: 36, fps: 10 };
    const video = { path, offsetMs: 0, durationMs: 9_000, ...size };
    const id = store.addVideoBroadcast('짧은 것', 'ko', video);
    store.judge(id, candidate(1_000, 2_000));
    expect(store.edits.get(editor.start(id))?.clips).toEqual([
      { ...scene(1, 1_000, 2_000), broadcastId: id },
    ]);
  });

  it('링크로 찾은 방송은 고른 장면이 없으면 방송 전체를 깔지 않는다', () => {
    expect(store.edits.get(editor.start(broadcastId))?.clips).toEqual([]);
  });

  it('같은 방송으로 하나 더 만들면 빈 편집본이 생기고, 이름이 겹치지 않는다', () => {
    store.judge(broadcastId, candidate(1_000, 2_000));
    editor.start(broadcastId);
    const [second, third] = [editor.startNew(broadcastId), editor.startNew(broadcastId)];
    expect(store.edits.get(second)).toMatchObject({ name: '젤리컵 2', clips: [] });
    expect(store.edits.get(third)?.name).toBe('젤리컵 3');
  });

  it('편집본에 넣은 뒤에 찾기에서 고쳐도 편집본은 그대로다', () => {
    store.judge(broadcastId, candidate(1_000, 2_000));
    const id = editor.start(broadcastId);
    store.trim(broadcastId, candidate(1_000, 2_000), { startMs: 0, endMs: 5_000 });
    store.judge(broadcastId, { ...candidate(1_000, 2_000), verdict: 'dropped' });
    expect(store.edits.get(id)?.clips).toEqual([scene(1, 1_000, 2_000)]);
  });
});

describe('파일 넣기', () => {
  it('영상, 그림, 소리를 알아보고, 읽지 못한 것은 이름을 알려준다. 두 번 넣어도 하나다', async () => {
    const path = (name: string) => join(folder, name);
    makeVideo(path('클립.mp4'), { seconds: 2 });
    makeImage(path('표정.png'), 'red', '40x20');
    makeVideo(path('효과음.m4a'), { seconds: 1, output: ['-vn'] });
    writeFileSync(path('메모.txt'), '글');
    const names = ['클립.mp4', '표정.png', '효과음.m4a', '메모.txt'];
    const { added, failed } = await editor.addFiles(names.map(path));
    expect(added.map((f) => [f.name, f.kind, Math.round(f.durationMs / 100)])).toEqual([
      ['클립.mp4', 'video', 20],
      ['표정.png', 'image', 0],
      ['효과음.m4a', 'sound', 10],
    ]);
    expect(added[1]).toMatchObject({ width: 40, height: 20, missing: false });
    expect(failed).toEqual(['메모.txt']);
    await editor.addFiles([path('클립.mp4')]);
    rmSync(path('클립.mp4'));
    const id = editor.startNew(broadcastId);
    const files = editor.open(id)!.files;
    expect(files.map((f) => [f.name, f.missing])).toEqual([
      ['효과음.m4a', false],
      ['표정.png', false],
      ['클립.mp4', true],
    ]);
  });
});

describe('편집본 열기', () => {
  it('시작한 방송을 맨 앞에 두고, 방송마다 고른 장면과 연결한 파일을 준다', () => {
    store.judge(broadcastId, candidate(3_000, 4_000));
    store.trim(broadcastId, candidate(1_000, 2_000), { startMs: 500, endMs: 1_800 });
    const path = linkVideo();
    const id = editor.start(broadcastId);
    const later = addBroadcast('2', '다음 날');
    store.judge(later, { ...candidate(0, 1_000), verdict: 'dropped' });

    const view = editor.open(id)!;
    expect(view.edit.clips).toHaveLength(2);
    expect(view.broadcasts.map((b) => [b.id, b.title, b.scenes.length])).toEqual([
      [broadcastId, '젤리컵', 2],
      [later, '다음 날', 0],
    ]);
    expect(view.broadcasts[0]).toMatchObject({
      durationMs: 5_000,
      source: { path, status: 'linked' },
      scenes: [
        { startMs: 500, endMs: 1_800, reasons: [{ reaction: 'laugh' }] },
        { startMs: 3_000, endMs: 4_000 },
      ],
    });
    expect(view.memes).toEqual([]);
    expect(editor.open(999)).toBeUndefined();
  });
});

describe('숏츠로 뽑기', () => {
  const saveMeme = async () => {
    const draft = { name: '이걸', tags: [], startMs: 0, endMs: 2_000 };
    return (await library.save(broadcastId, candidate(0, 2_000), draft)).id;
  };

  it('장면과 짤을 놓은 순서대로 잇고, 편집본 이름으로 저장한다', async () => {
    linkVideo();
    const memeId = await saveMeme(); // 파일의 1초부터 3초까지
    const id = store.edits.create(broadcastId, '한타/대승', [
      scene(1, 3_000, 4_000), // 파일의 4초
      { id: 2, kind: 'meme', memeId, startMs: 1_000, endMs: 2_000, framing: CENTER },
      scene(3, 0, 1_000), // 파일의 1초
    ]);
    const { short } = await editor.makeShort(id);
    expect(short).toMatchObject({ editId: id, file: '한타-대승.mp4', durationMs: 3_000 });
    const seconds = secondsShown(join(shortFolder(), '한타-대승.mp4'));
    expect([seconds[30], seconds[90], seconds[150], seconds.length]).toEqual([4, 2, 1, 180]);
    expect(editor.open(id)?.short).toEqual(short);
    expect(editor.pathOf(short.id)).toBe(join(shortFolder(), '한타-대승.mp4'));
  });

  it('삐 소리로 덮은 곳도 파일의 제자리에 맞춘다', async () => {
    linkVideo();
    const bleeps = [{ startMs: 1_000, endMs: 2_000 }];
    const id = store.edits.create(broadcastId, '젤리컵', [{ ...scene(1, 500, 3_000), bleeps }]);
    const { short } = await editor.makeShort(id);
    const heard = [0.05, 0.55, 1.1, 1.55].map((from) =>
      Math.round(soundIn(join(shortFolder(), short.file), from, from + 0.4).tone / 50),
    );
    expect(heard).toEqual([9, 20, 20, 9]);
  });

  it('뽑는 동안 고쳐도, 숏츠에는 뽑기 시작할 때의 클립이 남는다', async () => {
    linkVideo();
    const clips = [scene(1, 0, 500)];
    const id = store.edits.create(broadcastId, '젤리컵', clips);
    const making = editor.makeShort(id);
    store.edits.save(id, { name: '젤리컵', ...emptyBoard([scene(1, 0, 1_000)]) });
    expect((await making).short).toMatchObject({ durationMs: 500, board: { clips } });
  });

  it('다시 뽑아도 먼저 뽑은 파일을 덮어쓰지 않는다. 파일을 지웠으면 그 이름을 다시 쓴다', async () => {
    linkVideo();
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1, 0, 500)]);
    await Promise.all([editor.makeShort(id), editor.makeShort(id)]);
    expect(readdirSync(shortFolder()).sort()).toEqual(['젤리컵 2.mp4', '젤리컵.mp4']);
    rmSync(join(shortFolder(), '젤리컵.mp4'));
    expect((await editor.makeShort(id)).short.file).toBe('젤리컵.mp4');
  });

  it('얹은 화면, 소리, 글자까지 고른 모양으로 뽑는다', async () => {
    linkVideo();
    makeImage(join(folder, '빨강.png'), 'red');
    makeImage(join(folder, '초록.png'), 'lime');
    makeImage(join(folder, '없음.png'), 'black@0');
    const { added } = await editor.addFiles([join(folder, '빨강.png'), join(folder, '글.txt')]);
    const image = fileClip(added[0]!);
    const id = store.edits.create(broadcastId, '얹기', []);
    store.edits.save(id, {
      name: '얹기',
      ...emptyBoard([scene(1, 0, 1_000)]),
      over: [{ ...image, id: 2, atMs: 0, framing: { fit: 'whole', x: 0.5, y: 0, zoom: 0.2 } }],
      canvas: { ...CANVAS, ratio: '16:9' },
    } as never);
    const png = (name: string) => new Uint8Array(readFileSync(join(folder, name)));
    const { short } = await editor.makeShort(id, {
      ...{ shortSide: 720, fps: 30, quality: 'small' },
      letters: {
        ...{ left: 0, top: 620, blank: png('없음.png') },
        pictures: [{ png: png('초록.png'), startMs: 0, endMs: 500 }],
      },
    });
    const out = join(shortFolder(), short.file);
    expect(shapeOf(out)[0]).toBe('h264 1280 720 30/1');
    expect(colorAt(out, 0, 0.5, 0.05)[0]).toBeGreaterThan(200);
    expect(colorAt(out, 0, 0.03, 0.95)[1]).toBeGreaterThan(200);
    expect(colorAt(out, 20, 0.03, 0.95)[1]).toBeLessThan(200);
  });

  it('씌운 효과까지 뽑고, 뽑은 기록에도 남긴다', async () => {
    linkVideo();
    const id = store.edits.create(broadcastId, '효과', []);
    const effects = [effect(2, 'dim', 0.5, 1)];
    store.edits.save(id, { name: '효과', ...emptyBoard([scene(1, 0, 1_500)]), effects });
    const { short } = await editor.makeShort(id);
    const seen = [15, 45, 75].map(
      (frame) => colorAt(join(shortFolder(), short.file), frame, 0.5, 0.5)[0]!,
    );
    expect(seen.map((v) => v > 20)).toEqual([true, false, true]);
    expect(short.board.effects).toEqual(effects);
  });

  it('파일이 방송보다 조금 일찍 끝나면 있는 데까지만 넣는다', async () => {
    linkVideo();
    const id = store.edits.create(broadcastId, '끝', [scene(1, 4_000, 5_500)]);
    const { short } = await editor.makeShort(id);
    expect(short.durationMs).toBe(1_000);
    expect(secondsShown(join(shortFolder(), short.file))).toHaveLength(60);
  });

  it('파일이 없거나 파일에 없는 장면이면 이유를 알려주고 아무것도 남기지 않는다', async () => {
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1, 0, 500)]);
    await expect(editor.makeShort(id)).rejects.toMatchObject({ reason: 'missing' });

    const path = linkVideo();
    const outside = store.edits.create(broadcastId, '밖', [scene(1, 20 * SEC, 21 * SEC)]);
    await expect(editor.makeShort(outside)).rejects.toMatchObject({ reason: 'outside' });

    rmSync(path);
    await expect(editor.makeShort(id)).rejects.toMatchObject({ reason: 'missing' });
    expect(existsSync(shortFolder()) && readdirSync(shortFolder()).length).toBeFalsy();
    expect(editor.open(id)?.short).toBeUndefined();
  });

  it('뽑은 파일을 옮기거나 지웠으면 보여주지 않는다', async () => {
    linkVideo();
    const id = store.edits.create(broadcastId, '젤리컵', [scene(1, 0, 500)]);
    await editor.makeShort(id);
    rmSync(shortFolder(), { recursive: true });
    expect(editor.open(id)?.short).toBeUndefined();
  });
});
