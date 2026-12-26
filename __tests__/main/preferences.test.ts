import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Preferences } from '@/main/preferences';

let folder: string;
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'lorecut-preferences-'))));
afterEach(() => rmSync(folder, { recursive: true }));

it('고른 언어를 기억하고, 고른 적이 없거나 파일이 망가졌으면 한국어다', () => {
  const path = join(folder, 'preferences.json');
  expect(new Preferences(path).language()).toBe('ko');
  new Preferences(path).setLanguage('en');
  expect(new Preferences(path).language()).toBe('en');
  writeFileSync(path, '{"language":"xx"}');
  expect(new Preferences(path).language()).toBe('ko');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  writeFileSync(path, '{');
  expect(new Preferences(path).language()).toBe('ko');
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
