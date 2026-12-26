import { existsSync } from 'node:fs';
import { basename, extname } from 'node:path';
import type { Language } from '@/core/language';
import { isSameFile, offsetFor, type Source } from '@/core/source';
import { VideoError } from './ffmpeg';
import type { Store } from './store';
import { readVideo } from './video-file';

/** 방송에 연결한 영상 파일. 파일이 없어도 기록은 지우지 않는다. */
export function sourceOf(store: Store, broadcastId: number): Source | undefined {
  const saved = store.source(broadcastId);
  return saved && { ...saved, status: existsSync(saved.path) ? 'linked' : 'missing' };
}

export async function linkSource(store: Store, broadcastId: number, path: string): Promise<Source> {
  const info = await readVideo(path);
  const previous = store.source(broadcastId);
  // 영상 파일로 시작한 방송은 그 영상이 곧 방송이다. 다른 영상을 이으면 고른 장면이 모두 어긋난다.
  const isOnlyVideo = store.broadcast(broadcastId)?.platform === 'file';
  if (isOnlyVideo && previous && !isSameFile(info.durationMs, previous)) {
    throw new VideoError('otherVideo', path);
  }
  // 다른 녹화본이면 앞 파일에서 받아쓴 말이 하나도 맞지 않는다.
  if (!isSameFile(info.durationMs, previous)) store.deleteTranscript(broadcastId);
  store.linkSource(broadcastId, {
    path,
    offsetMs: offsetFor(info.durationMs, previous),
    ...info,
  });
  return sourceOf(store, broadcastId)!;
}

/** 채팅 없이 영상 파일만으로 방송을 만든다. 이미 연결해 둔 파일이면 그 방송을 돌려준다. */
export async function startFromVideo(
  store: Store,
  path: string,
  language: Language,
): Promise<{ id: number; isNew: boolean }> {
  const info = await readVideo(path);
  const known = store.linkedTo(path).find((source) => isSameFile(info.durationMs, source));
  if (known) return { id: known.broadcastId, isNew: false };
  const title = basename(path, extname(path));
  const id = store.addVideoBroadcast(title, language, { path, offsetMs: 0, ...info });
  return { id, isNew: true };
}
