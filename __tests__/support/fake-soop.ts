import type { ChatMessage } from '@/core/types';
import { openPage, type FakeSite, type FakeVideo } from './fake-sites';

const CHAT_URL = '/php/ChatLoadSplit.php';
/** 채팅은 5분씩 나눠 준다 */
const CHUNK_SEC = 300;

export const answerSoop: FakeSite = ({ url, body, videos, isBroken }) => {
  if (url.pathname.startsWith('/player/')) return openPage(videos[url.pathname.slice(8)], pageHtml);
  if (url.pathname === '/station/video/a/view') {
    const videoNo = new URLSearchParams(body).get('nTitleNo')!;
    return { json: info(videoNo, videos[videoNo]) };
  }
  if (url.pathname !== CHAT_URL) return undefined;

  const [videoNo = '', part] = url.searchParams.get('rowKey')!.split('_');
  const video = videos[videoNo]!;
  const partMs = partsOf(video)
    .slice(0, Number(part))
    .reduce((sum, ms) => sum + ms, 0);
  const fromMs = partMs + Number(url.searchParams.get('startTime')) * 1_000;
  if (isBroken(videoNo, fromMs)) return { status: 500 };
  const chats = (video.chats ?? []).filter(
    ({ atMs }) =>
      atMs >= fromMs &&
      atMs < fromMs + CHUNK_SEC * 1_000 &&
      atMs < partMs + partsOf(video)[Number(part)]!,
  );
  // 진짜 서버처럼 그 5분에 채팅이 없으면 404로 답한다.
  if (chats.length === 0) return { status: 404 };
  const items = chats.map((chat, i) => chatXml(chat, partMs, i)).join('');
  return {
    xml: `<?xml version="1.0" encoding="utf-8"?>\n<root><version>1.1.0</version>${items}</root>\n`,
  };
};

const partsOf = ({ partsMs, durationMs }: FakeVideo) => partsMs ?? [durationMs];

function info(videoNo: string, video: FakeVideo | undefined) {
  if (!video) return { result: -1, data: { code: -6221, message: '존재하지 않는 동영상입니다.' } };
  const { title = '가짜 방송', channel = '가짜 채널', adult, chatOn = true } = video;
  const files = partsOf(video).map((duration, part) => ({
    duration,
    file_order: part + 1,
    chat: `https://videoimg.sooplive.com${CHAT_URL}?rowKey=${videoNo}_${part}_c`,
  }));
  return {
    result: 1,
    data: {
      title_no: Number(videoNo),
      full_title: title,
      writer_nick: channel,
      total_file_duration: video.durationMs,
      broad_start: '2024-12-23 18:00:21',
      chat_duration: CHUNK_SEC,
      show_chat: chatOn ? 'Y' : 'N',
      adult_status: adult ? 'notLogin' : 'pass',
      file_type: 'REVIEW',
      files: adult ? [] : files,
    },
  };
}

/** 닉네임과 아이디는 진짜처럼 온다. 같은 사람이 두 번 접속하면 아이디 뒤에 번호가 붙는다. */
function chatXml({ atMs, kind, text, userNo }: ChatMessage, partMs: number, i: number): string {
  const time = `<t>${((atMs - partMs) / 1_000).toFixed(3)}</t>`;
  const id = `account${userNo}${i % 3 === 2 ? '(2)' : ''}`;
  const from = `<u>${id}</u><n><![CDATA[닉네임${userNo}]]></n>`;
  const said = `<m><![CDATA[${text.replace(/\{:([^:]+):\}/g, '/$1/')}]]></m>`;
  switch (kind) {
    case 'chat':
      return `<chat>${said}${from}<c>0</c>${time}</chat>`;
    case 'donation':
      return `<balloon>${from}<c>50</c>${time}</balloon>`;
    case 'subscription':
      return `<follow>${from}<acperiod>3</acperiod>${time}</follow>`;
    default:
      return `<setfan>${from}${time}</setfan>`;
  }
}

/**
 * 진짜 페이지처럼 광고가 먼저 나오고, 끝나면 주소에 적힌 시각부터 본편이 나온다.
 * 방송이 여러 파일이면 영상 태그의 시각은 그 파일의 처음부터 센다.
 * 다른 파일로 옮기는 동안에는 잠깐 영상이 없고, 재생하던 중이었을 때만 이어서 재생한다.
 */
const pageHtml = (
  video: FakeVideo,
) => `<!doctype html><meta charset="utf-8"><title>가짜 SOOP</title>
<header>메뉴</header>
<div id="player">
  <video id="video" src="/media/replay.mp4" muted></video>
  <video id="adVideo" src="/media/ad.mp4" muted></video>
  <button class="btn_fullScreen_mode" onclick="player.requestFullscreen()"><span>전체화면(f)</span></button>
</div>
<aside>채팅</aside>
<script>
  const parts = ${JSON.stringify(partsOf(video).map((ms) => ms / 1_000))};
  const main = document.querySelector('#video');
  const ad = document.querySelector('#adVideo');
  const place = (second) => {
    let part = 0;
    while (second >= parts[part]) second -= parts[part++];
    return [part, second];
  };
  const playerController = { playIdx: 0, isChangeFileSeeking: false };
  const isFilled = () => document.fullscreenElement === player;
  const playingAt = () => {
    if (main.paused || playerController.isChangeFileSeeking) return null;
    return parts.slice(0, playerController.playIdx).reduce((a, b) => a + b, 0) + main.currentTime;
  };
  window.vodCore = {
    playerController,
    fileItems: parts.map((duration) => ({ duration: String(duration) })),
    play: () => main.play(),
    pause: () => main.pause(),
    seek(wanted) {
      if (playerController.isChangeFileSeeking || main.readyState < 1) return;
      const [part, second] = place(wanted);
      if (part === playerController.playIdx) return void (main.currentTime = second);
      const wasPlaying = !main.paused;
      playerController.isChangeFileSeeking = true;
      playerController.playIdx = part;
      main.removeAttribute('src');
      main.load();
      setTimeout(() => {
        main.src = '/media/replay.mp4';
        main.currentTime = second;
        playerController.isChangeFileSeeking = false;
        if (wasPlaying) main.play();
      }, 600);
    },
  };
  setTimeout(() => ad.play(), 1_000);
  ad.onended = () => {
    ad.style.display = 'none';
    const [part, second] = place(Number(new URLSearchParams(location.search).get('change_second')));
    playerController.playIdx = part;
    main.currentTime = second;
    main.play();
  };
</script>`;
