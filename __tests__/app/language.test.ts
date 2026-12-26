import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app, find, launch, page, relaunch, server, start, stop, until } from '../support/app';
import { HOUR } from '../support/broadcast';
import { crowd, MIN, steady } from '../support/chat';

beforeAll(start);
afterAll(stop);

const choose = () => page.getByLabel('언어 / Language');

it('언어를 영어로 바꾸면 화면이 바로 영어가 되고, 껐다 켜도 남는다', async () => {
  await page.getByRole('heading', { name: '방송에서 쓸 장면 찾기' }).waitFor();
  await choose().selectOption('en');
  await page.getByRole('heading', { name: 'Find scenes in a stream' }).waitFor();
  expect(await page.locator('html').getAttribute('lang')).toBe('en');

  await app.close();
  await launch();
  await page.getByRole('button', { name: 'Find scenes' }).waitFor();
});

it('한국어로 되돌릴 수 있고, 하던 일은 그대로 있다', async () => {
  await choose().selectOption('ko');
  await page.getByRole('heading', { name: '방송에서 쓸 장면 찾기' }).waitFor();
  await find();
  await page.reload();
  await choose().selectOption('en');
  const list = page.getByRole('list', { name: 'Streams you searched' });
  await until(async () => expect(await list.getByRole('listitem').count()).toBe(1));
});

describe('영어 방송', () => {
  const spoken = () => page.getByLabel('Stream language');

  it('채팅을 보고 영어 방송인 것을 알아서, 영어 반응으로 장면을 찾는다', async () => {
    server.videos['2'] = {
      ...{ title: 'Late night run', channel: 'Tofu', durationMs: HOUR },
      chats: [
        ...steady('watching from home', HOUR),
        ...crowd('LMAO he did it with one second left', 20 * MIN, 30),
        ...crowd('three seconds', 50 * MIN, 20),
      ].sort((a, b) => a.atMs - b.atMs),
    };
    await page.reload();
    await page.getByLabel('Replay link').fill('https://chzzk.naver.com/video/2');
    await page.getByRole('button', { name: 'Find scenes' }).click();
    const found = page.getByRole('list', { name: 'Highlights' }).getByRole('listitem');
    await until(async () => expect(await found.count()).toBe(2));
    expect(await spoken().inputValue()).toBe('en');
    const all = (await found.allInnerTexts()).join('\n');
    expect(all).toContain('lol 30');
    expect(all).toContain('three seconds');
    expect(all).toContain('LMAO he did it with one second left');
  });

  it('말을 바꾸면 그 말에 맞춰 다시 찾고, 앱을 껐다 켜도 남는다', async () => {
    await spoken().selectOption('ko');
    const list = page.getByRole('list', { name: 'Highlights' });
    await until(async () => expect(await list.innerText()).not.toContain('lol 30'));
    await relaunch();
    await page.getByRole('list', { name: 'Streams you searched' }).getByText('Late night').click();
    await until(async () => expect(await spoken().inputValue()).toBe('ko'));
  });
});
