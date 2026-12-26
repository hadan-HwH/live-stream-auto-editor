import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cutSound, cutVideo, readSound, readVideo, SOUND_RATE } from '@/main/video-file';
import { makeVideo, secondsShown, shapeOf, soundIn, soundSeconds } from '../support/video';

let folder: string;
let source: string;
const at = (name: string) => join(folder, name);

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-video-'));
  source = at('방송 원본.mp4');
  makeVideo(source);
});
afterAll(() => rmSync(folder, { recursive: true }));

describe('영상 파일 읽기', () => {
  it('길이, 크기, 초당 프레임 수를 읽는다', async () => {
    expect(await readVideo(source)).toEqual({
      firstMs: 0,
      durationMs: 6_000,
      width: 64,
      height: 36,
      fps: 10,
    });
  });

  it('첫 장면의 시각이 0이 아닌 파일이면 그 시각도 읽는다', async () => {
    // 방송 중간부터 받은 파일이 이렇다.
    makeVideo(at('중간부터.mp4'), { output: ['-an', '-output_ts_offset', '100'] });
    expect(await readVideo(at('중간부터.mp4'))).toMatchObject({
      firstMs: 100_000,
      durationMs: 6_000,
    });
  });

  it('녹화 프로그램이 만드는 MKV도 읽는다', async () => {
    makeVideo(at('녹화.mkv'), { output: ['-r', '60000/1001'] });
    expect((await readVideo(at('녹화.mkv'))).fps).toBeCloseTo(59.94, 1);
  });

  it('영상이 아닌 파일이면 이유를 알려준다', async () => {
    writeFileSync(at('글.mp4'), '영상이 아니다');
    await expect(readVideo(at('글.mp4'))).rejects.toMatchObject({ reason: 'unreadable' });
    makeVideo(at('소리만.m4a'), { output: ['-vn'] });
    await expect(readVideo(at('소리만.m4a'))).rejects.toMatchObject({ reason: 'unreadable' });
  });
});

describe('영상 자르기', () => {
  const cut = (out: string, startMs: number, endMs: number, onProgress?: (n: number) => void) =>
    cutVideo({ path: source, startMs, endMs, out: at(out), onProgress });

  it('시작은 넣고 끝은 넣지 않는다. 소리도 같은 길이로 자른다', async () => {
    await cut('a.mp4', 2_000, 4_000);
    const shown = secondsShown(at('a.mp4'));
    expect(shown).toEqual([...Array(10).fill(2), ...Array(10).fill(3)]);
    expect(soundSeconds(at('a.mp4'))).toBeCloseTo(2, 1);
  });

  it('1초보다 잘게 골라도 그 프레임에서 시작하고 끝난다', async () => {
    await cut('b.mp4', 1_700, 3_200);
    const shown = secondsShown(at('b.mp4'));
    expect(shown).toEqual([...Array(3).fill(1), ...Array(10).fill(2), ...Array(2).fill(3)]);
  });

  it('파일이 끝나는 곳에서 멈춘다', async () => {
    await cut('c.mp4', 5_000, 8_000);
    expect(secondsShown(at('c.mp4'))).toEqual(Array(10).fill(5));
  });

  it('얼마나 됐는지 0에서 1까지 알려준다', async () => {
    const seen: number[] = [];
    await cut('d.mp4', 0, 6_000, (ratio) => seen.push(ratio));
    expect(seen.at(-1)).toBe(1);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  });

  it('원본 파일은 그대로다', async () => {
    const before = readFileSync(source);
    await cut('e.mp4', 1_000, 2_000);
    expect(readFileSync(source).equals(before)).toBe(true);
  });

  it('이미 있는 파일은 덮어쓰지 않는다', async () => {
    writeFileSync(at('f.mp4'), '먼저 있던 파일');
    await expect(cut('f.mp4', 0, 1_000)).rejects.toMatchObject({ reason: 'failed' });
    expect(readFileSync(at('f.mp4'), 'utf8')).toBe('먼저 있던 파일');
  });
});

