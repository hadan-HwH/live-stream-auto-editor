import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  EditBroadcast,
  EditView,
  LetterPictures,
  MakeChoice,
  PickedScene,
  ToMake,
} from '@/core/api';
import { boardMs } from '@/core/board';
import {
  insertClips,
  sceneClip,
  wholeClip,
  type Clip,
  type LaidClip,
  type Short,
} from '@/core/edit';
import { fitToFiles, shownIn } from '@/core/material';
import { fileNameFor } from '@/core/meme';
import { isReplay } from '@/core/replay-link';
import { holds, toFileMs } from '@/core/source';
import type { BroadcastSummary } from '@/core/types';
import { VideoError, type MakeOptions, type ToolOptions } from './ffmpeg';
import { FileMemes } from './file-memes';
import type { Library } from './library';
import { addMedia, mediaIn } from './media';
import type { Letters, ShortClip } from './short-graph';
import { makeShort } from './short-video';
import { sourceOf } from './source';
import type { Store } from './store';

/** 작을수록 화질이 좋고 파일이 크다 */
const CRF = { high: 17, normal: 20, small: 25 };

/** 편집본을 만들고, 열고, 숏츠로 뽑는다. */
export class Editor {
  /** 지금 뽑고 있는 파일. 아직 폴더에 없어서 이름이 겹칠 수 있다 */
  private readonly making = new Set<string>();

  private readonly fileMemes: FileMemes;

  constructor(
    private readonly store: Store,
    private readonly library: Library,
    private readonly folder: string,
  ) {
    this.fileMemes = new FileMemes(store);
  }

  /**
   * 그 방송으로 하던 편집본을 연다. 없으면 고른 장면을 방송 순서대로 깔아 새로 만든다.
   * 영상 파일로 시작했고 고른 장면이 없으면 영상 전체를 깐다.
   */
  start(broadcastId: number): number {
    const [last] = this.store.edits.of(broadcastId);
    if (last) return last.id;
    const scenes = this.scenesOf(broadcastId).map((scene) => sceneClip(broadcastId, scene));
    const broadcast = this.store.broadcast(broadcastId)!;
    const isWhole = scenes.length === 0 && !isReplay(broadcast);
    return this.create(broadcastId, insertClips([], 0, isWhole ? [wholeClip(broadcast)] : scenes));
  }

  /** 그 방송으로 빈 편집본을 하나 더 만든다. */
  startNew(broadcastId: number): number {
    return this.create(broadcastId, []);
  }

  open(id: number): EditView | undefined {
    const edit = this.store.edits.get(id);
    if (!edit) return undefined;
    const isOwn = (b: BroadcastSummary) => b.id === edit.broadcastId;
    const all = this.store.broadcasts();
    const short = this.store.edits.lastShort(id);
    return {
      edit,
      broadcasts: [...all.filter(isOwn), ...all.filter((b) => !isOwn(b))].map((b) =>
        this.materialOf(b),
      ),
      memes: this.library.all(),
      fileMemes: this.fileMemes.all(),
      files: mediaIn(this.store),
      ...(short && existsSync(join(this.folder, short.file)) && { short }),
    };
  }

  addFiles = (paths: string[]) => addMedia(this.store, paths);

  filePath(id: number): string | undefined {
    return this.store.files().find((f) => f.id === id)?.path;
  }

  /** 숏츠 폴더에 새 파일을 쓰고 위치를 돌려준다. */
  saveBeside(name: string, kind: string, content: Uint8Array): string {
    mkdirSync(this.folder, { recursive: true });
    const named = (file: string) => file.replace(/mp4$/, kind);
    const file = named(fileNameFor(name, (taken) => existsSync(join(this.folder, named(taken)))));
    writeFileSync(join(this.folder, file), content, { flag: 'wx' });
    return join(this.folder, file);
  }

  /** 편집본을 MP4로 뽑아 숏츠 폴더에 둔다. */
  async makeShort(
    id: number,
    options: ToolOptions & MakeOptions & Partial<MakeChoice> & Partial<ToMake> = {},
  ): Promise<{ short: Short }> {
    const { onProgress, signal, letters, shortSide, fps, quality = 'normal', folders } = options;
    const { name, ...saved } = this.store.edits.get(id)!;
    const { clips, over, sounds, effects, texts, canvas } = options.board ?? saved;
    const board = { clips, over, sounds, effects, texts, canvas };
    const broadcasts = this.store.broadcasts().map((b) => this.materialOf(b));
    const fitted = fitToFiles(board, { broadcasts });
    const lay = (clip: LaidClip) => ({ ...this.inFile(clip), atMs: clip.atMs });
    const job = {
      clips: fitted.clips.map((clip) => this.inFile(clip)),
      over: fitted.over.map(lay),
      sounds: fitted.sounds.map(lay),
      effects: fitted.effects,
      ...{ canvas, shortSide, fps, crf: CRF[quality], onProgress, signal },
    };
    const drawn = letters && writeLetters(letters);
    const file = fileNameFor(name, (taken) => this.isTaken(taken));
    this.making.add(file);
    try {
      mkdirSync(this.folder, { recursive: true });
      const out = join(this.folder, file);
      await makeShort({ ...job, letters: drawn?.letters, out }, { folders });
      return { short: this.store.edits.addShort(id, file, boardMs(fitted), board) };
    } finally {
      if (drawn) rmSync(drawn.folder, { recursive: true, force: true });
      this.making.delete(file);
    }
  }

