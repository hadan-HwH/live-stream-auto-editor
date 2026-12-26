import type { MediaFile } from '@/core/edit';
import type { FileMeme, MemeCard } from '@/core/meme';
import { SEC } from './chat';

// 보관함에 든 짤을 짧게 적는 도구

/** 방송에서 잘라 저장한 짤. 5초짜리이고, 방송 9번의 0초부터다 */
export const memeCard = (id: number, more: Partial<MemeCard> = {}): MemeCard => ({
  id,
  broadcastId: 9,
  name: `짤 ${id}`,
  tags: [],
  startMs: 0,
  endMs: 5 * SEC,
  file: `짤 ${id}.mp4`,
  createdAt: '2024-12-01T00:00:00.000Z',
  isMuted: false,
  title: '지난 방송',
  channel: '두부',
  startedAt: null,
  usedIn: [],
  missing: false,
  words: [],
  ...more,
});

export const media = (id: number, more: Partial<MediaFile> = {}): MediaFile => ({
  id,
  kind: 'video',
  name: `파일 ${id}.mp4`,
  path: `/밈/파일 ${id}.mp4`,
  firstMs: 0,
  durationMs: 3 * SEC,
  width: 1920,
  height: 1080,
  missing: false,
  usedIn: [],
  ...more,
});

/** 파일로 넣은 짤. 방송인을 적지 않으면 공용 밈이다. 파일의 번호는 100을 더한 것이다 */
export const fileMeme = (id: number, more: Partial<FileMeme> = {}): FileMeme => ({
  id,
  channel: null,
  name: `밈 ${id}`,
  tags: [],
  createdAt: '2024-12-01T00:00:00.000Z',
  isMuted: false,
  usedIn: [],
  media: media(100 + id),
  ...more,
});
