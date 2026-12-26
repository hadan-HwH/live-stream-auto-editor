import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { MediaFile } from '@/core/edit';
import type { FileMeme, Meme, MemeCard, MemeKind, MemeLabel } from '@/core/meme';
import type { Replay } from '@/core/replay-link';
import type { Source } from '@/core/source';
import type { Language } from '@/core/language';
import { spokenIn } from '@/core/spoken';
import type { TranscriptPiece } from '@/core/transcript';
import type {
  Broadcast,
  BroadcastSummary,
  ChatMessage,
  JudgedCandidate,
  Reason,
  Span,
} from '@/core/types';
import { wordsAround } from '@/core/words';
import { EditStore } from './edit-store';
import type { ReplayChat } from './replay-chat';
import type { ReplayInfo } from './site';
import { transaction } from './transaction';

// 표를 바꿀 때는 이 목록 끝에 새 단계를 더한다. 이미 있는 단계는 고치지 않는다.
export const MIGRATIONS = [
  `
  CREATE TABLE broadcast (
    id INTEGER PRIMARY KEY,
    platform TEXT NOT NULL,
    video_no TEXT NOT NULL,
    title TEXT NOT NULL,
    channel TEXT NOT NULL,
    started_at TEXT,
    duration_ms INTEGER NOT NULL,
    chat_status TEXT NOT NULL CHECK (chat_status IN ('partial', 'ready')),
    chat_until_ms INTEGER NOT NULL,
    found_at TEXT NOT NULL,
    UNIQUE (platform, video_no)
  ) STRICT;

  CREATE TABLE chat_message (
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    at_ms INTEGER NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    user_no INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX chat_message_time ON chat_message (broadcast_id, at_ms);

  -- 고르거나 버린 후보만 저장한다. 나머지는 열 때마다 채팅에서 다시 뽑는다.
  CREATE TABLE candidate (
    id INTEGER PRIMARY KEY,
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    peak_ms INTEGER NOT NULL,
    reasons TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('picked', 'dropped'))
  ) STRICT;
  CREATE INDEX candidate_broadcast ON candidate (broadcast_id);
  `,
  `
  CREATE TABLE source (
    broadcast_id INTEGER PRIMARY KEY REFERENCES broadcast (id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    offset_ms INTEGER NOT NULL,
    first_ms INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    fps REAL NOT NULL
  ) STRICT;

  -- 고르기를 풀어도 고친 시작과 끝이 남도록 'unseen'도 저장할 수 있게 한다.
  CREATE TABLE new_candidate (
    id INTEGER PRIMARY KEY,
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    peak_ms INTEGER NOT NULL,
    reasons TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('unseen', 'picked', 'dropped'))
  ) STRICT;
  INSERT INTO new_candidate SELECT * FROM candidate;
  DROP TABLE candidate;
  ALTER TABLE new_candidate RENAME TO candidate;
  CREATE INDEX candidate_broadcast ON candidate (broadcast_id);

  -- 사람이 시작과 끝을 고친 후보
  CREATE TABLE scene (
    id INTEGER PRIMARY KEY,
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    candidate_id INTEGER NOT NULL UNIQUE REFERENCES candidate (id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    CHECK (start_ms < end_ms)
  ) STRICT;

  CREATE TABLE meme (
    id INTEGER PRIMARY KEY,
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id),
    candidate_id INTEGER REFERENCES candidate (id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    tags TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    file TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    CHECK (start_ms < end_ms)
  ) STRICT;
  CREATE INDEX meme_candidate ON meme (candidate_id);
  `,
  `
  CREATE TABLE edit (
    id INTEGER PRIMARY KEY,
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id),
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    changed_at TEXT NOT NULL
  ) STRICT;

  -- 장면이면 broadcast_id만, 짤이면 meme_id만 있다. 짤을 지우면 그 클립도 빠진다.
  CREATE TABLE clip (
    edit_id INTEGER NOT NULL REFERENCES edit (id) ON DELETE CASCADE,
    clip_no INTEGER NOT NULL,
    place INTEGER NOT NULL,
    broadcast_id INTEGER REFERENCES broadcast (id),
    meme_id INTEGER REFERENCES meme (id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    fit TEXT NOT NULL CHECK (fit IN ('fill', 'whole')),
    x REAL NOT NULL CHECK (x BETWEEN 0 AND 1),
    PRIMARY KEY (edit_id, clip_no),
    CHECK (start_ms < end_ms),
    CHECK ((broadcast_id IS NULL) <> (meme_id IS NULL))
  ) STRICT;
  CREATE INDEX clip_meme ON clip (meme_id);

  CREATE TABLE short (
    id INTEGER PRIMARY KEY,
    edit_id INTEGER NOT NULL REFERENCES edit (id) ON DELETE CASCADE,
    file TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    clips TEXT NOT NULL
  ) STRICT;
  CREATE INDEX short_edit ON short (edit_id);
  `,
  `
  -- 방송인의 말을 글로 옮긴 것. 5분짜리 조각마다 한 줄이고, 낱말의 시각은 연결한 파일의 시각이다.
  CREATE TABLE transcript (
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    piece INTEGER NOT NULL,
    words TEXT NOT NULL,
    PRIMARY KEY (broadcast_id, piece)
  ) STRICT;
  `,
  `
  -- 편집에 쓰려고 컴퓨터에서 가져온 영상, 그림, 소리
  CREATE TABLE media (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('video', 'image', 'sound')),
    first_ms INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL
  ) STRICT;

  -- track은 타임라인의 줄이다. 이어지는 화면(main)은 place 순서대로 붙고, 나머지는 at_ms에 놓인다.
  CREATE TABLE new_clip (
    edit_id INTEGER NOT NULL REFERENCES edit (id) ON DELETE CASCADE,
    clip_no INTEGER NOT NULL,
    track TEXT NOT NULL CHECK (track IN ('main', 'over', 'sounds')),
    place INTEGER NOT NULL,
    at_ms INTEGER,
    broadcast_id INTEGER REFERENCES broadcast (id),
    meme_id INTEGER REFERENCES meme (id) ON DELETE CASCADE,
    media_id INTEGER REFERENCES media (id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    look TEXT NOT NULL,
    PRIMARY KEY (edit_id, clip_no),
    CHECK (start_ms < end_ms),
    CHECK ((track = 'main') = (at_ms IS NULL)),
    CHECK ((broadcast_id IS NOT NULL) + (meme_id IS NOT NULL) + (media_id IS NOT NULL) = 1)
  ) STRICT;
  INSERT INTO new_clip
    SELECT edit_id, clip_no, 'main', place, NULL, broadcast_id, meme_id, NULL, start_ms, end_ms,
      json_object('framing', json_object('fit', fit, 'x', x))
    FROM clip;
  DROP TABLE clip;
  ALTER TABLE new_clip RENAME TO clip;
  CREATE INDEX clip_meme ON clip (meme_id);
  CREATE INDEX clip_media ON clip (media_id);

  ALTER TABLE edit ADD COLUMN texts TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE edit ADD COLUMN canvas TEXT NOT NULL
    DEFAULT '{"ratio":"9:16","background":"#000000"}';

  ALTER TABLE short RENAME COLUMN clips TO board;
  UPDATE short SET board = json_object(
    'clips', json(board), 'over', json('[]'), 'sounds', json('[]'), 'texts', json('[]'),
    'canvas', json('{"ratio":"9:16","background":"#000000"}')
  );
  `,
  `
  -- 장면 위에 씌운 효과
  ALTER TABLE edit ADD COLUMN effects TEXT NOT NULL DEFAULT '[]';
  UPDATE short SET board = json_set(board, '$.effects', json('[]'));
  `,
  `
  -- 짤에 적는 것. 비어 있으면 아직 적지 않은 것이다. is_muted는 추천하지 말라고 했는지다.
  ALTER TABLE meme ADD COLUMN kind TEXT
    CHECK (kind IN ('boast', 'reaction', 'catchphrase', 'event'));
  ALTER TABLE meme ADD COLUMN line TEXT;
  ALTER TABLE meme ADD COLUMN when_to_use TEXT;
  ALTER TABLE meme ADD COLUMN is_muted INTEGER NOT NULL DEFAULT 0;

  -- 가지고 있던 파일로 넣은 짤. channel이 비어 있으면 누구의 방송에서나 쓰는 공용 밈이다.
  CREATE TABLE file_meme (
    id INTEGER PRIMARY KEY,
    media_id INTEGER NOT NULL UNIQUE REFERENCES media (id) ON DELETE CASCADE,
    channel TEXT,
    entry TEXT,
    name TEXT NOT NULL,
    tags TEXT NOT NULL,
    kind TEXT CHECK (kind IN ('boast', 'reaction', 'catchphrase', 'event')),
    line TEXT,
    when_to_use TEXT,
    is_muted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- 방송에서 쓰는 말. 받아쓴 글은 말마다 따로 두어, 말을 바꿨다가 되돌려도 남아 있다.
  ALTER TABLE broadcast ADD COLUMN language TEXT NOT NULL DEFAULT 'ko'
    CHECK (language IN ('ko', 'en'));
  CREATE TABLE new_transcript (
    broadcast_id INTEGER NOT NULL REFERENCES broadcast (id) ON DELETE CASCADE,
    language TEXT NOT NULL CHECK (language IN ('ko', 'en')),
    piece INTEGER NOT NULL,
    words TEXT NOT NULL,
    PRIMARY KEY (broadcast_id, language, piece)
  ) STRICT;
  INSERT INTO new_transcript SELECT broadcast_id, 'ko', piece, words FROM transcript;
  DROP TABLE transcript;
  ALTER TABLE new_transcript RENAME TO transcript;
  `,
];

