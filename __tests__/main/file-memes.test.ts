import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileClip, insertClips } from '@/core/edit';
import type { MemeLabel } from '@/core/meme';
import { FileMemes } from '@/main/file-memes';
import { Store } from '@/main/store';
import { makeImage, makeVideo } from '../support/video';

let folder: string;
let store: Store;
let memes: FileMemes;
const at = (name: string) => join(folder, name);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-file-memes-'));
  store = new Store(at('lorecut.db'));
  memes = new FileMemes(store);
  makeVideo(at('coffin.mp4'), { seconds: 2 });
  makeVideo(at('띠링.m4a'), { seconds: 1, output: ['-vn'] });
  makeImage(at('놀람.png'), 'red');
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const COMMON = { channel: null };
const reopen = () => {
  store.close();
  store = new Store(at('lorecut.db'));
  memes = new FileMemes(store);
};

describe('파일로 짤 넣기', () => {
  it('영상, 그림, 소리를 넣는다. 이름은 파일 이름이고, 파일은 복사하지 않는다', async () => {
    const paths = [at('coffin.mp4'), at('띠링.m4a'), at('놀람.png')];
    const { added, failed } = await memes.add(paths, COMMON);
    expect(failed).toEqual([]);
    reopen();
    const all = memes.all();
    expect(all.map((m) => m.id)).toEqual(added.toReversed());
    expect(all).toMatchObject([
      { name: '놀람', channel: null, media: { kind: 'image', path: paths[2], missing: false } },
      { name: '띠링', tags: [], isMuted: false, usedIn: [], media: { kind: 'sound' } },
      { name: 'coffin', media: { kind: 'video', durationMs: 2_000, name: 'coffin.mp4' } },
    ]);
  });

  it('방송인을 정해서 넣으면 그 방송인의 짤이 된다', async () => {
    await memes.add([at('놀람.png')], { channel: '새벽곰' });
    expect(memes.all()).toMatchObject([{ name: '놀람', channel: '새벽곰' }]);
  });

  it('읽지 못하는 파일은 이름만 알려주고 나머지는 넣는다', async () => {
    writeFileSync(at('글.mp4'), '영상이 아니다');
    const { added, failed } = await memes.add([at('글.mp4'), at('놀람.png')], COMMON);
    expect(added).toHaveLength(1);
    expect(failed).toEqual(['글.mp4']);
  });

  it('공용 밈의 파일 이름이 사전에 있는 밈이면 사전의 글을 채워 둔다', async () => {
    const [name, plain] = ['무야호 원본.mp4', '무야호.mp4'];
    renameSync(at('coffin.mp4'), at(name));
    await memes.add([at(name)], COMMON);
    const [meme] = memes.all();
    expect(meme).toMatchObject({ name: '무야호', entry: '무야호' });
    expect(meme!.line).toBeTruthy();
    expect(meme!.when).toBeTruthy();
    // 방송인의 짤이면 파일 이름을 그대로 쓴다.
    renameSync(at(name), at(plain));
    await memes.add([at(plain)], { channel: '새벽곰' });
    expect(memes.all()[0]).toMatchObject({ name: '무야호', channel: '새벽곰' });
    expect(memes.all()[0]).not.toHaveProperty('entry');
  });

  it('사전에서 골라 넣으면 파일 이름이 달라도 그 밈이 된다', async () => {
    await memes.add([at('coffin.mp4')], { channel: null, entry: '무야호' });
    expect(memes.all()).toMatchObject([
      { name: '무야호', entry: '무야호', media: { name: 'coffin.mp4' } },
    ]);
  });

  it('같은 파일을 다시 넣으면 하나만 남는다. 다른 칸에 넣으면 적은 글을 둔 채 옮긴다', async () => {
    const [id] = (await memes.add([at('놀람.png')], COMMON)).added;
    memes.change(id!, { name: '동공 지진', tags: ['놀람'], when: '들켰을 때' });
    expect((await memes.add([at('놀람.png')], COMMON)).added).toEqual([id]);
    expect(memes.all()).toMatchObject([{ name: '동공 지진', channel: null }]);
    await memes.add([at('놀람.png')], { channel: '새벽곰' });
    expect(memes.all()).toMatchObject([
      { id, name: '동공 지진', when: '들켰을 때', channel: '새벽곰' },
    ]);
  });
});

