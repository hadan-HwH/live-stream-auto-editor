import type { ChatMessage } from '@/core/types';
import { openPage, type FakeRequest, type FakeSite, type FakeVideo } from './fake-sites';

const PAGE_SIZE = 50;
const VERSION = '2.20240101.01.00';

export const answerYoutube: FakeSite = (request) => {
  const { url, body, videos } = request;
  switch (url.pathname) {
    case '/watch':
      return openPage(videos[url.searchParams.get('v')!] ?? { durationMs: 0, title: '' }, (video) =>
        watchHtml(url.searchParams.get('v')!, video),
      );
    case '/live_chat_replay':
      return { html: chatHtml(url.searchParams.get('continuation')!) };
    case '/youtubei/v1/live_chat/get_live_chat_replay': {
      const { context, continuation } = JSON.parse(body);
      return context.client.clientVersion === VERSION
        ? chatPage(continuation, request)
        : { status: 400 };
    }
    default:
      return undefined;
  }
};

/** 이어 받는 값. '주요 채팅'은 일부만 주는 목록이다 */
const nextOf = (list: 'top' | 'all', videoNo: string, from: number) => `${list}:${videoNo}:${from}`;

function playerResponse(video: FakeVideo) {
  const { title = '가짜 방송', channel = '가짜 채널', durationMs, adult, live } = video;
  // 지워졌거나 비공개면 제목도 주지 않는다. 가짜 서버에서는 제목이 빈 영상이다.
  if (!title) return { playabilityStatus: { status: 'ERROR', reason: '볼 수 없는 동영상' } };
  const status = adult ? 'LOGIN_REQUIRED' : live ? 'LIVE_STREAM_OFFLINE' : 'OK';
  return {
    playabilityStatus: { status },
    videoDetails: {
      title,
      author: channel,
      lengthSeconds: String(live ? 0 : Math.round(durationMs / 1_000)),
      ...(live && { isUpcoming: true }),
    },
    microformat: {
      playerMicroformatRenderer: {
        liveBroadcastDetails: { isLiveNow: false, startTimestamp: '2024-12-23T09:00:21+00:00' },
      },
    },
  };
}

const initialData = (videoNo: string, { chatOn = true }: FakeVideo) => ({
  contents: {
    twoColumnWatchNextResults: {
      conversationBar: chatOn
        ? { liveChatRenderer: { isReplay: true, continuations: [reload(videoNo)] } }
        : { conversationBarRenderer: { availabilityMessage: {} } },
    },
  },
});
const reload = (continuation: string) => ({ reloadContinuationData: { continuation } });

function chatHtml(videoNo: string): string {
  const subMenuItems = (['top', 'all'] as const).map((list) => ({
    title: list === 'top' ? '주요 채팅 다시보기' : '실시간 채팅 다시보기',
    selected: list === 'top',
    continuation: reload(nextOf(list, videoNo, 0)),
  }));
  const liveChatContinuation = {
    header: {
      liveChatHeaderRenderer: {
        viewSelector: { sortFilterSubMenuRenderer: { subMenuItems } },
      },
    },
  };
  const data = JSON.stringify({ continuationContents: { liveChatContinuation } });
  return `<!doctype html><script nonce="x">window["ytInitialData"] = ${data};</script>`;
}

function chatPage(continuation: string, { videos, isBroken }: FakeRequest) {
  const [list = '', videoNo = '', index] = continuation.split(':');
  const chats = (videos[videoNo]!.chats ?? []).filter((_, i) => list === 'all' || i % 2 === 0);
  const from = Number(index);
  if (isBroken(videoNo, from && chats[from]!.atMs)) return { status: 500 };
  const next = from + PAGE_SIZE;
  const liveChatContinuation = {
    continuations:
      next < chats.length
        ? [
            {
              liveChatReplayContinuationData: {
                timeUntilLastMessageMsec: 1_000,
                continuation: nextOf(list as 'all', videoNo, next),
              },
            },
          ]
        : [{ playerSeekContinuationData: { continuation: 'seek' } }],
    actions: chats.slice(from, next).map((chat, i) => chatAction(chat, from + i)),
  };
  return { json: { continuationContents: { liveChatContinuation } } };
}

