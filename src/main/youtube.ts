import { parseTime } from '@/core/time';
import type { ChatKind } from '@/core/types';
import { ReplayError, type Ask, type ChatPage, type FindReplay, type SiteChat } from './site';

// 유튜브 페이지가 스스로 채팅 다시보기를 받는 방법을 그대로 따른다. 페이지에 심어 둔 값을 읽어 이어 받는다.

const WEB = 'https://www.youtube.com';
const CHAT_URL = `${WEB}/youtubei/v1/live_chat/get_live_chat_replay?prettyPrint=false`;
/** 여기 없는 것(안내 문구, 지워진 채팅 등)은 받지 않는다 */
const KIND: Record<string, ChatKind> = {
  liveChatTextMessageRenderer: 'chat',
  liveChatPaidMessageRenderer: 'donation',
  liveChatPaidStickerRenderer: 'donation',
  liveChatMembershipItemRenderer: 'subscription',
  liveChatSponsorshipsGiftPurchaseAnnouncementRenderer: 'gift',
};

interface RawPlayer {
  playabilityStatus: { status: string; reason?: string };
  /** 지워졌거나 비공개인 영상에는 없다 */
  videoDetails?: {
    title: string;
    author: string;
    lengthSeconds: string;
    isLive?: boolean;
    isUpcoming?: boolean;
  };
  microformat?: {
    playerMicroformatRenderer?: { liveBroadcastDetails?: { startTimestamp?: string } };
  };
}

interface Reload {
  reloadContinuationData: { continuation: string };
}

interface RawWatch {
  contents?: {
    twoColumnWatchNextResults?: {
      conversationBar?: { liveChatRenderer?: { isReplay?: boolean; continuations: Reload[] } };
    };
  };
}

interface RawItem {
  message?: { runs?: { text?: string; emoji?: { emojiId: string; shortcuts?: string[] } }[] };
  authorExternalChannelId?: string;
  timestampText?: { simpleText?: string };
}

interface RawAction {
  replayChatItemAction?: {
    videoOffsetTimeMsec: string;
    actions: { addChatItemAction?: { item: Record<string, RawItem> } }[];
  };
}

interface RawChatPage {
  header?: {
    liveChatHeaderRenderer?: {
      viewSelector?: { sortFilterSubMenuRenderer?: { subMenuItems?: { continuation: Reload }[] } };
    };
  };
  continuations?: { liveChatReplayContinuationData?: { continuation: string } }[];
  actions?: RawAction[];
}

interface RawChat {
  continuationContents?: { liveChatContinuation?: RawChatPage };
}

export const findYoutube: FindReplay = async (videoNo, ask) => {
  const html = (await ask(`${WEB}/watch?v=${videoNo}`, (response) => response.text())) ?? '';
  const player = readValue<RawPlayer>(html, 'ytInitialPlayerResponse');
  if (!player) throw new ReplayError('blocked');
  const { playabilityStatus, videoDetails: details, microformat } = player;
  if (/봇|\bbot\b/i.test(playabilityStatus.reason ?? '')) throw new ReplayError('blocked');
  if (!details) throw new ReplayError('notFound');
  if (details.isLive || details.isUpcoming) throw new ReplayError('live');
  if (playabilityStatus.status === 'LOGIN_REQUIRED') throw new ReplayError('adult');
  if (playabilityStatus.status !== 'OK') throw new ReplayError('notFound');

  const watch = readValue<RawWatch>(html, 'ytInitialData');
  const chat = watch?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;
  if (!chat?.isReplay) throw new ReplayError('chatOff');
  const start = chat.continuations[0]!.reloadContinuationData.continuation;
  const version = /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/.exec(html)?.[1] ?? '';
  const live = microformat?.playerMicroformatRenderer?.liveBroadcastDetails;
  return {
    info: {
      title: details.title,
      channel: details.author,
      startedAt: live?.startTimestamp ?? null,
      durationMs: Number(details.lengthSeconds) * 1_000,
    },
    chatPages: (askChat) => chatPages(start, version, askChat),
  };
};

async function* chatPages(start: string, version: string, ask: Ask): AsyncGenerator<ChatPage> {
  let next: string | undefined = await findAllChats(start, ask);
  let untilMs = 0;
  while (next) {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: version, hl: 'ko', gl: 'KR' } },
        continuation: next,
        currentPlayerState: { playerOffsetMs: String(Math.max(0, untilMs - 5_000)) },
      }),
    };
    const answer: RawChat | null = await ask(CHAT_URL, (response) => response.json(), init);
    const page: RawChatPage | undefined = answer?.continuationContents?.liveChatContinuation;
    if (!page) throw new ReplayError('blocked');
    const chats = (page.actions ?? []).flatMap(readChats);
    untilMs = Math.max(untilMs, chats.at(-1)?.atMs ?? 0);
    next = page.continuations?.[0]?.liveChatReplayContinuationData?.continuation;
    yield { chats, untilMs };
  }
}

/** 처음에는 '주요 채팅'만 고른 목록이 나온다. 그 옆의 '실시간 채팅'으로 바꿔야 모든 채팅이 온다. */
async function findAllChats(start: string, ask: Ask): Promise<string> {
  const url = `${WEB}/live_chat_replay?continuation=${start}`;
  const html = (await ask(url, (response) => response.text())) ?? '';
  const page = readValue<RawChat>(html, 'ytInitialData')?.continuationContents
    ?.liveChatContinuation;
  const menu = page?.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer;
  const all = menu?.subMenuItems?.[1];
  if (!all) throw new ReplayError('blocked');
  return all.continuation.reloadContinuationData.continuation;
}

function readChats({ replayChatItemAction: replayed }: RawAction): SiteChat[] {
  return (replayed?.actions ?? []).flatMap(({ addChatItemAction }) => {
    const [name = '', item] = Object.entries(addChatItemAction?.item ?? {})[0] ?? [];
    const kind = KIND[name];
    if (!kind || !item) return [];
    // 방송을 시작하기 전에 쓴 채팅은 모두 0초로 오고, 얼마나 전인지는 '-1:05' 같은 글자로만 온다.
    const shownMs = parseTime(item.timestampText?.simpleText ?? '') ?? 0;
    const atMs = shownMs < 0 ? shownMs : Number(replayed!.videoOffsetTimeMsec);
    return [{ atMs, kind, text: textOf(item), userId: item.authorExternalChannelId ?? '' }];
  });
}

const textOf = ({ message }: RawItem) =>
  (message?.runs ?? [])
    .map(({ text, emoji }) => {
      const name = emoji?.shortcuts?.[0] ?? emoji?.emojiId ?? '';
      return text ?? `{:${name.replaceAll(':', '')}:}`;
    })
    .join('');

/** 페이지에 `이름 = {…};`로 적힌 값을 읽는다. 글자 안의 괄호는 세지 않는다. */
function readValue<T>(html: string, name: string): T | null {
  const start = new RegExp(`${name}(?:"\\])? *= *(?=\\{)`).exec(html);
  if (!start) return null;
  const from = start.index + start[0].length;
  let depth = 0;
  let inText = false;
  for (let i = from; i < html.length; i++) {
    const char = html[i];
    if (inText && char === '\\') i++;
    else if (char === '"') inText = !inText;
    else if (!inText && char === '{') depth++;
    else if (!inText && char === '}' && --depth === 0) return JSON.parse(html.slice(from, i + 1));
  }
  return null;
}
