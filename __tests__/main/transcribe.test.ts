import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findSpeech,
  indexLines,
  toLines,
  wordsInReplay,
  type TranscriptUpdate,
} from '@/core/transcript';
import { linkSource } from '@/main/source';
import { Store } from '@/main/store';
import { Transcriber } from '@/main/transcribe';
import { findYap } from '@/main/yap';
import { makeVideo } from '../support/video';
import { fakeYap, say } from '../support/yap';

/** 5분 10초짜리라 두 조각이다 */
const LONG = { seconds: 310, framesPerSecond: 1, size: '16x16' };

let videos: string;
let folder: string;
let store: Store;
let id: number;
let transcriber: Transcriber;
let updates: TranscriptUpdate[];
const at = (name: string) => join(folder, name);

beforeAll(() => {
  videos = mkdtempSync(join(tmpdir(), 'lorecut-long-'));
  makeVideo(join(videos, '방송.mp4'), LONG);
  makeVideo(join(videos, '다른 녹화본.mp4'), { ...LONG, seconds: 20 });
  makeVideo(join(videos, '소리 없음.mp4'), { ...LONG, seconds: 20, output: ['-an'] });
});
afterAll(() => rmSync(videos, { recursive: true }));

const system = { platform: 'darwin', release: '25.0.0' };
const open = () => {
  store = new Store(at('lorecut.db'));
  transcriber = new Transcriber(store, (update) => updates.push(update), {
    folders: [at('tools'), ...process.env.PATH!.split(delimiter)],
    system,
  });
};
const addBroadcast = (videoNo: string) =>
  store.saveBroadcast(
    { platform: 'chzzk', videoNo },
    { title: '젤리컵', channel: '새벽곰', startedAt: null, durationMs: 310_000 },
    { messages: [], stoppedAtMs: null },
  );
const link = (name: string, broadcastId = id) => linkSource(store, broadcastId, join(videos, name));
/** 크기를 잰 낱말. 크기가 얼마인지는 따로 본다 */
const measured = (text: string, startMs: number, endMs: number) => ({
  ...{ text, startMs, endMs },
  loudDb: expect.any(Number),
});

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'lorecut-transcribe-'));
  mkdirSync(at('tmp'));
  vi.stubEnv('TMPDIR', at('tmp'));
  updates = [];
  open();
  id = addBroadcast('1');
  await link('방송.mp4');
});
afterEach(() => {
  transcriber.stop();
  store.close();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true });
});

/** yap을 부를 때마다 calls에 한 줄씩 적는다 */
const counted = (script: string) => `echo "$6" >> "${at('calls')}"\n${script}`;
const calls = () =>
  existsSync(at('calls')) ? readFileSync(at('calls'), 'utf8').trim().split('\n') : [];
/** 처음 부를 때만 다르게 하는 yap */
const firstThen = (first: string, then: string) =>
  counted(`if [ $(wc -l < "${at('calls')}") -eq 1 ]; then ${first}\nelse ${then}\nfi`);
const until = (isDone: () => boolean) => vi.waitUntil(isDone, { timeout: 10_000, interval: 10 });
const textsOf = (broadcastId = id) =>
  store.transcript(broadcastId).map(({ words }) => words.map((word) => word.text));

