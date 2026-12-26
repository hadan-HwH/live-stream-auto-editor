import type { DatabaseSync } from 'node:sqlite';
import type { Board, Clip, Edit, EditSummary, LaidClip, Look, Short } from '@/core/edit';
import type { Pane } from '@/core/panes';
import type { Span } from '@/core/types';
import { transaction } from './transaction';

const SUMMARY = `
  edit.id, edit.name, title, changed_at AS changedAt,
  (SELECT count(*) FROM clip WHERE edit_id = edit.id AND track = 'main') AS clipCount,
  (SELECT CAST(coalesce(sum(round(
     (end_ms - start_ms) / coalesce(json_extract(look, '$.speed'), 1.0))), 0) AS INTEGER)
   FROM clip WHERE edit_id = edit.id AND track = 'main') AS lengthMs,
  (SELECT count(*) FROM short WHERE edit_id = edit.id) AS shortCount`;

const SHORT =
  'id, edit_id AS editId, file, duration_ms AS durationMs, created_at AS createdAt, board';

type Track = 'main' | 'over' | 'sounds';
interface ClipRow extends Span {
  id: number;
  track: Track;
  atMs: number | null;
  broadcastId: number | null;
  memeId: number | null;
  fileId: number | null;
  look: string;
}

/** 편집본과 뽑은 숏츠의 기록 */
export class EditStore {
  constructor(private readonly db: DatabaseSync) {}

  create(broadcastId: number, name: string, clips: Clip[]): number {
    return transaction(this.db, () => {
      const now = new Date().toISOString();
      const { lastInsertRowid } = this.db
        .prepare(
          'INSERT INTO edit (broadcast_id, name, created_at, changed_at) VALUES (?, ?, ?, ?)',
        )
        .run(broadcastId, name, now, now);
      const id = Number(lastInsertRowid);
      this.putClips(id, 'main', clips);
      return id;
    });
  }