const BROADCAST = `
  id, platform, video_no AS videoNo, title, channel, started_at AS startedAt, duration_ms AS durationMs,
  chat_status AS chatStatus, chat_until_ms AS chatUntilMs, language`;

/** 방송에서 지금 고른 말 */
const SPOKEN = '(SELECT language FROM broadcast WHERE id = ?1)';

/** 이 짤이나 파일을 넣은 편집본의 이름 */
const usedIn = (which: string) => `
  (SELECT json_group_array(name) FROM (
     SELECT DISTINCT edit.id, edit.name FROM clip JOIN edit ON edit.id = edit_id
     WHERE ${which} ORDER BY edit.id
   )) AS usedIn`;

const LABEL = 'name, tags, kind, line, when_to_use AS "when", is_muted AS isMuted';

const MEME = `
  meme.id, broadcast_id AS broadcastId, ${LABEL}, start_ms AS startMs, end_ms AS endMs,
  file, created_at AS createdAt, title, channel, started_at AS startedAt,
  (SELECT reasons FROM candidate WHERE candidate.id = candidate_id) AS reasons,
  ${usedIn('meme_id = meme.id')}`;

/** 표에 적힌 모양 */
interface LabelRow {
  name: string;
  tags: string;
  kind: MemeKind | null;
  line: string | null;
  when: string | null;
  isMuted: number;
}