describe('받아쓰기', () => {
  it('FFmpeg가 파일을 만드는 순간에 멈춰도 오류가 나지 않고, 만들던 것이 남지 않는다', async () => {
    fakeYap(at('tools'), say());
    // 끌 때까지 작업 폴더에 쉬지 않고 파일을 만드는 FFmpeg
    writeFileSync(
      at('tools/ffmpeg'),
      '#!/bin/sh\nfor out; do :; done\ni=0\nwhile :; do i=$((i + 1)); : > "$out.$i"; done\n',
    );
    chmodSync(at('tools/ffmpeg'), 0o755);
    const crashes: unknown[] = [];
    const known = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (error) => crashes.push(error));
    try {
      for (let i = 0; i < 5; i++) {
        const done = transcriber.start(id);
        await until(() => readdirSync(at('tmp')).some((d) => readdirSync(at(`tmp/${d}`)).length));
        transcriber.stop();
        await done;
        await new Promise((next) => setTimeout(next, 50));
        expect(crashes).toEqual([]);
        expect(readdirSync(at('tmp'))).toEqual([]);
      }
    } finally {
      process.removeAllListeners('uncaughtException');
      known.forEach((listener) => process.on('uncaughtException', listener));
    }
  });

  it('파일을 앞에서부터 받아써 조각마다 저장하고 알린다. 시각은 파일의 시각이다', async () => {
    fakeYap(at('tools'), say(['안녕', 20, 21]));
    await transcriber.start(id);
    // 두 번째 조각은 4분 50초부터 듣는다. 늦춘 소리의 20초는 파일의 16초다.
    const pieces = [
      { piece: 0, words: [measured('안녕', 16_000, 16_800)] },
      { piece: 1, words: [measured('안녕', 306_000, 306_800)] },
    ];
    expect(store.transcript(id)).toEqual(pieces);
    expect(updates).toEqual([
      { broadcastId: id, isRunning: true, pieces: [] },
      { broadcastId: id, isRunning: true, added: pieces[0] },
      { broadcastId: id, isRunning: true, added: pieces[1] },
      { broadcastId: id, isRunning: false },
    ]);
    expect(transcriber.view(id)).toEqual({ pieces, isRunning: false });
  });

  it('두 조각에 걸친 낱말은 한 번만 남긴다', async () => {
    // 늦춘 소리에서 들리는 때. 첫 조각은 파일의 처음부터, 둘째 조각은 4분 50초부터다.
    const inFirst = (ms: number) => ms / 0.8;
    const inSecond = (ms: number) => (ms - 290) / 0.8;
    fakeYap(
      at('tools'),
      firstThen(
        say(['조금', inFirst(299.7), inFirst(300.2)], ['더', inFirst(300.3), inFirst(300.6)]),
        say(['조금', inSecond(299.8), inSecond(300.3)], ['더', inSecond(300.3), inSecond(300.6)]),
      ),
    );
    await transcriber.start(id);
    expect(textsOf()).toEqual([['조금'], ['더']]);
  });

  it('낱말마다 말소리가 얼마나 컸는지 함께 적는다', async () => {
    // 0.5초마다 0.4초씩 소리가 나고, 10초부터 2초 동안은 네 배(12dB) 크다.
    const volume = 'if(lt(mod(t,0.5),0.4),if(between(t,10,12),1,0.25),0)';
    makeVideo(join(videos, '외침.mp4'), {
      ...{ ...LONG, seconds: 20 },
      output: ['-af', `volume='${volume}':eval=frame`],
    });
    await link('외침.mp4');
    const heard = (atS: number): [string, number, number] => ['말', atS / 0.8, (atS + 0.4) / 0.8];
    fakeYap(at('tools'), say(heard(5), heard(10.5), heard(15)));
    await transcriber.start(id);
    const [before, shout, after] = store.transcript(id)[0]!.words.map((word) => word.loudDb!);
    expect(Math.abs(shout! - before! - 12)).toBeLessThan(1);
    expect(Math.abs(after! - before!)).toBeLessThan(1);
  });

  it('소리 파일은 한 번에 하나만 만들고, 끝나면 모두 치운다', async () => {
    fakeYap(at('tools'), `ls "$(dirname "$6")" | wc -l >> "${at('seen')}"\n${say()}`);
    await transcriber.start(id);
    expect(readFileSync(at('seen'), 'utf8').trim().split(/\s+/)).toEqual(['1', '1']);
    expect(readdirSync(at('tmp'))).toEqual([]);
  });
});

