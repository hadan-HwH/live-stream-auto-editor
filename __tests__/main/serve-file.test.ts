import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveFile } from '@/main/serve-file';

let folder: string;
let file: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-serve-'));
  file = join(folder, '영상.mp4');
  writeFileSync(file, '0123456789');
});
afterAll(() => rmSync(folder, { recursive: true }));

const ask = async (range: string | null) => {
  const answer = serveFile(file, range);
  const { status, headers } = answer;
  return { status, body: await answer.text(), range: headers.get('content-range') };
};

describe('영상 파일 내보내기', () => {
  it('범위를 말하지 않으면 처음부터 끝까지 준다', async () => {
    expect(await ask(null)).toEqual({ status: 200, body: '0123456789', range: null });
    expect(serveFile(file, null).headers.get('accept-ranges')).toBe('bytes');
  });

  it('말한 범위만 준다. 그래서 큰 영상도 아무 데로나 바로 옮길 수 있다', async () => {
    expect(await ask('bytes=2-4')).toEqual({ status: 206, body: '234', range: 'bytes 2-4/10' });
    expect(await ask('bytes=7-')).toEqual({ status: 206, body: '789', range: 'bytes 7-9/10' });
    expect(await ask('bytes=8-99')).toEqual({ status: 206, body: '89', range: 'bytes 8-9/10' });
  });

  it('파일보다 뒤를 달라고 하면 범위가 틀렸다고 답한다', async () => {
    expect(await ask('bytes=10-')).toEqual({ status: 416, body: '', range: 'bytes */10' });
  });

  it('파일이 없으면 없다고 답한다', () => {
    expect(serveFile(join(folder, '없음.mp4'), null).status).toBe(404);
  });
});
