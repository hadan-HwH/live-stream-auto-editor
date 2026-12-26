import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Frames } from '@/main/frames';
import { firstPicture, makeVideo } from '../support/video';

let folder: string;
let source: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-frames-'));
  source = join(folder, '방송.mp4');
  makeVideo(source, { size: '640x360' });
});
afterAll(() => rmSync(folder, { recursive: true }));

/** 그림이 시험용 영상의 몇 초인지 */
const secondOf = (jpeg: Buffer) => {
  const file = join(folder, '그림.jpg');
  writeFileSync(file, jpeg);
  // JPEG는 밝기를 0에서 255까지로 적는다. 영상이 쓰는 16에서 235로 되돌린다.
  const brightness = (firstPicture(file, 2, 2)[0]![0]! * 219) / 255 + 16;
  return Math.round((brightness - 40) / 30);
};

describe('영상의 한 장면을 그림으로 꺼내기', () => {
  it('그 시각의 화면을 꺼낸다', async () => {
    const frames = new Frames();
    expect(secondOf(await frames.at(source, 2_500))).toBe(2);
    expect(secondOf(await frames.at(source, 5_000))).toBe(5);
  });

  it('여러 장을 한꺼번에 달라고 해도 모두 꺼낸다', async () => {
    const frames = new Frames();
    const seconds = [0, 1, 2, 3, 4, 5, 0, 1];
    const pictures = await Promise.all(seconds.map((s) => frames.at(source, s * 1_000 + 100)));
    expect(pictures.map(secondOf)).toEqual(seconds);
  });

  it('한 번 꺼낸 그림은 다시 만들지 않는다', async () => {
    const frames = new Frames();
    const first = await frames.at(source, 1_000);
    expect(await frames.at(source, 1_000)).toBe(first);
  });

  it('파일이 없거나 파일에 없는 시각이면 실패하고, 나중에 다시 해 볼 수 있다', async () => {
    const frames = new Frames();
    const late = join(folder, '나중에.mp4');
    await expect(frames.at(late, 0)).rejects.toThrow();
    await expect(frames.at(source, 60_000)).rejects.toThrow();
    makeVideo(late);
    expect(secondOf(await frames.at(late, 0))).toBe(0);
  });
});
