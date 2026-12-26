import { setTimeout as sleep } from 'node:timers/promises';
import { shell, WebContentsView, type BrowserWindow } from 'electron';
import type { Bounds, ReplayState } from '@/core/api';
import { ReplayFollower, type ReplayPage } from '@/core/replay-follower';
import { replayUrl, type Platform, type Replay } from '@/core/replay-link';
import type { Broadcast } from '@/core/types';
import { REPLAY_PAGES, type ReplayPageCode } from './replay-pages';
import { siteUrl } from './settings';

const LOOK_EVERY_MS = 300;
const PRESS_TRIES = 20;
/** 페이지의 코드와 섞이지 않게 따로 돌리는 공간 */
const WORLD = 1_000;

interface OpenPage {
  view: WebContentsView;
  broadcast: Broadcast & Replay;
  code: ReplayPageCode;
  follower: ReplayFollower;
  /** 전체 화면 버튼을 앞으로 몇 번 더 눌러 볼지 */
  fillTries: number;
  /**
   * 채팅창 닫기 버튼을 앞으로 몇 번 더 찾아볼지. 한 번 닫으면 0이라, 사용자가 다시 연 채팅창은 그대로 둔다.
   * 치지직은 광고가 시작되면 채팅창을 다시 연다. 그래서 광고가 끝난 뒤 한 번 더 닫는다.
   */
  chatTries: number;
}

/**
 * 다시보기 페이지를 앱 안에 띄운다.
 * 페이지는 한 번만 열고 재생 위치만 옮긴다. 그래서 치지직과 SOOP에서는 광고가 처음 열 때만 나온다.
 * 유튜브는 옮길 때도 광고를 틀 때가 있다.
 */
export class ReplayPlayer {
  private open: OpenPage | null = null;
  private bounds: Bounds = { x: 0, y: 0, width: 0, height: 0 };
  private last = '';

  constructor(
    private readonly window: BrowserWindow,
    private readonly onState: (state: ReplayState) => void,
  ) {}

  /** 그 시각부터 재생한다. untilMs가 있으면 거기서 멈춘다. */
  play(broadcast: Broadcast & Replay, atMs: number, untilMs?: number) {
    if (this.open?.broadcast.id === broadcast.id && this.isOnPage(this.open)) {
      this.open.fillTries = PRESS_TRIES;
      this.open.follower.goTo(atMs, untilMs);
      return;
    }
    this.close();
    const view = this.createView(broadcast.platform);
    const follower = new ReplayFollower();
    follower.opened(atMs, untilMs);
    this.open = {
      view,
      broadcast,
      code: REPLAY_PAGES[broadcast.platform](broadcast.durationMs),
      follower,
      fillTries: PRESS_TRIES,
      chatTries: PRESS_TRIES,
    };
    this.window.contentView.addChildView(view);
    this.place(this.bounds);
    this.tell({ status: 'loading', atMs });
    // 실패는 did-fail-load에서 알린다.
    view.webContents.loadURL(siteUrl(replayUrl(broadcast, atMs))).catch(() => {});
    void this.watch(this.open);
  }

  pause() {
    if (this.open) void this.run(this.open, this.open.code.pause);
  }

  /** 화면에서 잰 자리(CSS 픽셀)에 맞춰 놓는다. */
  place(bounds: Bounds) {
    this.bounds = bounds;
    const zoom = this.window.webContents.getZoomFactor();
    const scale = (n: number) => Math.round(n * zoom);
    this.open?.view.setBounds({
      x: scale(bounds.x),
      y: scale(bounds.y),
      width: scale(bounds.width),
      height: scale(bounds.height),
    });
  }

  close() {
    if (!this.open) return;
    const { view } = this.open;
    this.open = null;
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(view);
    view.webContents.close();
    this.tell({ status: 'closed', atMs: null });
  }

  private createView(platform: Platform): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        partition: `persist:${platform}`,
        sandbox: true,
        // 페이지를 열어도 앱 화면에서 쓰던 키보드를 가져가지 않는다.
        focusOnNavigation: false,
        // 페이지의 전체 화면 버튼을 눌러도 창은 그대로 두고 이 칸만 채운다.
        disableHtmlFullscreenWindowResize: true,
      },
    });
    view.setBackgroundColor('#000000');
    view.setBorderRadius(8);
    const { webContents } = view;
    webContents.session.setPermissionRequestHandler((_, permission, allow) =>
      allow(permission === 'fullscreen'),
    );
    webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    webContents.on('did-fail-load', (_, code, reason, url, isMainFrame) => {
      const cancelled = code === -3;
      if (!isMainFrame || cancelled || this.open?.view !== view) return;
      console.error(`다시보기를 열지 못함: ${reason} ${url}`);
      this.close();
      this.tell({ status: 'failed', atMs: null });
    });
    return view;
  }

  private async watch(open: OpenPage) {
    const { code, follower } = open;
    while (this.open === open) {
      const page = this.isOnPage(open) ? await this.run<ReplayPage>(open, code.look) : null;
      if (this.open !== open) return;
      if (page) open.fillTries = await this.press(open, open.fillTries, fill(code.fillButton));

      const { state, seekToMs, pause, endsInMs } = follower.see(page);
      if (seekToMs !== undefined) await this.run(open, code.seek(seekToMs));
      if (pause) await this.run(open, code.pause);
      if (state.status === 'ad') open.chatTries = PRESS_TRIES;
      if (state.status === 'playing' && code.closeChatButton) {
        open.chatTries = await this.press(open, open.chatTries, click(code.closeChatButton));
      }
      this.tell(state);
      await sleep(Math.min(LOOK_EVERY_MS, endsInMs ?? LOOK_EVERY_MS));
    }
  }

  /**
   * 메뉴와 채팅을 빼고 영상만 칸에 꽉 차도록 페이지의 버튼을 대신 누른다.
   * 더 누를 필요가 없으면 0, 아직이면 남은 횟수를 돌려준다.
   */
  private async press(open: OpenPage, tries: number, script: string): Promise<number> {
    return tries === 0 || (await this.run<boolean>(open, script)) ? 0 : tries - 1;
  }

  private async run<T>({ view, code }: OpenPage, script: string): Promise<T | null> {
    const { webContents } = view;
    try {
      return (await (code.inPage
        ? webContents.executeJavaScript(script, true)
        : webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: script }], true))) as T;
    } catch {
      return null; // 페이지가 넘어가는 중이거나 막 닫혔다. 다음에 다시 본다.
    }
  }

  /** 페이지 안의 링크를 누르거나 다음 영상이 이어져서 다른 영상으로 넘어가지 않았는지 */
  private isOnPage({ view, broadcast }: OpenPage): boolean {
    const here = URL.parse(view.webContents.getURL());
    const page = new URL(replayUrl(broadcast));
    const sameVideo = here?.searchParams.get('v') === page.searchParams.get('v');
    return here?.pathname === page.pathname && sameVideo;
  }

  private tell(state: ReplayState) {
    const text = JSON.stringify(state);
    if (text === this.last) return;
    this.last = text;
    this.onState(state);
  }
}

const click = (button: string) => `(() => {
  const button = ${button};
  button?.click();
  return !!button;
})()`;

/** 눌러도 바로 커지지 않을 수 있어서, 커진 것을 볼 때까지 누른다. */
const fill = (button: string) => `(() => {
  if (document.fullscreenElement) return true;
  ${button}?.click();
  return false;
})()`;
