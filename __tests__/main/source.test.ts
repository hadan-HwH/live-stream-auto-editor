import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkSource, sourceOf } from '@/main/source';
import { Store } from '@/main/store';
import { makeVideo } from '../support/video';

let folder: string;
let store: Store;
let id: number;
const at = (name: string) => join(folder, name);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-source-'));
  store = new Store(at('lorecut.db'));
  const info = { title: '젤리컵', channel: '새벽곰', startedAt: null };
  id = store.saveBroadcast(
    { platform: 'chzzk', videoNo: '1' },
    { ...info, durationMs: 6_000 },
    { messages: [], stoppedAtMs: null },
  );
  makeVideo(at('방송.mp4'));
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

describe('영상 파일 연결', () => {
  it('파일에서 길이와 크기를 읽어 방송에 연결한다', async () => {
    const linked = await linkSource(store, id, at('방송.mp4'));
    expect(linked).toEqual({
      path: at('방송.mp4'),
      offsetMs: 0,
      firstMs: 0,
      durationMs: 6_000,
      width: 64,
      height: 36,
      fps: 10,
      status: 'linked',
    });
    expect(sourceOf(store, id)).toEqual(linked);
  });

  it('파일을 옮기면 못 찾는다고 하고, 다시 연결하면 맞춰 둔 시작까지 돌아온다', async () => {
    await linkSource(store, id, at('방송.mp4'));
    store.moveSource(id, 1_500);
    renameSync(at('방송.mp4'), at('옮긴 방송.mp4'));
    expect(sourceOf(store, id)).toMatchObject({ status: 'missing', offsetMs: 1_500 });
    expect(await linkSource(store, id, at('옮긴 방송.mp4'))).toMatchObject({
      status: 'linked',
      offsetMs: 1_500,
    });
  });

  it('영상이 아닌 파일을 고르면 먼저 연결한 것을 그대로 둔다', async () => {
    await linkSource(store, id, at('방송.mp4'));
    writeFileSync(at('글.txt'), '영상이 아니다');
    await expect(linkSource(store, id, at('글.txt'))).rejects.toMatchObject({
      reason: 'unreadable',
    });
    expect(sourceOf(store, id)?.path).toBe(at('방송.mp4'));
  });

  it('연결한 적이 없으면 비어 있다', () => {
    expect(sourceOf(store, id)).toBeUndefined();
  });
});

describe('받아쓴 글', () => {
  const piece = { piece: 0, words: [{ text: '안녕', startMs: 1_000, endMs: 1_400 }] };

  beforeEach(async () => {
    await linkSource(store, id, at('방송.mp4'));
    store.savePiece(id, piece);
  });

  it('시작을 맞추거나 옮긴 파일을 다시 연결해도 그대로다', async () => {
    store.moveSource(id, 1_500);
    renameSync(at('방송.mp4'), at('옮긴 방송.mp4'));
    await linkSource(store, id, at('옮긴 방송.mp4'));
    expect(store.transcript(id)).toEqual([piece]);
  });

  it('길이가 1초 이상 다른 파일을 연결하면 지운다', async () => {
    makeVideo(at('다른 녹화본.mp4'), { seconds: 5 });
    await linkSource(store, id, at('다른 녹화본.mp4'));
    expect(store.transcript(id)).toEqual([]);
  });

  it('영상이 아닌 파일을 고르면 그대로 둔다', async () => {
    writeFileSync(at('글.txt'), '영상이 아니다');
    await expect(linkSource(store, id, at('글.txt'))).rejects.toThrow();
    expect(store.transcript(id)).toEqual([piece]);
  });
});
