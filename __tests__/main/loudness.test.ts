import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { BLOCK_S, loudnessIn, PER_SECOND } from '@/main/loudness';
import { makeVideo } from '../support/video';

it('10초마다 소리의 크기를 0에서 255까지로 잰다. 소리가 없으면 비어 있다', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'lorecut-loud-'));
  const [loud, mute] = [join(folder, 'a.mp4'), join(folder, 'b.mp4')];
  makeVideo(loud, { seconds: 12 });
  makeVideo(mute, { seconds: 1, output: ['-an'] });
  const first = await loudnessIn(loud, 0);
  expect(first).toHaveLength(BLOCK_S * PER_SECOND);
  expect(first[500]).toBeGreaterThan(20);
  const second = await loudnessIn(loud, 1);
  expect(second[100]).toBeGreaterThan(20);
  expect(second[300]).toBe(0);
  expect(Math.max(...(await loudnessIn(mute, 0)))).toBe(0);
  rmSync(folder, { recursive: true });
});
