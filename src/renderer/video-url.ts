import type { ClipKind } from '@/core/api';
import type { Clip, NewClip } from '@/core/edit';
import type { Material } from '@/core/material';

// 영상 파일의 주소. 앱이 id로 파일을 찾아 내보낸다(src/main/video-scheme.ts).

/** 다른 파일을 연결하면 주소도 바뀌도록 파일 위치를 뒤에 붙인다. */
export const sourceUrl = (broadcastId: number, path: string) =>
  `media://source/${broadcastId}?${encodeURIComponent(path)}`;

export const memeUrl = (id: number) => `media://meme/${id}`;
export const fileUrl = (id: number) => `media://file/${id}`;

/** 클립이 어느 방송, 짤, 파일에서 왔는지 */
export const originOf = (clip: Clip): [ClipKind, number] =>
  clip.kind === 'scene'
    ? ['source', clip.broadcastId]
    : clip.kind === 'meme'
      ? ['meme', clip.memeId]
      : ['file', clip.fileId];

/** 클립이 쓰는 영상의 주소. 쓸 수 없는 클립이면 null이다. */
export function clipUrl(clip: Clip | NewClip, { path, problem }: Material): string | null {
  if (problem) return null;
  if (clip.kind === 'meme') return memeUrl(clip.memeId);
  return clip.kind === 'file' ? fileUrl(clip.fileId) : sourceUrl(clip.broadcastId, path!);
}

/** 클립의 첫 장면을 작은 그림으로 볼 주소. isBig이면 자세히 볼 만큼 큰 그림이다 */
export function frameUrl(clip: Clip | NewClip, material: Material, isBig = false): string | null {
  const url = clipUrl(clip, material);
  const frame = `frame=${(clip.still ?? clip.startMs) + material.offsetMs}${isBig ? '&big' : ''}`;
  return url && `${url}${url.includes('?') ? '&' : '?'}${frame}`;
}