describe('받아쓸 소리 꺼내기', () => {
  const SPEED = 0.8;
  const cut = async (path: string, startMs: number, endMs: number) => {
    const out = at(`소리 ${startMs}-${endMs}.wav`);
    await cutSound({ path, startMs, endMs, speed: SPEED, out });
    return out;
  };
  /** 파일의 그 구간에서 소리가 나는지. 꺼낸 소리는 늦춰져 있다 */
  const isHeard = (file: string, fromS: number, toS: number) =>
    soundIn(file, (fromS + 0.1) / SPEED, (toS - 0.1) / SPEED).volume > 0.01;

  it('16kHz 모노로, 늦춘 만큼 길게 꺼낸다', async () => {
    const out = await cut(source, 1_000, 5_000);
    expect(shapeOf(out)).toEqual(['pcm_s16le 16000 1 0/0']);
    expect(soundSeconds(out)).toBeCloseTo(4 / SPEED, 1);
  });

  it('꺼낸 소리의 값을 처음부터 끝까지 읽는다', async () => {
    const samples = await readSound(await cut(source, 0, 4_000));
    expect(samples.length / SOUND_RATE).toBeCloseTo(4 / SPEED, 1);
    // 시험용 소리는 가장 클 때 1/8이다.
    const highest = samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    expect(highest / 32_768).toBeCloseTo(1 / 8, 1);
    const rises = samples.filter((v, i) => i > 0 && samples[i - 1]! < 0 && v >= 0).length;
    expect(rises / (samples.length / SOUND_RATE)).toBeCloseTo(440, -1);
  });

  it('고른 구간의 처음부터 끝까지 들어 있다', async () => {
    makeVideo(at('가운데만.mp4'), {
      output: ['-af', "volume=enable='lt(t,2)+gte(t,4)':volume=0"],
    });
    const out = await cut(at('가운데만.mp4'), 1_000, 6_000);
    expect([0, 1, 2, 3, 4].map((s) => isHeard(out, s, s + 1))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('소리가 화면보다 늦게 시작하는 파일에서도 시각이 어긋나지 않는다', async () => {
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-i', source, '-itsoffset', '3', '-i', source],
      ...['-map', '0:v', '-map', '1:a', '-c', 'copy', at('늦은 소리.mp4')],
    ]);
    const out = await cut(at('늦은 소리.mp4'), 0, 6_000);
    expect([isHeard(out, 0, 3), isHeard(out, 3, 6)]).toEqual([false, true]);
  });
});

describe('자르지 못할 때', () => {
  it('중간에 멈추면 반쪽짜리 파일을 남기지 않는다', async () => {
    const before = readdirSync(folder);
    const stop = new AbortController();
    const cutting = cutVideo({
      ...job(),
      endMs: 6_000,
      signal: stop.signal,
      onProgress: () => stop.abort(),
    });
    await expect(cutting).rejects.toThrow();
    expect(readdirSync(folder)).toEqual(before);
  });

  /** 이 말을 남기고 실패하는 가짜 FFmpeg */
  const failing = (message: string) => {
    const tools = mkdtempSync(join(folder, 'tools-'));
    writeFileSync(join(tools, 'ffmpeg'), `#!/bin/sh\necho "${message}" >&2\nexit 1\n`);
    chmodSync(join(tools, 'ffmpeg'), 0o755);
    return [tools];
  };
  const job = () => ({ path: source, startMs: 0, endMs: 1_000, out: at('never.mp4') });

  it('FFmpeg가 없으면 없다고 알려준다', async () => {
    await expect(cutVideo(job(), { folders: [at('없는 폴더')] })).rejects.toMatchObject({
      reason: 'noTool',
    });
  });

  it('디스크가 꽉 찼으면 그렇게 알려준다', async () => {
    const folders = failing('av_interleaved_write_frame(): No space left on device');
    await expect(cutVideo(job(), { folders })).rejects.toMatchObject({ reason: 'noSpace' });
  });

  it('그 밖의 이유로 실패하면 FFmpeg가 남긴 말을 함께 남긴다', async () => {
    const folders = failing('뭔가 이상함');
    const error = await cutVideo(job(), { folders }).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: 'failed' });
    expect(String((error as Error).message)).toContain('뭔가 이상함');
    expect(readdirSync(folder).filter((name) => name.startsWith('never'))).toEqual([]);
  });
});