describe('멈추기와 이어서 하기', () => {
  it('앱을 껐다 켜고 이어서 하면 남은 조각에서만 yap을 부른다', async () => {
    fakeYap(at('tools'), counted(say(['안녕', 20, 21])));
    const done = transcriber.start(id);
    await until(() => updates.some((update) => update.added));
    transcriber.stop();
    await done;
    expect(transcriber.view(id)).toMatchObject({ isRunning: false, pieces: [{ piece: 0 }] });
    expect(transcriber.view(id).problem).toBeUndefined();
    rmSync(at('calls'));

    store.close();
    open();
    updates = [];
    await transcriber.start(id);
    expect(store.transcript(id).map(({ piece }) => piece)).toEqual([0, 1]);
    expect(calls()).toHaveLength(1);
    // 시작할 때 이미 받아써 둔 조각을 함께 알린다.
    expect(updates[0]).toMatchObject({ isRunning: true, pieces: [{ piece: 0 }] });
  });

  it('다 받아쓴 방송은 다시 시작해도 yap을 부르지 않는다', async () => {
    fakeYap(at('tools'), counted(say()));
    await transcriber.start(id);
    await transcriber.start(id);
    expect(calls()).toHaveLength(2);
  });

  describe('크기를 재기 전에 받아쓴 방송', () => {
    const old = [0, 1].map((piece) => ({
      piece,
      words: [{ text: '옛말', startMs: piece * 300_000, endMs: piece * 300_000 + 400 }],
    }));
    beforeEach(() => old.forEach((piece) => store.savePiece(id, piece)));

    it('다시 시작하면 처음부터 받아쓰면서 크기를 잰다. 예전 말은 새로 받아쓴 만큼만 바뀐다', async () => {
      fakeYap(at('tools'), firstThen(say(['새말', 20, 21]), 'exec sleep 20'));
      expect(transcriber.view(id)).toEqual({ pieces: old, isRunning: false });
      const done = transcriber.start(id);
      await until(() => updates.some((update) => update.added));
      const fresh = { piece: 0, words: [measured('새말', 16_000, 16_800)] };
      expect(updates).toEqual([
        { broadcastId: id, isRunning: true, pieces: [] },
        { broadcastId: id, isRunning: true, added: fresh },
      ]);
      // 받아쓰는 동안 방송을 다시 열어도 어디까지 했는지 안다.
      expect(transcriber.view(id)).toEqual({ pieces: [fresh], isRunning: true });
      expect(store.transcript(id)).toEqual([fresh, old[1]]);

      // 멈추면 아직 새로 받아쓰지 않은 곳의 예전 말도 도로 보여 준다.
      transcriber.stop();
      await done;
      const pieces = [fresh, old[1]];
      expect(updates.at(-1)).toEqual({ broadcastId: id, isRunning: false, pieces });
      rmSync(at('calls'));
      fakeYap(at('tools'), counted(say(['새말', 20, 21])));
      await transcriber.start(id);
      expect(calls()).toHaveLength(1);
      expect(textsOf()).toEqual([['새말'], ['새말']]);
    });

    it('다시 받아쓰지 못해도 예전 말은 그대로 있다', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      fakeYap(at('tools'), 'echo Cancelled');
      await transcriber.start(id);
      const failed = { pieces: old, isRunning: false, problem: 'failed' };
      expect(transcriber.view(id)).toEqual(failed);
      expect(updates.at(-1)).toEqual({ broadcastId: id, ...failed });
      vi.restoreAllMocks();
    });
  });

  it('다른 방송을 시작하면 하던 방송은 멈춘다', async () => {
    fakeYap(at('tools'), firstThen('exec sleep 20', say(['안녕', 5, 6])));
    const other = addBroadcast('2');
    await link('다른 녹화본.mp4', other);
    const first = transcriber.start(id);
    await until(() => calls().length === 1);
    await transcriber.start(other);
    await first;
    expect(transcriber.view(id)).toEqual({ pieces: [], isRunning: false });
    expect(textsOf(other)).toEqual([['안녕']]);
    expect(updates.filter((update) => update.broadcastId === id).at(-1)?.isRunning).toBe(false);
  });

  it('받아쓰는 중에 다른 녹화본을 연결하면 앞 파일의 말이 섞이지 않는다', async () => {
    fakeYap(at('tools'), firstThen(`sleep 1; ${say(['옛말', 5, 6])}`, say(['새말', 5, 6])));
    const first = transcriber.start(id);
    await until(() => calls().length === 1);
    await link('다른 녹화본.mp4');
    await transcriber.start(id);
    await first;
    expect(textsOf()).toEqual([['새말']]);
    expect(updates.flatMap(({ added }) => added?.words ?? []).map((w) => w.text)).toEqual(['새말']);
  });

  it('앱을 끄면 만들던 소리 파일을 그 자리에서 치우고, 닫은 기록을 건드리지 않는다', async () => {
    fakeYap(at('tools'), counted('exec sleep 20'));
    const running = transcriber.start(id);
    await until(() => calls().length === 1);
    expect(readdirSync(at('tmp'))).toHaveLength(1);
    transcriber.stop();
    store.close();
    expect(readdirSync(at('tmp'))).toEqual([]);
    await running;
    open();
    expect(transcriber.view(id)).toEqual({ pieces: [], isRunning: false });
  });
});

