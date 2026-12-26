import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import type { MediaFile } from '@/core/edit';
import type { Store } from './store';
import { readMedia } from './video-file';

// 컴퓨터에서 가져온 영상, 그림, 소리. 파일은 복사하지 않고 위치만 적는다.

/** 최근에 넣은 것부터 */
export const mediaIn = (store: Store): MediaFile[] =>
  store.files().map((file) => ({
    ...file,
    name: basename(file.path),
    missing: !existsSync(file.path),
  }));

/** 파일을 넣는다. 읽지 못한 파일은 이름만 돌려준다. */
export async function addMedia(
  store: Store,
  paths: string[],
): Promise<{ added: MediaFile[]; failed: string[] }> {
  const ids: number[] = [];
  const failed: string[] = [];
  for (const path of paths) {
    try {
      ids.push(store.addFile({ ...(await readMedia(path)), path }));
    } catch (error) {
      console.error(error);
      failed.push(basename(path));
    }
  }
  const all = mediaIn(store);
  return { added: ids.map((id) => all.find((f) => f.id === id)!), failed };
}
