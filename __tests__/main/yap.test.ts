import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findYap, hear } from '@/main/yap';
import { fakeYap, say } from '../support/yap';

let folder: string;
let wav: string;
const at = (name: string) => join(folder, name);
/** 이 일을 하는 가짜 yap */
const yap = (script: string) => {
  const tools = mkdtempSync(at('tools-'));
  fakeYap(tools, script);
  return join(tools, 'yap');
};
const makeSound = (file: string, seconds: number) =>
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine', '-t', String(seconds)],
    ...['-ar', '16000', '-ac', '1', file],
  ]);

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-yap-'));
  wav = at('소리.wav');
  makeSound(wav, 1);
});
afterAll(() => rmSync(folder, { recursive: true }));

describe('yap 찾기', () => {
  const system = { platform: 'darwin', release: '25.6.0' };
  const reasonOf = (options: Parameters<typeof findYap>[0]) => {
    try {
      return findYap(options);
    } catch (error) {
      return (error as { reason: string }).reason;
    }
  };

  it('설치된 곳을 알려준다. 없으면 없다고 한다', () => {
    fakeYap(at('tools'), 'exit 0');
    expect(reasonOf({ system, folders: [at('없는 폴더'), at('tools')] })).toBe(at('tools/yap'));
    expect(reasonOf({ system, folders: [at('없는 폴더')] })).toBe('noYap');
  });

  it('macOS가 26보다 낮거나 맥이 아니면 쓸 수 없다고 한다', () => {
    fakeYap(at('tools'), 'exit 0');
    const on = (platform: string, release: string) =>
      reasonOf({ system: { platform, release }, folders: [at('tools')] });
    expect(on('darwin', '24.6.0')).toBe('oldSystem');
    expect(on('linux', '26.0.0')).toBe('oldSystem');
    expect(on('darwin', '26.0.0')).toBe(at('tools/yap'));
  });
});

describe('소리를 글로 옮기기', () => {
  it('한국어로 듣고, 낱말마다 시각을 읽는다. 정수 밀리초다', async () => {
    const heard = say(['안녕하세요', 0.0004, 0.8], ['오늘은', 1.23456, 1.6]);
    const checked = `[ "$1 $2 $3 $4 $5" = "transcribe --locale ko-KR --json --word-timestamps" ] || exit 1`;
    expect(await hear(yap(`${checked}\n[ -f "$6" ] && ${heard}`), wav, 'ko')).toEqual([
      { text: '안녕하세요', startMs: 0, endMs: 800 },
      { text: '오늘은', startMs: 1_235, endMs: 1_600 },
    ]);
  });

  it('말이 없으면 낱말도 없다', async () => {
    expect(await hear(yap(say()), wav, 'ko')).toEqual([]);
  });

  it('성공했다고 알려도 결과가 JSON이 아니면 실패다', async () => {
    await expect(hear(yap('echo "Cancelled"'), wav, 'ko')).rejects.toThrow();
    await expect(hear(yap('exit 0'), wav, 'ko')).rejects.toThrow();
    await expect(hear(yap(`echo '{"metadata":{}}'`), wav, 'ko')).rejects.toThrow();
  });

  // 이런 파일을 진짜 yap에 주면 끝나지 않는다.
  it('소리가 하나도 없는 파일은 yap에 주지 않는다', async () => {
    writeFileSync(at('빈.wav'), '');
    makeSound(at('빈 소리.wav'), 0);
    expect(await hear(yap('exit 1'), at('빈.wav'), 'ko')).toEqual([]);
    expect(await hear(yap('exit 1'), at('빈 소리.wav'), 'ko')).toEqual([]);
  });

  it('멈추면 기다리지 않고 끝낸다', async () => {
    const stop = new AbortController();
    const startedAt = performance.now();
    setTimeout(() => stop.abort(), 50);
    await expect(hear(yap('exec sleep 20'), wav, 'ko', stop.signal)).rejects.toThrow();
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});

describe('영어 방송', () => {
  it('영어로 듣는다', async () => {
    const script = `[ "$2 $3" = "--locale en-US" ] || exit 1\n${say(['Okay', 0, 0.4])}`;
    expect(await hear(yap(script), wav, 'en')).toEqual([{ text: 'Okay', startMs: 0, endMs: 400 }]);
  });

  // 진짜 yap은 맥의 기본 언어가 아닌 말로 바로 이어서 부르면 이렇게 실패하고, 조금 뒤에 부르면 된다.
  it('음성 자료를 준비하다가 끊기면 쉬었다가 다시 부른다', async () => {
    const tried = at('불러 봄');
    const script = `if [ ! -f "${tried}" ]; then touch "${tried}"
echo "Downloading required assets..." >&2; exit 1; fi\n${say(['Okay', 0, 0.4])}`;
    expect(await hear(yap(script), wav, 'en')).toHaveLength(1);
  });

  it('여러 번 불러도 음성 자료가 준비되지 않으면 그렇게 알린다', async () => {
    const script = 'echo "Downloading required assets..." >&2\nexit 1';
    await expect(hear(yap(script), wav, 'en')).rejects.toMatchObject({ reason: 'noVoiceData' });
  });

  it('쉬는 동안 멈추면 다시 부르지 않는다', async () => {
    const stop = new AbortController();
    const script = `echo x >> "${at('부른 수')}"\necho "Downloading required assets..." >&2\nexit 1`;
    const heard = expect(hear(yap(script), wav, 'en', stop.signal)).rejects.toThrow();
    await vi.waitUntil(() => existsSync(at('부른 수')), { timeout: 5_000 });
    setTimeout(() => stop.abort(), 100);
    await heard;
    await new Promise((done) => setTimeout(done, 700));
    expect(readFileSync(at('부른 수'), 'utf8')).toBe('x\n');
  });
});
