import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBroadcast } from '@/main/find';
import { linkSource, startFromVideo } from '@/main/source';
import { Store } from '@/main/store';
import { makeVideo } from '../support/video';

let folder: string;
let store: Store;
const at = (name: string) => join(folder, name);
const start = (name: string) => startFromVideo(store, at(name), 'ko');
const channelOf = (id: number) => store.broadcast(id)!.channel;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-video-'));
  store = new Store(at('lorecut.db'));
  makeVideo(at('젤리컵 결승.mp4'));
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

describe('영상 파일만으로 시작하기', () => {
  it('파일 이름을 제목으로 방송을 만들고, 그 파일을 연결해 둔다', async () => {
    const { id, isNew } = await start('젤리컵 결승.mp4');
    expect(isNew).toBe(true);
    const view = openBroadcast(store, id)!;
    expect(view.broadcast).toMatchObject({
      platform: 'file',
      title: '젤리컵 결승',
      startedAt: null,
      durationMs: 6_000,
      language: 'ko',
      chatStatus: 'ready',
    });
    expect(view.source).toMatchObject({ path: at('젤리컵 결승.mp4'), offsetMs: 0 });
    expect(view.chatCount).toBe(0);
    expect(view.candidates).toEqual([]);
  });

  it('같은 파일을 다시 고르면 새로 만들지 않고 하던 방송을 연다', async () => {
    const { id } = await start('젤리컵 결승.mp4');
    expect(await start('젤리컵 결승.mp4')).toEqual({ id, isNew: false });
    expect(store.broadcasts()).toHaveLength(1);
  });

  it('링크로 찾은 방송에 연결해 둔 파일이면 채팅이 있는 그 방송을 연다', async () => {
    const info = { title: '젤리컵', channel: '새벽곰', startedAt: null, durationMs: 6_000 };
    const chat = { messages: [], stoppedAtMs: null };
    const id = store.saveBroadcast({ platform: 'chzzk', videoNo: '1' }, info, chat);
    await linkSource(store, id, at('젤리컵 결승.mp4'));
    expect(await start('젤리컵 결승.mp4')).toEqual({ id, isNew: false });
  });

  it('같은 이름으로 길이가 다른 영상이 들어와 있으면 다른 방송이다', async () => {
    const { id } = await start('젤리컵 결승.mp4');
    rmSync(at('젤리컵 결승.mp4'));
    makeVideo(at('젤리컵 결승.mp4'), { seconds: 3 });
    const next = await start('젤리컵 결승.mp4');
    expect(next.isNew).toBe(true);
    expect(next.id).not.toBe(id);
  });

  it('영상이 아니면 방송을 만들지 않는다', async () => {
    writeFileSync(at('글.mp4'), '영상이 아니다');
    await expect(start('글.mp4')).rejects.toMatchObject({ reason: 'unreadable' });
    expect(store.broadcasts()).toEqual([]);
  });

  it('옮긴 파일은 다시 연결되고, 길이가 다른 영상은 연결하지 않는다', async () => {
    const { id } = await start('젤리컵 결승.mp4');
    renameSync(at('젤리컵 결승.mp4'), at('옮긴 것.mp4'));
    makeVideo(at('다른 방송.mp4'), { seconds: 3 });
    await expect(linkSource(store, id, at('다른 방송.mp4'))).rejects.toMatchObject({
      reason: 'otherVideo',
    });
    expect(openBroadcast(store, id)!.source?.status).toBe('missing');
    expect((await linkSource(store, id, at('옮긴 것.mp4'))).status).toBe('linked');
  });
});

describe('누구 방송인지', () => {
  it('적지 않으면 이름이 같은 파일이어도 다른 방송인으로 둔다', async () => {
    const first = await start('젤리컵 결승.mp4');
    rmSync(at('젤리컵 결승.mp4'));
    makeVideo(at('젤리컵 결승.mp4'), { seconds: 3 });
    const second = await start('젤리컵 결승.mp4');
    expect(channelOf(first.id)).toBe('젤리컵 결승');
    expect(channelOf(second.id)).not.toBe(channelOf(first.id));
  });

  it('이름을 적었다가 지워도 이름이 같은 다른 파일과 겹치지 않는다', async () => {
    const first = await start('젤리컵 결승.mp4');
    store.setChannel(first.id, '새벽곰');
    rmSync(at('젤리컵 결승.mp4'));
    makeVideo(at('젤리컵 결승.mp4'), { seconds: 3 });
    const second = await start('젤리컵 결승.mp4');
    store.setChannel(first.id, '');
    expect(channelOf(second.id)).not.toBe(channelOf(first.id));
  });

  it('적으면 그 방송인의 방송이 되고, 지우면 처음으로 돌아간다', async () => {
    const { id } = await start('젤리컵 결승.mp4');
    store.setChannel(id, ' 새벽곰 ');
    expect(channelOf(id)).toBe('새벽곰');
    store.setChannel(id, ' ');
    expect(channelOf(id)).toBe('젤리컵 결승');
  });

  it('이름을 적기 전에 그 칸에 넣어 둔 파일 짤도 따라온다', async () => {
    const { id } = await start('젤리컵 결승.mp4');
    const mediaId = store.addFile({
      ...{ path: at('짤.png'), kind: 'image' as const },
      ...{ firstMs: 0, durationMs: 0, width: 10, height: 10 },
    });
    const label = { name: '짤', tags: [] };
    store.addFileMeme({ ...label, mediaId, channel: channelOf(id) });
    store.setChannel(id, '새벽곰');
    expect(store.fileMemes().map((meme) => meme.channel)).toEqual(['새벽곰']);
  });

  it('링크로 찾은 방송의 방송인은 바꾸지 않는다', () => {
    const info = { title: '젤리컵', channel: '새벽곰', startedAt: null, durationMs: 6_000 };
    const chat = { messages: [], stoppedAtMs: null };
    const id = store.saveBroadcast({ platform: 'chzzk', videoNo: '1' }, info, chat);
    store.setChannel(id, '다른 사람');
    expect(channelOf(id)).toBe('새벽곰');
  });
});
