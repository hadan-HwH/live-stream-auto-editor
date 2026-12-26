import { t } from './language';

/** 방송이 올라온 곳 */
export type Platform = 'chzzk' | 'soop' | 'youtube';

interface PlatformInfo {
  /** 화면에 쓰는 이름 */
  name: string;
  web: string;
  /** 다시보기 주소에서 번호 앞에 오는 것 */
  page: string;
  /** 다시보기 주소에서 재생할 시각(초) 앞에 오는 것 */
  time: string;
}
export const PLATFORMS: Record<Platform, PlatformInfo> = {
  chzzk: {
    name: t('치지직'),
    web: 'https://chzzk.naver.com',
    page: '/video/',
    time: '?currentTime=',
  },
  soop: {
    name: 'SOOP',
    web: 'https://vod.sooplive.com',
    page: '/player/',
    time: '?change_second=',
  },
  youtube: { name: t('유튜브'), web: 'https://www.youtube.com', page: '/watch?v=', time: '&t=' },
};

/** 다시보기 하나를 가리키는 값. 링크는 이 값으로 만든다 */
export interface Replay {
  platform: Platform;
  /** 그곳에서 쓰는 다시보기 번호 */
  videoNo: string;
}

/** 방송을 어디서 가져왔는지. 영상 파일만으로 시작했으면 file이고, 다시보기 페이지와 채팅이 없다 */
export type Origin = Platform | 'file';

export const isReplay = (from: { platform: Origin; videoNo: string }): from is Replay =>
  from.platform !== 'file';

export const originName = (platform: Origin) =>
  platform === 'file' ? t('영상 파일') : PLATFORMS[platform].name;

export type LinkProblem = 'empty' | 'live' | 'clip' | 'unknown';
export type ReplayLink = ({ ok: true } & Replay) | { ok: false; reason: LinkProblem };

const NUMBER = /^\d+$/;
const YOUTUBE_ID = /^[\w-]{11}$/;
/** SOOP은 예전 이름(아프리카TV)의 주소도 그대로 열린다 */
const SOOP = /^(vod|play)\.(sooplive\.com|sooplive\.co\.kr|afreecatv\.com)$/;

export function parseReplayLink(input: string): ReplayLink {
  const text = input.trim();
  if (!text) return failed('empty');
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!url) return failed('unknown');

  const host = url.hostname.replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'chzzk.naver.com') return readChzzk(parts);
  if (host === 'youtube.com') return readYoutube(parts, url.searchParams.get('v'));
  if (host === 'youtu.be') return found('youtube', parts[0], YOUTUBE_ID);
  const [, section] = SOOP.exec(host) ?? [];
  if (section === 'play') return failed('live');
  return section ? readSoop(parts) : failed('unknown');
}

function readChzzk([section, id]: string[]): ReplayLink {
  if (section === 'live') return failed('live');
  if (section === 'clips') return failed('clip');
  return section === 'video' ? found('chzzk', id, NUMBER) : failed('unknown');
}

function readSoop(parts: string[]): ReplayLink {
  if (parts.at(-1) === 'catch') return failed('clip');
  const isPlayer = parts[0]?.toLowerCase() === 'player';
  return isPlayer
    ? found(
        'soop',
        parts.find((part) => NUMBER.test(part)),
        NUMBER,
      )
    : failed('unknown');
}

function readYoutube([section, id]: string[], watched: string | null): ReplayLink {
  if (section === 'shorts') return failed('clip');
  if (section === 'watch') return found('youtube', watched, YOUTUBE_ID);
  return section === 'live' ? found('youtube', id, YOUTUBE_ID) : failed('unknown');
}

const failed = (reason: LinkProblem): ReplayLink => ({ ok: false, reason });
const found = (
  platform: Platform,
  videoNo: string | null | undefined,
  shape: RegExp,
): ReplayLink =>
  videoNo && shape.test(videoNo) ? { ok: true, platform, videoNo } : failed('unknown');

/** 다시보기 주소. 시각을 주면 그 시각부터 재생된다. */
export function replayUrl({ platform, videoNo }: Replay, atMs?: number): string {
  const { web, page, time } = PLATFORMS[platform];
  return web + page + videoNo + (atMs === undefined ? '' : time + Math.floor(atMs / 1_000));
}
