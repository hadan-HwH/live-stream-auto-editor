import type { ChatKind } from '@/core/types';
import { openPage, type FakeSite, type FakeVideo } from './fake-sites';

const PAGE_SIZE = 200;
const CODE: Record<ChatKind, number> = {
  chat: 1,
  donation: 10,
  subscription: 11,
  gift: 12,
  system: 30,
};

export const answerChzzk: FakeSite = ({ url, videos, isBroken }) => {
  if (url.pathname.startsWith('/video/')) return openPage(videos[url.pathname.slice(7)], pageHtml);
  const [, videoNo, chats] = /^\/service\/v\d\/videos\/(\d+)(\/chats)?$/.exec(url.pathname) ?? [];
  if (!videoNo) return undefined;
  const video = videos[videoNo];
  if (!video) {
    return { status: 404, json: { code: 404, message: '동영상 정보가 존재하지 않습니다.' } };
  }
  if (!chats) return { json: { code: 200, content: info(videoNo, video) } };
  const fromMs = Number(url.searchParams.get('playerMessageTime'));
  if (isBroken(videoNo, fromMs)) return { status: 500 };
  return { json: { code: 200, content: chatPage(video, fromMs) } };
};

function info(videoNo: string, video: FakeVideo) {
  return {
    videoNo: Number(videoNo),
    videoTitle: video.title ?? '가짜 방송',
    videoType: 'REPLAY',
    duration: Math.round(video.durationMs / 1_000),
    liveOpenDate: '2024-12-23 18:00:21',
    adult: video.adult ?? false,
    videoChatEnabled: video.chatOn ?? true,
    channel: { channelId: 'fake-channel-id', channelName: video.channel ?? '가짜 채널' },
  };
}

function chatPage(video: FakeVideo, fromMs: number) {
  const rest = (video.chats ?? []).filter((m) => m.atMs >= fromMs);
  const videoChats = rest.slice(0, PAGE_SIZE).map((m) => ({
    playerMessageTime: m.atMs,
    messageTime: 1_766_000_000_000 + m.atMs,
    userIdHash: `account-hash-${m.userNo}`,
    content: m.text,
    messageTypeCode: CODE[m.kind],
    messageStatusType: 'NORMAL',
    profile: JSON.stringify({ nickname: `닉네임${m.userNo}`, profileImageUrl: 'https://img' }),
    extras: '{}',
  }));
  // 진짜 서버처럼 다음 쪽이 이번 쪽의 마지막 시각에서 시작해서, 경계의 채팅이 겹쳐 온다.
  const nextPlayerMessageTime =
    rest.length > PAGE_SIZE ? videoChats.at(-1)!.playerMessageTime : null;
  return { nextPlayerMessageTime, previousVideoChats: [], videoChats };
}

/**
 * 진짜 페이지처럼 광고가 먼저 나오고, 끝나면 주소에 적힌 시각부터 본편이 나온다.
 * 채팅창은 닫아 두어도 광고가 시작될 때 다시 열린다. 전체 화면을 켜면 영상과 함께 커진다.
 */
const pageHtml = ({
  lateAd = false,
}: FakeVideo) => `<!doctype html><meta charset="utf-8"><title>가짜 다시보기</title>
<header>메뉴</header>
<div id="wrap">
  <div id="player">
    <video id="main" src="/media/replay.mp4" muted></video>
    <video id="ad" src="/media/ad.mp4" muted></video>
    <button aria-label="전체 화면" onclick="wrap.requestFullscreen()">[ ]</button>
  </div>
  <aside id="chat">
    <button onclick="chat.hidden = true"><span>라이브 채팅 다시보기 닫기</span></button>
  </aside>
</div>
<script>
  const playingAt = () => (main.paused ? null : main.currentTime);
  const playMain = () => {
    main.currentTime = Number(new URLSearchParams(location.search).get('currentTime'));
    main.play();
  };
  if (${lateAd}) playMain();
  setTimeout(() => {
    main.pause();
    ad.play();
    chat.hidden = false;
  }, ${lateAd ? 2_000 : 1_000});
  ad.onended = () => {
    ad.remove();
    playMain();
  };
</script>`;