describe('받아쓰지 못할 때', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  const problemWith = async (options: ConstructorParameters<typeof Transcriber>[2] = {}) => {
    const broken = new Transcriber(store, (update) => updates.push(update), {
      ...{ folders: [at('tools'), ...process.env.PATH!.split(delimiter)], system },
      ...options,
    });
    await broken.start(id);
    expect(broken.view(id).isRunning).toBe(false);
    expect(updates.at(-1)).toEqual({
      broadcastId: id,
      isRunning: false,
      problem: broken.view(id).problem,
    });
    return broken.view(id).problem;
  };

  it('yap이 없거나 맥이 오래됐으면 그렇게 알린다', async () => {
    expect(await problemWith({ folders: [at('없는 폴더')] })).toBe('noYap');
    expect(await problemWith({ system: { platform: 'darwin', release: '24.0.0' } })).toBe(
      'oldSystem',
    );
  });

  it('소리가 없는 영상이면 yap을 부르지 않고 알린다', async () => {
    fakeYap(at('tools'), counted(say()));
    await link('소리 없음.mp4');
    expect(await problemWith()).toBe('noSound');
    expect(calls()).toEqual([]);
  });

  it('연결한 파일이 그 자리에 없으면 알린다', async () => {
    fakeYap(at('tools'), say());
    const { durationMs, ...source } = store.source(id)!;
    store.linkSource(id, { ...source, durationMs, path: at('옮긴 파일.mp4') });
    expect(await problemWith()).toBe('missing');
  });

  it('디스크가 찼으면 그렇게 알린다', async () => {
    fakeYap(at('tools'), say());
    const ffmpeg = 'echo "av_interleaved_write_frame(): No space left on device" >&2; exit 1';
    execFileSync('/bin/sh', [
      '-c',
      `printf '#!/bin/sh\n${ffmpeg}\n' > "$1/ffmpeg" && chmod +x "$1/ffmpeg"`,
      '-',
      at('tools'),
    ]);
    expect(await problemWith()).toBe('noSpace');
  });

  it('중간에 실패하면 받아쓴 데까지 남기고, 다시 하면 이어서 끝낸다', async () => {
    fakeYap(at('tools'), firstThen(say(['안녕', 20, 21]), 'echo Cancelled'));
    await transcriber.start(id);
    expect(transcriber.view(id)).toMatchObject({ problem: 'failed', pieces: [{ piece: 0 }] });
    fakeYap(at('tools'), say(['이어서', 20, 21]));
    await transcriber.start(id);
    expect(transcriber.view(id).problem).toBeUndefined();
    expect(textsOf()).toEqual([['안녕'], ['이어서']]);
  });
});

const canHear = () => {
  try {
    return Boolean(findYap()) && String(execFileSync('say', ['-v', '?'])).includes('Yuna');
  } catch {
    return false;
  }
};

describe.skipIf(!canHear())('진짜 yap', () => {
  // 조용하다가 말을 시작하면 yap은 첫 낱말이 1초쯤 먼저 시작한다고 알린다. 6번 재서 가장 큰 값이 1.02초였다.
  it('맥의 목소리로 한 말을 받아써, 그 말로 찾으면 말하기 바로 앞의 시각이 나온다', async () => {
    execFileSync('say', ['-v', 'Yuna', '-o', at('말.aiff'), '자기소개를 해 볼게요']);
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=s=16x16:r=1:d=320', '-i', at('말.aiff')],
      // 파일의 5분 3초에 말한다. 둘째 조각에서 들린다.
      ...['-af', 'adelay=303000:all=1,apad', '-shortest', '-pix_fmt', 'yuv420p', at('말.mp4')],
    ]);
    const { durationMs } = await linkSource(store, id, at('말.mp4'));
    transcriber = new Transcriber(store, (update) => updates.push(update));
    await transcriber.start(id);
    expect(transcriber.view(id).problem).toBeUndefined();
    const lines = toLines(wordsInReplay(store.transcript(id), { offsetMs: 0 }, durationMs));
    const found = findSpeech(indexLines(lines), '자기소개')!;
    expect(found.count).toBe(1);
    const { startMs } = lines[found.rows[0]!.line]!;
    expect(startMs).toBeGreaterThan(303_000 - 1_200);
    expect(startMs).toBeLessThan(303_000 + 500);
  }, 30_000);

  it('영어 방송이면 영어로 받아쓴다', async () => {
    execFileSync('say', ['-v', 'Samantha', '-o', at('en.aiff'), 'This is the easiest round ever']);
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=s=16x16:r=1:d=20', '-i', at('en.aiff')],
      ...['-af', 'adelay=3000:all=1,apad', '-shortest', '-pix_fmt', 'yuv420p', at('en.mp4')],
    ]);
    await linkSource(store, id, at('en.mp4'));
    transcriber = new Transcriber(store, (update) => updates.push(update));
    transcriber.setLanguage(id, 'en');
    await transcriber.start(id);
    expect(transcriber.view(id).problem).toBeUndefined();
    expect(textsOf().flat().join(' ')).toMatch(/easiest round/i);
  }, 30_000);
});

describe('방송에서 쓰는 말 바꾸기', () => {
  it('받아쓰던 것을 멈추고, 다시 시작하면 바꾼 말로 받아쓴다', async () => {
    const byLanguage = `if [ "$3" = "en-US" ]; then ${say(['Okay', 20, 21])}\nelse exec sleep 20; fi`;
    fakeYap(at('tools'), byLanguage);
    const first = transcriber.start(id);
    await until(() => transcriber.view(id).isRunning);
    transcriber.setLanguage(id, 'en');
    await first;
    expect(transcriber.view(id)).toMatchObject({ pieces: [], isRunning: false });
    await transcriber.start(id);
    expect(textsOf()).toEqual([['Okay'], ['Okay']]);
  });
});