describe('고치기', () => {
  it('적은 것만 바뀐다. 파일 이름은 그대로다', async () => {
    const [id] = (await memes.add([at('coffin.mp4')], { channel: '새벽곰' })).added;
    const label: MemeLabel = {
      ...{ name: '퇴장', tags: ['망함'], line: '관을 멤', when: '방금 망했을 때' },
      kind: 'event',
    };
    memes.change(id!, label);
    expect(memes.all()).toMatchObject([{ ...label, media: { name: 'coffin.mp4' } }]);
    memes.change(id!, { name: '퇴장', tags: [] });
    expect(memes.all()[0]).not.toHaveProperty('when');
    expect(existsSync(at('coffin.mp4'))).toBe(true);
  });

  it('추천하지 말라고 하고 되돌린다', async () => {
    const [id] = (await memes.add([at('놀람.png')], COMMON)).added;
    memes.mute(id!, true);
    reopen();
    expect(memes.all()[0]!.isMuted).toBe(true);
    memes.mute(id!, false);
    expect(memes.all()[0]!.isMuted).toBe(false);
  });
});

describe('편집본에 쓴 짤', () => {
  /** 짤을 넣은 편집본을 만든다. */
  const use = async (name: string) => {
    const [id] = (await memes.add([at('coffin.mp4')], COMMON)).added;
    const { media } = memes.all().find((m) => m.id === id)!;
    const broadcastId = store.saveBroadcast(
      { platform: 'chzzk', videoNo: '1' },
      { title: '방송', channel: '새벽곰', startedAt: null, durationMs: 5_000 },
      { messages: [], stoppedAtMs: null },
    );
    const clips = insertClips([], 0, [fileClip(media)]);
    return { id: id!, editId: store.edits.create(broadcastId, name, clips), clips, media };
  };

  it('어느 편집본에 썼는지 안다', async () => {
    await use('숏츠');
    expect(memes.all()).toMatchObject([{ usedIn: ['숏츠'] }]);
  });

  it('보관함에서 빼도 파일과 편집본은 그대로다', async () => {
    const { id, editId, clips, media } = await use('숏츠');
    memes.remove(id);
    expect(memes.all()).toEqual([]);
    expect(existsSync(at('coffin.mp4'))).toBe(true);
    expect(store.edits.get(editId)?.clips).toEqual(clips);
    expect(store.files()).toMatchObject([{ id: media.id }]);
  });

  it('쓰지 않은 짤을 빼면 편집에 쓸 파일 목록에도 남지 않는다', async () => {
    const [id] = (await memes.add([at('놀람.png')], COMMON)).added;
    memes.remove(id!);
    expect(store.files()).toEqual([]);
    expect(existsSync(at('놀람.png'))).toBe(true);
  });

  it('편집 화면에서 목록을 치워도 보관함에 넣은 파일은 남는다', async () => {
    await memes.add([at('놀람.png')], COMMON);
    store.removeFile(memes.all()[0]!.media.id);
    expect(memes.all()).toHaveLength(1);
  });

  it('파일을 옮기면 알 수 있고, 다시 고르면 적은 글과 편집본이 이어진다', async () => {
    const { id, editId, clips } = await use('숏츠');
    memes.change(id, { name: '퇴장', tags: [] });
    renameSync(at('coffin.mp4'), at('옮긴 것.mp4'));
    expect(memes.all()).toMatchObject([{ media: { missing: true } }]);
    await memes.find(id, at('옮긴 것.mp4'));
    expect(memes.all()).toMatchObject([
      { id, name: '퇴장', media: { missing: false, name: '옮긴 것.mp4' }, usedIn: ['숏츠'] },
    ]);
    expect(store.edits.get(editId)?.clips).toEqual(clips);
  });

  it('이미 다른 짤이 쓰는 파일을 고르면 바꾸지 않고 알려준다', async () => {
    const { id } = await use('숏츠');
    await memes.add([at('놀람.png')], COMMON);
    const before = memes.all();
    await expect(memes.find(id, at('놀람.png'))).rejects.toMatchObject({ reason: 'taken' });
    expect(memes.all()).toEqual(before);
  });

  it('읽지 못하는 파일을 고르면 그대로 둔다', async () => {
    const { id } = await use('숏츠');
    writeFileSync(at('글.mp4'), '영상이 아니다');
    const before = memes.all();
    await expect(memes.find(id, at('글.mp4'))).rejects.toMatchObject({ reason: 'unreadable' });
    expect(memes.all()).toEqual(before);
    expect(readFileSync(at('글.mp4'), 'utf8')).toBe('영상이 아니다');
  });
});
