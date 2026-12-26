import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import type { ChatMessage } from '@/core/types';
import { answerChzzk } from './fake-chzzk';
import { answerSoop } from './fake-soop';
import { answerYoutube } from './fake-youtube';

/** 세 사이트에서 모두 쓸 수 있는 번호. 유튜브 번호는 열한 글자다 */
export const VIDEO_NO = '12345678901';

export interface FakeVideo {
  title?: string;
  channel?: string;
  durationMs: number;
  adult?: boolean;
  chatOn?: boolean;
  /** 아직 방송 중이다 */
  live?: boolean;
  /** SOOP이 방송을 나눠 담은 파일들의 길이. 적지 않으면 파일 하나다 */
  partsMs?: number[];
  chats?: ChatMessage[];
  /** 이 시각부터 채팅 요청에 계속 500으로 답한다 */
  brokenFromMs?: number;
  /** 채팅 요청을 처음 몇 번만 500으로 답한다 */
  failFirst?: number;
  /** 다시보기 페이지를 열면 연결을 끊는다 */
  pageBroken?: boolean;
  /** 본편이 잠깐 나온 뒤에 광고가 뜬다 */
  lateAd?: boolean;
}

export interface FakeRequest {
  url: URL;
  body: string;
  videos: Record<string, FakeVideo>;
  /** 이 시각부터의 채팅을 달라는 요청에 500으로 답할 차례인지 */
  isBroken: (videoNo: string, fromMs: number) => boolean;
}

/** 답. 비어 있으면 연결을 끊는다 */
export interface FakeAnswer {
  status?: number;
  json?: unknown;
  html?: string;
  xml?: string;
}

/** 그 사이트의 주소가 아니면 undefined */
export type FakeSite = (request: FakeRequest) => FakeAnswer | undefined;

export interface FakeSites {
  url: string;
  videos: Record<string, FakeVideo>;
  requests: { path: string; userAgent: string }[];
  /** 진짜 사이트로 가는 요청을 이 서버로 돌린다 */
  fetch: typeof fetch;
  close: () => Promise<void>;
}

/** 치지직, SOOP, 유튜브처럼 대답하는 가짜 서버. 진짜 시청자의 채팅은 쓰지 않는다. */
export async function startFakeSites(videos: Record<string, FakeVideo>): Promise<FakeSites> {
  const requests: FakeSites['requests'] = [];
  const failures = new Map<string, number>();
  const isBroken = (videoNo: string, fromMs: number) => {
    const { failFirst = 0, brokenFromMs = Infinity } = videos[videoNo]!;
    const failed = failures.get(videoNo) ?? 0;
    if (failed >= failFirst) return fromMs >= brokenFromMs;
    failures.set(videoNo, failed + 1);
    return true;
  };

  const server = createServer(async (req, res) => {
    const path = req.url ?? '/';
    requests.push({ path, userAgent: String(req.headers['user-agent']) });
    const url = new URL(path, 'http://localhost');
    if (url.pathname.startsWith('/media/')) return sendMedia(req, res, url.pathname.slice(7));
    const request = { url, body: await text(req), videos, isBroken };
    for (const site of [answerChzzk, answerSoop, answerYoutube]) {
      const answer = site(request);
      if (answer) return send(res, answer);
    }
    send(res, { status: 404, json: {} });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    videos,
    requests,
    fetch: (input, init) => fetch(String(input).replace(/^https:\/\/[^/]+/, url), init),
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

/** 다시보기 페이지를 연다. 고장 난 페이지면 연결을 끊는다. */
export const openPage = (
  video: FakeVideo | undefined,
  html: (video: FakeVideo) => string,
): FakeAnswer => (!video || video.pageBroken ? {} : { html: html(video) });

function send(res: ServerResponse, { status = 200, json, html, xml }: FakeAnswer) {
  if (status === 200 && json === undefined && html === undefined && xml === undefined) {
    return res.destroy();
  }
  const type = html ? 'text/html' : xml ? 'text/xml' : 'application/json';
  res.writeHead(status, { 'content-type': `${type};charset=UTF-8` });
  res.end(html ?? xml ?? JSON.stringify(json ?? {}));
}

function sendMedia(req: IncomingMessage, res: ServerResponse, name: string) {
  const file = readFileSync(join(import.meta.dirname, 'media', name));
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '') ?? [];
  const start = Number(from ?? 0);
  const end = to ? Number(to) : file.length - 1;
  res.writeHead(from === undefined ? 200 : 206, {
    'content-type': 'video/mp4',
    'accept-ranges': 'bytes',
    'content-range': `bytes ${start}-${end}/${file.length}`,
  });
  res.end(file.subarray(start, end + 1));
}