  save(id: number, edit: Pick<Edit, 'name'> & Board) {
    const { name, clips, over, sounds, effects, texts, canvas } = edit;
    const written = [effects, texts, canvas].map((value) => JSON.stringify(value));
    transaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE edit SET name = ?, effects = ?, texts = ?, canvas = ?, changed_at = ?
           WHERE id = ?`,
        )
        .run(name, ...written, new Date().toISOString(), id);
      this.db.prepare('DELETE FROM clip WHERE edit_id = ?').run(id);
      this.putClips(id, 'main', clips);
      this.putClips(id, 'over', over);
      this.putClips(id, 'sounds', sounds);
    });
  }

  get(id: number): Edit | undefined {
    const edit = this.db
      .prepare(
        `SELECT id, broadcast_id AS broadcastId, name, effects, texts, canvas
         FROM edit WHERE id = ?`,
      )
      .get(id) as
      | (Pick<Edit, 'id' | 'broadcastId' | 'name'> & Record<'effects' | 'texts' | 'canvas', string>)
      | undefined;
    if (!edit) return undefined;
    const rows = this.db
      .prepare(
        `SELECT clip_no AS id, broadcast_id AS broadcastId, meme_id AS memeId,
           media_id AS fileId, track, at_ms AS atMs, start_ms AS startMs, end_ms AS endMs, look
         FROM clip WHERE edit_id = ? ORDER BY place`,
      )
      .all(id) as unknown as ClipRow[];
    const on = (track: Track) => rows.filter((row) => row.track === track).map(toClip);
    return {
      ...edit,
      clips: on('main'),
      over: on('over') as LaidClip[],
      sounds: on('sounds') as LaidClip[],
      effects: JSON.parse(edit.effects),
      texts: JSON.parse(edit.texts),
      canvas: JSON.parse(edit.canvas),
    };
  }

  /** 최근에 고친 것부터 */
  all(): EditSummary[] {
    return this.select('');
  }

  /** 그 방송에서 시작한 편집본. 최근에 고친 것부터 */
  of(broadcastId: number): EditSummary[] {
    return this.select('WHERE broadcast_id = ?', broadcastId);
  }

  delete(id: number) {
    this.db.prepare('DELETE FROM edit WHERE id = ?').run(id);
  }

  addShort(editId: number, file: string, durationMs: number, board: Board): Short {
    const row = this.db
      .prepare(
        `INSERT INTO short (edit_id, file, duration_ms, created_at, board) VALUES (?, ?, ?, ?, ?)
         RETURNING ${SHORT}`,
      )
      .get(editId, file, durationMs, new Date().toISOString(), JSON.stringify(board));
    return toShort(row)!;
  }

  short(id: number): Short | undefined {
    return toShort(this.db.prepare(`SELECT ${SHORT} FROM short WHERE id = ?`).get(id));
  }

  lastShort(editId: number): Short | undefined {
    return toShort(
      this.db
        .prepare(`SELECT ${SHORT} FROM short WHERE edit_id = ? ORDER BY id DESC LIMIT 1`)
        .get(editId),
    );
  }

  /** 그 방송의 채널에서 게임과 캠을 마지막으로 나눠 놓은 배치 */
  lastPanes(broadcastId: number): Pane[] | undefined {
    const row = this.db
      .prepare(
        `SELECT json_extract(look, '$.panes') AS panes
         FROM clip
         JOIN edit ON edit.id = edit_id
         JOIN broadcast shown ON shown.id = clip.broadcast_id
         JOIN broadcast own ON own.id = ?
         WHERE shown.platform = own.platform AND shown.channel = own.channel AND panes IS NOT NULL
         ORDER BY changed_at DESC, edit.id DESC, place DESC LIMIT 1`,
      )
      .get(broadcastId) as { panes: string } | undefined;
    return row && (JSON.parse(row.panes) as Pane[]);
  }

  private select(where: string, ...values: number[]): EditSummary[] {
    return this.db
      .prepare(
        `SELECT ${SUMMARY} FROM edit JOIN broadcast ON broadcast.id = broadcast_id ${where}
         ORDER BY changed_at DESC, edit.id DESC`,
      )
      .all(...values) as unknown as EditSummary[];
  }

  private putClips(editId: number, track: Track, clips: (Clip | LaidClip)[]) {
    const insert = this.db.prepare(
      `INSERT INTO clip
         (edit_id, clip_no, track, place, at_ms, broadcast_id, meme_id, media_id, start_ms, end_ms, look)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const idsIn = (table: string) =>
      new Set(
        this.db
          .prepare(`SELECT id FROM ${table}`)
          .all()
          .map((row) => row.id),
      );
    const [memes, files] = [idsIn('meme'), idsIn('media')];
    clips.forEach((clip, place) => {
      // 그사이 지운 짤이나 파일 하나 때문에 편집본 전체를 저장하지 못하면 안 된다.
      if (clip.kind === 'meme' && !memes.has(clip.memeId)) return;
      if (clip.kind === 'file' && !files.has(clip.fileId)) return;
      const { id, kind, startMs, endMs, atMs = null, ...rest } = clip as LaidClip;
      const { broadcastId, memeId, fileId, ...look } = rest as unknown as Record<string, never>;
      insert.run(
        ...[editId, id, track, place, atMs],
        kind === 'scene' ? broadcastId! : null,
        kind === 'meme' ? memeId! : null,
        kind === 'file' ? fileId! : null,
        ...[startMs, endMs, JSON.stringify(look)],
      );
    });
  }
}

function toShort(row: object | undefined): Short | undefined {
  if (!row) return undefined;
  const { board, ...short } = row as Omit<Short, 'board'> & { board: string };
  return { ...short, board: JSON.parse(board) };
}

function toClip({ id, broadcastId, memeId, fileId, atMs, startMs, endMs, look }: ClipRow): Clip {
  const placed = {
    ...(JSON.parse(look) as Look & { still?: number }),
    ...{ id, startMs, endMs },
    ...(atMs !== null && { atMs }),
  };
  if (broadcastId !== null) return { ...placed, kind: 'scene', broadcastId };
  if (memeId !== null) return { ...placed, kind: 'meme', memeId };
  return { ...placed, kind: 'file', fileId: fileId! };
}
