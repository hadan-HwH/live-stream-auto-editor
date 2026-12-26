import type { MediaFile } from '@/core/edit';
import { translate, type Language } from '@/core/language';
import { nameFromFile, type FileMeme, type MemeLabel } from '@/core/meme';
import { entryFor, MEME_ENTRIES } from '@/core/meme-dictionary';
import { VideoError } from './ffmpeg';
import { addMedia, mediaIn } from './media';
import type { Store } from './store';
import { readMedia } from './video-file';

/** 어느 칸에 넣을지. entry는 밈 사전에서 골랐을 때만 있다 */
export type FileMemePlace = Pick<FileMeme, 'channel' | 'entry'>;

/** 가지고 있던 파일로 넣은 짤. 파일은 고치거나 옮기거나 지우지 않는다. */
export class FileMemes {
  constructor(
    private readonly store: Store,
    /** 사전의 글을 어느 말로 적을지 */
    private readonly language: () => Language = () => 'ko',
  ) {}

  /** 최근에 넣은 것부터 */
  all(): FileMeme[] {
    const files = new Map(mediaIn(this.store).map((file) => [file.id, file]));
    return this.store
      .fileMemes()
      .map(({ mediaId, ...meme }) => ({ ...meme, media: files.get(mediaId)! }));
  }

  pathOf(id: number): string | undefined {
    return this.all().find((meme) => meme.id === id)?.media.path;
  }

  /** 파일을 짤로 넣는다. 읽지 못한 파일은 이름만 돌려준다. */
  async add(paths: string[], place: FileMemePlace): Promise<{ added: number[]; failed: string[] }> {
    const { added, failed } = await addMedia(this.store, paths);
    return { added: added.map((file) => this.put(file, place)), failed };
  }

  change(id: number, label: MemeLabel) {
    this.store.changeFileMeme(id, label);
  }

  mute(id: number, isMuted: boolean) {
    this.store.muteFileMeme(id, isMuted);
  }

  /** 보관함에서 뺀다. 편집본에 쓴 파일은 편집본에 남는다. */
  remove(id: number) {
    const meme = this.store.fileMemes().find((one) => one.id === id);
    if (!meme) return;
    this.store.deleteFileMeme(id);
    this.store.removeFile(meme.mediaId);
  }

  /** 옮긴 파일을 다시 잇는다. 적은 글과 편집본에 쓴 것이 그대로 이어진다. */
  async find(id: number, path: string) {
    const all = this.all();
    const meme = all.find((one) => one.id === id);
    if (!meme) return;
    if (all.some((one) => one.id !== id && one.media.path === path)) throw new VideoError('taken');
    const file = await readMedia(path);
    // 영상을 그림으로 바꾸면 편집본에 놓은 길이가 뜻을 잃는다.
    if (file.kind !== meme.media.kind) throw new VideoError('unreadable', path);
    this.store.moveFile(meme.media.id, { ...file, path });
  }

  private put(file: MediaFile, { channel, entry }: FileMemePlace): number {
    const picked = MEME_ENTRIES.find((one) => one.name === entry);
    const known = this.store.fileMemes().find((meme) => meme.mediaId === file.id);
    if (known && !picked) {
      // 공용 밈으로 있던 것은 방송인의 짤이 되면 사전에서 풀린다.
      this.store.moveFileMeme(known.id, {
        channel,
        entry: channel === null ? known.entry : undefined,
      });
      return known.id;
    }
    const found = picked ?? (channel === null ? entryFor(file.name) : undefined);
    const inWords = (text: string) => translate(this.language(), text);
    const { name, line, when }: MemeLabel = found
      ? {
          name: inWords(found.name),
          tags: [],
          line: inWords(found.line),
          when: inWords(found.when),
        }
      : { name: nameFromFile(file.name), tags: [] };
    const label: MemeLabel = { name, tags: known?.tags ?? [], line, when };
    if (!known) {
      return this.store.addFileMeme({ ...label, mediaId: file.id, channel, entry: found?.name });
    }
    this.store.changeFileMeme(known.id, label);
    this.store.moveFileMeme(known.id, { channel, entry: found?.name });
    return known.id;
  }
}