/** 적지 않은 것은 빼고 읽는다. */
const labelOf = ({ name, tags, kind, line, when, isMuted }: LabelRow) => ({
  name,
  tags: JSON.parse(tags) as string[],
  ...(kind && { kind }),
  ...(line && { line }),
  ...(when && { when }),
  isMuted: isMuted === 1,
});
const labelValues = ({ name, tags, kind, line, when }: MemeLabel) =>
  [name, JSON.stringify(tags), kind ?? null, line || null, when || null] as const;

/** 파일이 그 자리에 있는지는 기록만 봐서는 모른다 */
export type SavedSource = Omit<Source, 'status'>;
export type SavedFile = Omit<MediaFile, 'id' | 'name' | 'missing' | 'usedIn'>;
export type SavedMeme = Omit<MemeCard, 'missing' | 'said'>;
export type SavedFileMeme = Omit<FileMeme, 'media'> & { mediaId: number };

/** 사용자 컴퓨터에만 저장하는 기록 */
export class Store {
  readonly edits: EditStore;
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.migrate();
    this.edits = new EditStore(this.db);
  }

  close() {
    this.db.close();
  }

  /** 방송과 채팅을 저장한다. 이미 있는 방송이면 채팅만 바꾸고, 판단과 고른 말은 남긴다. */
  saveBroadcast(
    { platform, videoNo }: Replay,
    info: ReplayInfo,
    { messages, stoppedAtMs }: ReplayChat,
  ): number {
    return transaction(this.db, () => {
      const { id } = this.db
        .prepare(
          `INSERT INTO broadcast
             (platform, video_no, title, channel, started_at, duration_ms, chat_status, chat_until_ms, found_at, language)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (platform, video_no) DO UPDATE SET
             title = excluded.title, channel = excluded.channel, started_at = excluded.started_at,
             duration_ms = excluded.duration_ms, chat_status = excluded.chat_status,
             chat_until_ms = excluded.chat_until_ms, found_at = excluded.found_at
           RETURNING id`,
        )
        .get(
          platform,
          videoNo,
          info.title,
          info.channel,
          info.startedAt,
          info.durationMs,
          stoppedAtMs === null ? 'ready' : 'partial',
          stoppedAtMs ?? info.durationMs,
          new Date().toISOString(),
          spokenIn(messages),
        ) as { id: number };

      this.db.prepare('DELETE FROM chat_message WHERE broadcast_id = ?').run(id);
      const insert = this.db.prepare(
        'INSERT INTO chat_message (broadcast_id, at_ms, kind, text, user_no) VALUES (?, ?, ?, ?, ?)',
      );
      for (const m of messages) insert.run(id, m.atMs, m.kind, m.text, m.userNo);
      return id;
    });
  }

  /** 채팅 없이 영상 파일만으로 시작한 방송을 저장한다. */
  addVideoBroadcast(name: string, language: Language, source: SavedSource): number {
    return transaction(this.db, () => {
      const { title } = this.db
        .prepare(
          // 누구 방송인지 모르는 동안 다른 방송인의 짤과 섞이지 않게, 이미 있는 이름은 쓰지 않는다.
          `WITH RECURSIVE name (no, title) AS (
             SELECT 1, ?1 UNION ALL SELECT no + 1, ?1 || ' (' || (no + 1) || ')' FROM name
           )
           SELECT title FROM name
           WHERE title NOT IN (SELECT channel FROM broadcast)
             AND title NOT IN (SELECT title FROM broadcast WHERE platform = 'file')
             AND title NOT IN (SELECT channel FROM file_meme WHERE channel IS NOT NULL)
           LIMIT 1`,
        )
        .get(name) as { title: string };
      const { id } = this.db
        .prepare(
          `INSERT INTO broadcast
             (platform, video_no, title, channel, duration_ms, chat_status, chat_until_ms, found_at, language)
           VALUES ('file', ?1, ?2, ?2, ?3, 'ready', ?3, ?4, ?5) RETURNING id`,
        )
        .get(randomUUID(), title, source.durationMs, new Date().toISOString(), language) as {
        id: number;
      };
      this.linkSource(id, source);
      return id;
    });
  }

  /** 영상 파일로 시작한 방송이 누구의 것인지 적는다. 비우면 적지 않은 것이 된다. */
  setChannel(id: number, name: string) {
    const broadcast = this.broadcast(id);
    if (broadcast?.platform !== 'file') return;
    const { title, channel } = broadcast;
    const next = name.trim() || title;
    transaction(this.db, () => {
      this.db.prepare('UPDATE broadcast SET channel = ? WHERE id = ?').run(next, id);
      // 이름을 적기 전에 이 방송의 칸에 넣어 둔 파일도 함께 옮긴다.
      if (channel !== title) return;
      this.db.prepare('UPDATE file_meme SET channel = ? WHERE channel = ?').run(next, channel);
    });
  }

  /** 이 파일을 연결해 둔 방송. 채팅이 있는 방송부터, 최근 것부터 */
  linkedTo(path: string): { broadcastId: number; durationMs: number }[] {
    return this.db
      .prepare(
        `SELECT broadcast_id AS broadcastId, source.duration_ms AS durationMs
         FROM source JOIN broadcast ON broadcast.id = broadcast_id
         WHERE path = ? ORDER BY platform = 'file', broadcast_id DESC`,
      )
      .all(path) as { broadcastId: number; durationMs: number }[];
  }

  broadcast(id: number): Broadcast | undefined {
    return this.db.prepare(`SELECT ${BROADCAST} FROM broadcast WHERE id = ?`).get(id) as
      Broadcast | undefined;
  }

  find({ platform, videoNo }: Replay): Broadcast | undefined {
    return this.db
      .prepare(`SELECT ${BROADCAST} FROM broadcast WHERE platform = ? AND video_no = ?`)
      .get(platform, videoNo) as Broadcast | undefined;
  }

  broadcasts(): BroadcastSummary[] {
    return this.db
      .prepare(
        `SELECT ${BROADCAST}, (
           SELECT count(*) FROM candidate
           WHERE broadcast_id = broadcast.id AND verdict = 'picked'
         ) AS pickedCount
         FROM broadcast ORDER BY found_at DESC, id DESC`,
      )
      .all() as unknown as BroadcastSummary[];
  }

  messages(broadcastId: number): ChatMessage[] {
    return this.db
      .prepare(
        `SELECT at_ms AS atMs, kind, text, user_no AS userNo
         FROM chat_message WHERE broadcast_id = ? ORDER BY at_ms, rowid`,
      )
      .all(broadcastId) as unknown as ChatMessage[];
  }

  judged(broadcastId: number): JudgedCandidate[] {
    const rows = this.db
      .prepare(
        `SELECT c.id, c.start_ms AS startMs, c.end_ms AS endMs, c.peak_ms AS peakMs, reasons, verdict,
           scene.start_ms AS sceneStartMs, scene.end_ms AS sceneEndMs,
           (SELECT count(*) FROM meme WHERE candidate_id = c.id) AS memeCount
         FROM candidate c LEFT JOIN scene ON scene.candidate_id = c.id
         WHERE c.broadcast_id = ? ORDER BY c.start_ms`,
      )
      .all(broadcastId) as unknown as (Omit<JudgedCandidate, 'reasons' | 'scene'> & {
      reasons: string;
      sceneStartMs: number | null;
      sceneEndMs: number;
    })[];
    return rows.map(({ sceneStartMs, sceneEndMs, reasons, ...row }) => ({
      ...row,
      reasons: JSON.parse(reasons),
      ...(sceneStartMs !== null && { scene: { startMs: sceneStartMs, endMs: sceneEndMs } }),
    }));
  }

  /**
   * 후보를 고르거나 버린다. 저장한 후보의 id를 돌려준다.
   * 판단을 지우면 저장한 것도 지운다. 단, 시작과 끝을 고쳤거나 짤로 저장한 후보는 남긴다.
   */
  judge(broadcastId: number, candidate: JudgedCandidate): number | undefined {
    const { startMs, endMs, peakMs, reasons, verdict } = candidate;
    const saved = this.db
      .prepare('SELECT id FROM candidate WHERE id = ? OR (broadcast_id = ? AND peak_ms = ?)')
      .get(candidate.id ?? null, broadcastId, peakMs) as { id: number } | undefined;
    if (saved) {
      this.db.prepare('UPDATE candidate SET verdict = ? WHERE id = ?').run(verdict, saved.id);
      const { changes } = this.db
        .prepare(
          `DELETE FROM candidate WHERE id = ? AND verdict = 'unseen'
             AND NOT EXISTS (SELECT 1 FROM scene WHERE candidate_id = candidate.id)
             AND NOT EXISTS (SELECT 1 FROM meme WHERE candidate_id = candidate.id)`,
        )
        .run(saved.id);
      return changes ? undefined : saved.id;
    }
    if (verdict === 'unseen') return undefined;
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO candidate (broadcast_id, start_ms, end_ms, peak_ms, reasons, verdict)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(broadcastId, startMs, endMs, peakMs, JSON.stringify(reasons), verdict);
    return Number(lastInsertRowid);
  }

  /** 후보의 시작과 끝을 고친다. 고친 후보는 고른 것으로 친다. 저장한 후보의 id를 돌려준다. */
  trim(broadcastId: number, candidate: JudgedCandidate, { startMs, endMs }: Span): number {
    return transaction(this.db, () => {
      const id = this.judge(broadcastId, { ...candidate, verdict: 'picked' })!;
      this.db
        .prepare(
          `INSERT INTO scene (broadcast_id, candidate_id, start_ms, end_ms) VALUES (?, ?, ?, ?)
           ON CONFLICT (candidate_id) DO UPDATE SET
             start_ms = excluded.start_ms, end_ms = excluded.end_ms`,
        )
        .run(broadcastId, id, startMs, endMs);
      return id;
    });
  }

  source(broadcastId: number): SavedSource | undefined {
    return this.db
      .prepare(
        `SELECT path, offset_ms AS offsetMs, first_ms AS firstMs, duration_ms AS durationMs,
           width, height, fps
         FROM source WHERE broadcast_id = ?`,
      )
      .get(broadcastId) as SavedSource | undefined;
  }

  linkSource(broadcastId: number, source: SavedSource) {
    const { path, offsetMs, firstMs, durationMs, width, height, fps } = source;
    this.db
      .prepare(
        `REPLACE INTO source
           (broadcast_id, path, offset_ms, first_ms, duration_ms, width, height, fps)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(broadcastId, path, offsetMs, firstMs, durationMs, width, height, fps);
  }

  moveSource(broadcastId: number, offsetMs: number) {
    this.db
      .prepare('UPDATE source SET offset_ms = ? WHERE broadcast_id = ?')
      .run(offsetMs, broadcastId);
  }

  setLanguage(broadcastId: number, language: Language) {
    this.db.prepare('UPDATE broadcast SET language = ? WHERE id = ?').run(language, broadcastId);
  }

  /** 받아쓴 조각. 파일의 처음부터. 몇 번부터 몇 번까지인지 주면 그것만 읽는다 */
  transcript(
    broadcastId: number,
    { first, last } = { first: 0, last: Number.MAX_SAFE_INTEGER },
  ): TranscriptPiece[] {
    const rows = this.db
      .prepare(
        `SELECT piece, words FROM transcript
         WHERE broadcast_id = ?1 AND language = ${SPOKEN} AND piece BETWEEN ?2 AND ?3 ORDER BY piece`,
      )
      .all(broadcastId, first, last) as { piece: number; words: string }[];
    return rows.map(({ piece, words }) => ({ piece, words: JSON.parse(words) }));
  }

  savePiece(broadcastId: number, { piece, words }: TranscriptPiece) {
    this.db
      .prepare(
        `INSERT INTO transcript (broadcast_id, language, piece, words) VALUES (?1, ${SPOKEN}, ?2, ?3)
         ON CONFLICT (broadcast_id, language, piece) DO UPDATE SET words = excluded.words`,
      )
      .run(broadcastId, piece, JSON.stringify(words));
  }

  deleteTranscript(broadcastId: number) {
    this.db.prepare('DELETE FROM transcript WHERE broadcast_id = ?').run(broadcastId);
  }

  addMeme(meme: Omit<Meme, 'id' | 'createdAt' | 'isMuted'> & { candidateId?: number }): number {
    const { broadcastId, candidateId = null, startMs, endMs, file } = meme;
    const now = new Date().toISOString();
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO meme
           (name, tags, kind, line, when_to_use, broadcast_id, candidate_id, start_ms, end_ms, file,
            created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...labelValues(meme), broadcastId, candidateId, startMs, endMs, file, now);
    return Number(lastInsertRowid);
  }

  /** 최근에 저장한 것부터 */
  memes(): SavedMeme[] {
    return this.selectMemes('ORDER BY meme.id DESC');
  }

  meme(id: number): SavedMeme | undefined {
    return this.selectMemes('WHERE meme.id = ?', id)[0];
  }

  changeMeme(id: number, { file, ...label }: MemeLabel & Pick<Meme, 'file'>) {
    this.db
      .prepare(
        `UPDATE meme SET name = ?, tags = ?, kind = ?, line = ?, when_to_use = ?, file = ?
         WHERE id = ?`,
      )
      .run(...labelValues(label), file, id);
  }

  muteMeme(id: number, isMuted: boolean) {
    this.db.prepare('UPDATE meme SET is_muted = ? WHERE id = ?').run(Number(isMuted), id);
  }

  deleteMeme(id: number) {
    this.db.prepare('DELETE FROM meme WHERE id = ?').run(id);
  }

  /** 파일로 넣은 짤. 최근에 넣은 것부터 */
  fileMemes(): SavedFileMeme[] {
    const rows = this.db
      .prepare(
        `SELECT id, media_id AS mediaId, channel, entry, ${LABEL}, created_at AS createdAt,
           ${usedIn('clip.media_id = file_meme.media_id')}
         FROM file_meme ORDER BY id DESC`,
      )
      .all() as unknown as (LabelRow &
      Omit<SavedFileMeme, keyof LabelRow | 'usedIn' | 'entry'> & {
        entry: string | null;
        usedIn: string;
      })[];
    return rows.map(({ id, mediaId, channel, entry, createdAt, ...row }) => ({
      ...{ id, mediaId, channel, createdAt },
      ...(entry && { entry }),
      ...labelOf(row),
      usedIn: JSON.parse(row.usedIn),
    }));
  }

  addFileMeme(meme: MemeLabel & Pick<FileMeme, 'channel' | 'entry'> & { mediaId: number }): number {
    const { mediaId, channel, entry } = meme;
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO file_meme
           (name, tags, kind, line, when_to_use, media_id, channel, entry, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...labelValues(meme), mediaId, channel, entry ?? null, new Date().toISOString());
    return Number(lastInsertRowid);
  }

  changeFileMeme(id: number, label: MemeLabel) {
    this.db
      .prepare(
        `UPDATE file_meme SET name = ?, tags = ?, kind = ?, line = ?, when_to_use = ?
         WHERE id = ?`,
      )
      .run(...labelValues(label), id);
  }

  /** 다른 칸으로 옮긴다. */
  moveFileMeme(id: number, { channel, entry }: Pick<FileMeme, 'channel' | 'entry'>) {
    this.db
      .prepare('UPDATE file_meme SET channel = ?, entry = ? WHERE id = ?')
      .run(channel, entry ?? null, id);
  }

  muteFileMeme(id: number, isMuted: boolean) {
    this.db.prepare('UPDATE file_meme SET is_muted = ? WHERE id = ?').run(Number(isMuted), id);
  }

  deleteFileMeme(id: number) {
    this.db.prepare('DELETE FROM file_meme WHERE id = ?').run(id);
  }

  /** 이미 넣은 파일이면 정보만 새로 적는다. */
  addFile({ path, kind, firstMs, durationMs, width, height }: SavedFile): number {
    const { id } = this.db
      .prepare(
        `INSERT INTO media (path, kind, first_ms, duration_ms, width, height)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET
           kind = excluded.kind, first_ms = excluded.first_ms, duration_ms = excluded.duration_ms,
           width = excluded.width, height = excluded.height
         RETURNING id`,
      )
      .get(path, kind, firstMs, durationMs, width, height) as { id: number };
    return id;
  }

  /** 최근에 넣은 것부터 */
  files(): (SavedFile & Pick<MediaFile, 'id' | 'usedIn'>)[] {
    const rows = this.db
      .prepare(
        `SELECT id, path, kind, first_ms AS firstMs, duration_ms AS durationMs, width, height,
           (SELECT json_group_array(DISTINCT edit_id) FROM clip WHERE media_id = media.id) AS usedIn
         FROM media ORDER BY id DESC`,
      )
      .all() as unknown as (SavedFile & { id: number; usedIn: string })[];
    return rows.map((row) => ({ ...row, usedIn: JSON.parse(row.usedIn) }));
  }

  /** 목록에서 뺀다. 편집본에서 쓰거나 보관함에 넣은 파일은 그대로 둔다. */
  removeFile(id: number) {
    this.db
      .prepare(
        `DELETE FROM media WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM clip WHERE media_id = media.id)
           AND NOT EXISTS (SELECT 1 FROM file_meme WHERE media_id = media.id)`,
      )
      .run(id);
  }

  /** 파일을 옮겼을 때 새 위치를 적는다. 옮긴 파일을 이미 따로 넣었으면 하나로 합친다. */
  moveFile(id: number, { path, kind, firstMs, durationMs, width, height }: SavedFile) {
    transaction(this.db, () => {
      const others = this.db
        .prepare('SELECT id FROM media WHERE path = ? AND id <> ?')
        .all(path, id) as { id: number }[];
      for (const other of others) {
        this.db.prepare('UPDATE clip SET media_id = ? WHERE media_id = ?').run(id, other.id);
        this.db.prepare('DELETE FROM media WHERE id = ?').run(other.id);
      }
      this.db
        .prepare(
          `UPDATE media SET path = ?, kind = ?, first_ms = ?, duration_ms = ?, width = ?, height = ?
           WHERE id = ?`,
        )
        .run(path, kind, firstMs, durationMs, width, height, id);
    });
  }

  private selectMemes(rest: string, ...values: number[]): SavedMeme[] {
    const rows = this.db
      .prepare(`SELECT ${MEME} FROM meme JOIN broadcast ON broadcast.id = broadcast_id ${rest}`)
      .all(...values) as unknown as (LabelRow &
      Omit<SavedMeme, keyof LabelRow | 'usedIn' | 'words'> & {
        reasons: string | null;
        usedIn: string;
      })[];
    return rows.map(({ kind, line, when, reasons, ...row }) => ({
      ...row,
      ...labelOf({ ...row, kind, line, when }),
      words: wordsAround(JSON.parse(reasons ?? '[]') as Reason[], row).map((r) => r.word!),
      usedIn: JSON.parse(row.usedIn),
    }));
  }

  private migrate() {
    const { user_version: done } = this.db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    MIGRATIONS.slice(done).forEach((sql, i) => {
      transaction(this.db, () => {
        this.db.exec(sql);
        this.db.exec(`PRAGMA user_version = ${done + i + 1}`);
      });
    });
  }
}
