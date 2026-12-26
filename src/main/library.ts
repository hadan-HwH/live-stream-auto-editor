import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileNameFor, type MemeCard, type MemeDraft, type MemeLabel } from '@/core/meme';
import { toFileMs } from '@/core/source';
import { piecesOver, saidIn } from '@/core/transcript';
import type { JudgedCandidate } from '@/core/types';
import { VideoError, type MakeOptions, type ToolOptions } from './ffmpeg';
import type { SavedMeme, Store } from './store';
import { cutVideo, type CutJob } from './video-file';

type SaveOptions = ToolOptions & MakeOptions;

/** 방송에서 잘라 저장한 짤. 영상은 짤 폴더에, 적은 것은 기록에 둔다. */
export class Library {
  /** 지금 만들고 있는 파일. 아직 폴더에 없어서 이름이 겹칠 수 있다 */
  private readonly making = new Set<string>();

  constructor(
    private readonly store: Store,
    private readonly folder: string,
  ) {}

  /** 연결한 영상 파일에서 구간을 잘라 보관함에 넣는다. */
  async save(
    broadcastId: number,
    candidate: JudgedCandidate,
    draft: MemeDraft,
    { onProgress, signal, ...tools }: SaveOptions = {},
  ): Promise<{ id: number; candidateId: number }> {
    const source = this.store.source(broadcastId);
    if (!source || !existsSync(source.path)) throw new VideoError('missing', source?.path);

    // 자르는 동안 사람이 구간을 또 고치거나 버릴 수 있다. 그것을 되돌리지 않도록 먼저 적어 둔다.
    const candidateId = this.store.trim(broadcastId, candidate, draft);
    const file = fileNameFor(draft.name, (name) => this.isTaken(name));
    this.making.add(file);
    try {
      mkdirSync(this.folder, { recursive: true });
      const cut: CutJob = {
        path: source.path,
        startMs: toFileMs(source, draft.startMs),
        endMs: toFileMs(source, draft.endMs),
        out: this.at(file),
        onProgress,
        signal,
      };
      await cutVideo(cut, tools);
      const id = this.store.addMeme({ ...draft, broadcastId, candidateId, file });
      return { id, candidateId };
    } finally {
      this.making.delete(file);
    }
  }

  /** 최근에 저장한 것부터 */
  all(): MemeCard[] {
    return this.store.memes().map((meme) => {
      const said = this.saidOf(meme);
      return { ...meme, missing: !existsSync(this.at(meme.file)), ...(said && { said }) };
    });
  }

  pathOf(id: number): string | undefined {
    const meme = this.store.meme(id);
    return meme && this.at(meme.file);
  }

  /**
   * 짤에 적은 것을 고친다. 이름을 고치면 파일 이름도 바꾼다.
   * 파일 이름을 바꾸지 못하면 기록도 고치지 않는다.
   */
  change(id: number, label: MemeLabel) {
    const { name } = label;
    const meme = this.store.meme(id);
    if (!meme) return;
    // 파일이 없으면 적어 둔 파일 이름은 그대로 둔다. 제자리에 돌려놓으면 다시 찾는다.
    if (name === meme.name || !existsSync(this.at(meme.file))) {
      this.store.changeMeme(id, { ...label, file: meme.file });
      return;
    }
    // 대문자와 소문자만 바꾸면 맥은 그 이름의 파일이 이미 있다고 답한다. 그것은 이 짤의 파일이다.
    const inode = (file: string) => statSync(this.at(file), { throwIfNoEntry: false })?.ino;
    const isOwn = (file: string) => inode(file) === inode(meme.file);
    const file = fileNameFor(name, (one) => !isOwn(one) && this.isTaken(one));
    renameSync(this.at(meme.file), this.at(file));
    try {
      this.store.changeMeme(id, { ...label, file });
    } catch (error) {
      renameSync(this.at(file), this.at(meme.file));
      throw error;
    }
  }

  /** 파일은 바로 지우지 않고 휴지통으로 보낸다. */
  async remove(id: number, trash: (path: string) => Promise<void>) {
    const path = this.pathOf(id);
    if (path && existsSync(path)) await trash(path);
    this.store.deleteMeme(id);
  }

  /** 짤에서 방송인이 한 말. 방송 전체가 아니라 그 구간에 걸친 조각만 읽는다. */
  private saidOf({ broadcastId, startMs, endMs }: SavedMeme): string {
    const source = this.store.source(broadcastId);
    if (!source) return '';
    const span = { startMs: toFileMs(source, startMs), endMs: toFileMs(source, endMs) };
    return saidIn(this.store.transcript(broadcastId, piecesOver(span)), span);
  }

  private at(file: string): string {
    return join(this.folder, file);
  }

  /** 그 이름을 쓰는 짤이나 파일이 있는지. 맥의 폴더는 대문자와 소문자를 가리지 않는다. */
  private isTaken(file: string): boolean {
    const isSame = (other: string) => other.toLowerCase() === file.toLowerCase();
    return (
      [...this.making].some(isSame) ||
      existsSync(this.at(file)) ||
      this.store.memes().some((meme) => isSame(meme.file))
    );
  }
}
