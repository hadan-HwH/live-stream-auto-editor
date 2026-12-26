import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from 'playwright-core';
import { expect, vi } from 'vitest';
import type { ChatMessage } from '@/core/types';
import { broadcastChats, HOUR } from './broadcast';
import { startFakeSites, type FakeSites } from './fake-sites';
import { fakeYap, say } from './yap';

// 진짜 앱을 숨긴 창으로 켜서 누르고 읽는 도구. 테스트마다 빈 폴더와 가짜 방송 사이트를 새로 쓴다.

const root = resolve(import.meta.dirname, '../..');

export let server: FakeSites;
/** 앱이 기록을 두는 폴더 */
export let folder: string;
/** 앱이 가장 먼저 찾아보는 프로그램 폴더. 여기 있는 가짜 yap은 아무 말도 듣지 못한다 */
export let programs: string;
export let app: ElectronApplication;
export let page: Page;

export const start = () => startWith([]);

/** 가짜 방송에 채팅을 더 올려 두고 앱을 켠다. */
export async function startWith(more: ChatMessage[]) {
  const chats = [...broadcastChats, ...more].sort((a, b) => a.atMs - b.atMs);
  server = await startFakeSites({
    1: { title: '젤리컵', channel: '새벽곰', durationMs: HOUR, chats },
  });
  folder = mkdtempSync(join(tmpdir(), 'lorecut-app-'));
  programs = mkdtempSync(join(tmpdir(), 'lorecut-programs-'));
  fakeYap(programs, say());
  await launch();
}

export async function stop() {
  await app.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
  rmSync(programs, { recursive: true, force: true });
}

/** 앱을 켠다. */
export async function launch() {
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env as Record<string, string>;
  app = await _electron.launch({
    // 키를 잠글 때 이 컴퓨터의 진짜 키체인을 건드리지 않는다.
    args: ['--use-mock-keychain', root],
    env: {
      ...env,
      PATH: [programs, env.PATH].join(delimiter),
      LORECUT_DATA_DIR: folder,
      LORECUT_SITE_URL: server.url,
      LORECUT_HIDDEN: '1',
    },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(10_000);
}

/** 앱을 껐다 켠다. */
export async function relaunch() {
  await app.close().catch(() => {}); // 이미 껐을 수도 있다
  await launch();
}

/** 앱을 껐다 켜고 찾아 둔 방송을 다시 연다. 말로 만든 장면이 있으면 후보가 그만큼 늘어난다. */
export async function reopen(count = 2) {
  await relaunch();
  await openFound(count);
}

/** 첫 화면에서 찾아 둔 방송을 연다. */
export async function openFound(count = 2) {
  await page.getByRole('list', { name: '찾아본 방송' }).getByRole('button').first().click();
  await until(async () => expect(await candidates().count()).toBe(count));
}

export const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, { timeout: 20_000, interval: 100 });

export const button = (name: string | RegExp, exact = false) =>
  page.getByRole('button', { name, exact });

export const enterLink = async (link: string) => {
  await page.getByLabel('다시보기 링크').fill(link);
  await button('장면 찾기').click();
};

export const candidates = () => page.getByRole('list', { name: '후보' }).getByRole('listitem');

export const find = async (count = 2) => {
  await enterLink('https://chzzk.naver.com/video/1');
  await until(async () => expect(await candidates().count()).toBe(count));
};

/** 센 순서로 nth번째 후보를 재생한다. 0번은 0:19:40부터, 1번은 0:49:40부터 40초다. */
export const watch = (nth: number) =>
  candidates()
    .nth(nth)
    .getByRole('button', { name: /장면 보기/ })
    .click();

/** 파일을 고르는 창에서 이 파일을 고른 것처럼 한다. null이면 고르지 않고 닫는다. */
export const choose = (path: string | null) =>
  app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: !file, filePaths: file ? [file] : [] });
  }, path);

/** Finder에서 보기와 휴지통으로 보내기를 진짜로 하지 않고 적어만 둔다. 적은 것을 읽는 함수를 돌려준다. */
export async function watchShell() {
  await app.evaluate(({ shell }) => {
    const asked: string[] = [];
    shell.showItemInFolder = (path) => void asked.push(`보기 ${path}`);
    shell.trashItem = async (path) => void asked.push(`휴지통 ${path}`);
    Object.assign(globalThis, { asked });
  });
  return () => app.evaluate(() => (globalThis as { asked?: string[] }).asked);
}

/** 앱 안에 열린 다시보기 페이지에서 코드를 돌린다. 열려 있지 않으면 undefined */
export const inReplay = <T>(code: string) =>
  app.evaluate(
    async ({ webContents }, [script, site]) => {
      const replay = webContents.getAllWebContents().find((w) => w.getURL().startsWith(site));
      return replay?.executeJavaScript(script) as Promise<T | undefined>;
    },
    [code, server.url] as const,
  );

/** 다른 칸에 가리거나 창 밖으로 나가지 않고 사람 눈에 다 보이는지 */
export const isInSight = (target: Locator) =>
  target.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const corners: [number, number][] = [
      [left + 1, top + 1],
      [right - 1, top + 1],
      [left + 1, bottom - 1],
      [right - 1, bottom - 1],
    ];
    return corners.every(([x, y]) => {
      const seen = document.elementFromPoint(x, y);
      return seen !== null && (element.contains(seen) || seen.contains(element));
    });
  });

/** 방송의 어디를 재생하는지(초). 멈춰 있거나 광고 중이면 null */
export const replayAt = () => inReplay<number | null>('playingAt()');

/** 다시보기 페이지를 몇 번 새로 열었는지 */
export const pageLoads = () =>
  server.requests.filter((r) => /^\/(video|player)\/|^\/watch\?.*&t=/.test(r.path)).length;