  pathOf(shortId: number): string | undefined {
    const short = this.store.edits.short(shortId);
    return short && join(this.folder, short.file);
  }

  private create(broadcastId: number, clips: Clip[]): number {
    const names = this.store.edits.of(broadcastId).map((edit) => edit.name);
    const { title } = this.store.broadcast(broadcastId)!;
    let name = title;
    for (let n = 2; names.includes(name); n++) name = `${title} ${n}`;
    return this.store.edits.create(broadcastId, name, clips);
  }

  private materialOf(broadcast: BroadcastSummary): EditBroadcast {
    const { id, title, channel, durationMs } = broadcast;
    const source = sourceOf(this.store, id);
    const panes = this.store.edits.lastPanes(id);
    const scenes = this.scenesOf(id);
    return {
      ...{ id, title, channel, durationMs, source, scenes },
      ...(!isReplay(broadcast) && { isVideo: true }),
      ...(panes && { panes }),
    };
  }

  private scenesOf(broadcastId: number): PickedScene[] {
    return this.store
      .judged(broadcastId)
      .filter((c) => c.verdict === 'picked')
      .map(({ id, reasons, scene, startMs, endMs }) => ({
        id: id!,
        reasons,
        ...(scene ?? { startMs, endMs }),
      }))
      .sort((a, b) => a.startMs - b.startMs);
  }

  /** 클립이 어느 파일의 어디인지 */
  private inFile(clip: Clip): ShortClip {
    const { path, shiftMs, untilMs } = this.originOf(clip);
    const { startMs, endMs, still, framing, speed, volume, fadeInMs, fadeOutMs } = clip;
    const { panes, tone, motion, transition, opacity, appearMs, vanishMs } = clip;
    const bleeps = clip.bleeps?.map((b) => ({
      startMs: b.startMs + shiftMs,
      endMs: b.endMs + shiftMs,
    }));
    const sound = { speed, volume, fadeInMs, fadeOutMs, bleeps };
    const shown = { tone, motion, transition, opacity, appearMs, vanishMs };
    const look = { framing, panes, ...sound, ...shown };
    if (still !== undefined) return { ...look, path, startMs, endMs, still: still + shiftMs };
    return { ...look, path, startMs: startMs + shiftMs, endMs: endMs + shiftMs, untilMs };
  }

  private originOf(clip: Clip): { path: string; shiftMs: number; untilMs: number } {
    if (clip.kind === 'scene') {
      const source = sourceOf(this.store, clip.broadcastId);
      if (source?.status !== 'linked') throw new VideoError('missing', source?.path);
      if (!holds(source, shownIn(clip))) throw new VideoError('outside', source.path);
      return { path: source.path, shiftMs: toFileMs(source, 0), untilMs: source.durationMs };
    }
    const meme = clip.kind === 'meme' && this.store.meme(clip.memeId);
    const file = clip.kind === 'file' && this.store.files().find((f) => f.id === clip.fileId);
    const path = meme ? this.library.pathOf(meme.id) : file ? file.path : undefined;
    if (!path || !existsSync(path)) throw new VideoError('missing', path);
    const untilMs = meme ? meme.endMs - meme.startMs : file ? file.durationMs : 0;
    return { path, shiftMs: 0, untilMs };
  }

  private isTaken(file: string): boolean {
    return this.making.has(file) || existsSync(join(this.folder, file));
  }
}

/** 화면이 그린 글자 그림을 임시 폴더에 쓴다. */
function writeLetters({ left, top, blank, pictures }: LetterPictures) {
  const folder = mkdtempSync(join(tmpdir(), 'lorecut-letters-'));
  const write = (name: string, png: Uint8Array) => {
    writeFileSync(join(folder, name), png);
    return join(folder, name);
  };
  const letters: Letters = {
    ...{ left, top, blank: write('blank.png', blank) },
    pictures: pictures.map(({ png, startMs, endMs }, i) => ({
      ...{ path: write(`${i}.png`, png), startMs, endMs },
    })),
  };
  return { folder, letters };
}
