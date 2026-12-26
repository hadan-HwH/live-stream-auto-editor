import type { ChatKind } from '@/core/types';
import { ReplayError, type Ask, type ChatPage, type FindReplay, type SiteChat } from './site';

const INFO_URL = 'https://api.m.sooplive.com/station/video/a/view';
/** 채팅 XML의 태그. 여기 없는 것(팬클럽 가입 알림 등)은 받지 않는다. ogq는 그림 이모티콘이다 */
const KIND: Record<string, ChatKind> = {
  chat: 'chat',
  ogq: 'chat',
  balloon: 'donation',
  adballoon: 'donation',
  follow: 'subscription',
};
// 채팅 글(CDATA)에 태그처럼 생긴 글자가 있어도 거기서 끊지 않는다.
const ITEM = new RegExp(
  `<(${Object.keys(KIND).join('|')})>((?:<!\\[CDATA\\[.*?\\]\\]>|(?!</\\1>).)*)</\\1>`,
  'gs',
);
const FIELD = /<(\w+)>(?:<!\[CDATA\[(.*?)\]\]>|([^<]*))<\/\1>/gs;
/** SOOP은 이모티콘을 /이름/으로 적는다. 날짜, 분수, 주소의 빗금은 아니다 */
const EMOTES = /(?<![\w:/.])(?:\/[가-힣ㄱ-ㅣ\w]{1,20}\/)+/g;

interface RawFile {
  duration: number;
  chat: string;
}

interface RawInfo {
  full_title: string;
  writer_nick: string;
  total_file_duration: number;
  broad_start: string | null;
  /** 채팅을 몇 초씩 나눠 주는지 */
  chat_duration: number;
  show_chat: 'Y' | 'N';
  adult_status: string;
  file_type: string;
  /** 긴 방송은 여러 파일로 나뉜다 */
  files: RawFile[];
}

export const findSoop: FindReplay = async (videoNo, ask) => {
  const answer = await ask(
    INFO_URL,
    (response) => response.json() as Promise<{ result: number; data: RawInfo }>,
    {
      method: 'POST',
      body: new URLSearchParams({ nTitleNo: videoNo, nApiLevel: '11', nPlaylistIdx: '0' }),
    },
  );
  if (answer?.result !== 1) throw new ReplayError('notFound', { cause: answer?.data });
  const { data } = answer;
  if (data.file_type === 'CATCH') throw new ReplayError('clip');
  if (data.files.length === 0) {
    throw new ReplayError(data.adult_status === 'pass' ? 'notFound' : 'adult');
  }
  if (data.show_chat !== 'Y') throw new ReplayError('chatOff');
  return {
    info: {
      title: data.full_title,
      channel: data.writer_nick,
      // SOOP도 한국 시각을 시간대 표시 없이 준다.
      startedAt: data.broad_start && `${data.broad_start.replace(' ', 'T')}+09:00`,
      durationMs: data.total_file_duration,
    },
    chatPages: (askChat) => chatPages(data, askChat),
  };
};

async function* chatPages({ files, chat_duration }: RawInfo, ask: Ask): AsyncGenerator<ChatPage> {
  const stepMs = (chat_duration || 300) * 1_000;
  let fileStartMs = 0;
  for (const { duration, chat } of files) {
    for (let fromMs = 0; fromMs < duration; fromMs += stepMs) {
      const url = `${chat}&startTime=${fromMs / 1_000}`;
      // 그동안 채팅이 하나도 없으면 404로 답한다.
      const xml = (await ask(url, (response) => response.text())) ?? '';
      const untilMs = fileStartMs + Math.min(fromMs + stepMs, duration);
      yield { chats: readChats(xml, fileStartMs), untilMs };
    }
    fileStartMs += duration;
  }
}

function readChats(xml: string, fileStartMs: number): SiteChat[] {
  return [...xml.matchAll(ITEM)].map(([, tag = '', item = '']) => {
    const fields = [...item.matchAll(FIELD)].map(([, name, text, plain]) => [name, text ?? plain]);
    const { t, m = '', u, s: sender = '' } = Object.fromEntries(fields) as Record<string, string>;
    const said = m.replace(EMOTES, (names) => names.replace(/\/([^/]+)\//g, '{:$1:}'));
    return {
      atMs: fileStartMs + Math.round(Number(t) * 1_000),
      kind: KIND[tag]!,
      text: tag === 'ogq' ? `{:OGQ:} ${said}`.trim() : said,
      // 두 군데서 접속하면 아이디 뒤에 (2)가 붙는다.
      userId: (u ?? sender).replace(/\(\d+\)$/, ''),
    };
  });
}