function chatAction({ atMs, kind, text, userNo }: ChatMessage, i: number) {
  // 방송을 시작하기 전에 대기방에 쓴 채팅은 모두 0으로 오고, 얼마나 전인지는 글자로만 온다.
  const seconds = Math.abs(Math.trunc(atMs / 1_000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const common = {
    id: `chat-${i}`,
    timestampText: { simpleText: atMs < 0 ? `-${clock}` : clock },
    authorName: { simpleText: `닉네임${userNo}` },
    authorPhoto: { thumbnails: [{ url: 'https://img' }] },
    authorExternalChannelId: `account-${userNo}`,
  };
  const message = { runs: runsOf(text) };
  const item = {
    chat: { liveChatTextMessageRenderer: { ...common, message } },
    donation: { liveChatPaidMessageRenderer: { ...common, message } },
    subscription: { liveChatMembershipItemRenderer: common },
    gift: { liveChatSponsorshipsGiftPurchaseAnnouncementRenderer: common },
    system: { liveChatViewerEngagementMessageRenderer: { id: common.id, message } },
  }[kind];
  return {
    replayChatItemAction: {
      videoOffsetTimeMsec: String(Math.max(0, atMs)),
      actions: [{ addChatItemAction: { item, clientId: common.id } }],
    },
  };
}

const runsOf = (text: string) =>
  text
    .split(/(\{:[^:]+:\})/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('{:')
        ? { emoji: { emojiId: `UC/${part}`, shortcuts: [part.slice(1, -1)], isCustomEmoji: true } }
        : { text: part },
    );

/**
 * 진짜 페이지처럼 광고가 본편과 같은 영상 태그에서 나온다. 광고 중에는 플레이어에 표시가 붙는다.
 * 전체 화면을 켜면 채팅 다시보기가 화면 반을 차지한다. 채팅은 틀(iframe) 안에 있다.
 */
const watchHtml = (videoNo: string, video: FakeVideo) => `<!doctype html><meta charset="utf-8">
<script nonce="x">var ytInitialPlayerResponse = ${JSON.stringify(playerResponse(video))};var meta = 1;</script>
<script nonce="x">ytcfg.set({"INNERTUBE_CLIENT_NAME":"WEB","INNERTUBE_CLIENT_VERSION":"${VERSION}"});</script>
<script nonce="x">var ytInitialData = ${JSON.stringify(initialData(videoNo, video))};</script>
<header>메뉴</header>
<div id="app">
  <div id="movie_player" class="html5-video-player">
    <video class="video-stream html5-main-video" muted></video>
    <button class="ytp-fullscreen-button" aria-label="전체 화면(f)" onclick="app.requestFullscreen()"></button>
  </div>
  <iframe id="chatframe" srcdoc="<div id='close-button'><button onclick='parent.closeChat()'>X</button></div>"></iframe>
</div>
<script>
  const main = document.querySelector('video');
  const frame = document.querySelector('#chatframe');
  window.closeChat = () => (frame.hidden = true);
  const isFilled = () => document.fullscreenElement === app && frame.hidden;
  const isAd = () => movie_player.classList.contains('ad-showing');
  const playingAt = () => (isAd() || main.paused ? null : main.currentTime);
  const playAd = (thenAt) => {
    movie_player.classList.add('ad-showing');
    main.src = '/media/ad.mp4';
    main.play();
    main.onended = () => {
      main.onended = null;
      movie_player.classList.remove('ad-showing');
      main.src = '/media/replay.mp4';
      main.currentTime = thenAt;
      main.play();
    };
  };
  if (new URLSearchParams(location.search).has('t')) {
    setTimeout(() => playAd(parseInt(new URLSearchParams(location.search).get('t'))), 500);
  }
</script>`;
