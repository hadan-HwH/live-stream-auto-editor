import { t } from './language';
import type { MediaFile } from './edit';
import { REACTIONS } from './reactions';
import { formatTime } from './time';
import { lettersOf, markWords } from './transcript';
import type { Reason, Span } from './types';

export type MemeKind = 'boast' | 'reaction' | 'catchphrase' | 'event';

/** 짤의 종류. 종류마다 다시 꺼낼 때가 다르다. when은 언제 쓰나에 보여 줄 예다 */
export const MEME_KINDS: readonly { kind: MemeKind; label: string; when: string }[] = [
  { kind: 'boast', label: t('큰소리'), when: t('그 말이 뒤집혔을 때') },
  { kind: 'reaction', label: t('리액션'), when: t('이 표정으로 받아칠 때') },
  { kind: 'catchphrase', label: t('유행어'), when: t('그 말이 또 나왔을 때') },
  { kind: 'event', label: t('사건'), when: t('같은 일이 또 났을 때') },
];

/** 짤에 적는 것. 저장한 뒤에도 고칠 수 있다. 종류부터는 적지 않아도 된다 */
export interface MemeLabel {
  name: string;
  tags: string[];
  kind?: MemeKind;
  /** 무슨 일이었는지나 무슨 밈인지 한 줄 */
  line?: string;
  /** 언제 다시 꺼내 쓸지. 찍힌 때가 아니다 */
  when?: string;
}

/** 어느 칸에 있든 짤이면 모두 있는 것 */
interface Shelved extends MemeLabel {
  id: number;
  /** 넣은 시각(ISO 8601) */
  createdAt: string;
  /** "이제 추천 안 함"을 눌렀는지 */
  isMuted: boolean;
}

/** 다시 쓰려고 보관함에 저장한 장면 */
export interface Meme extends Span, Shelved {
  broadcastId: number;
  /** 짤 폴더 안의 파일 이름 */
  file: string;
}

/** 짤로 저장할 때 사람이 정하는 것 */
export type MemeDraft = MemeLabel & Span;

/** 보관함에 보여 주는 짤 */
export interface MemeCard extends Meme {
  /** 어느 방송에서 왔는지 */
  title: string;
  channel: string;
  startedAt: string | null;
  /** 이 짤을 넣은 편집본의 이름 */
  usedIn: string[];
  /** 파일을 옮겼거나 지웠는지 */
  missing: boolean;
  /** 짤에서 방송인이 한 말. 받아쓴 글이 없거나 말이 없으면 비어 있다 */
  said?: string;
  /** 저장한 장면에서 채팅에 쏟아진 유행어 */
  words: string[];
}

/** 가지고 있던 파일로 넣은 짤. 파일은 복사하지 않고 위치만 안다 */
export interface FileMeme extends Shelved {
  /** 누구의 짤인지. null이면 누구의 방송에서나 쓰는 공용 밈이다 */
  channel: string | null;
  /** 밈 사전의 어느 밈인지. 사전에 없는 것이면 비어 있다 */
  entry?: string;
  media: MediaFile;
  /** 이 파일을 넣은 편집본의 이름 */
  usedIn: string[];
}

/** 보관함에 있는 짤 */
export type ShelvedMeme = MemeCard | FileMeme;
export const isFileMeme = (meme: ShelvedMeme): meme is FileMeme => 'media' in meme;
/** 파일이 그 자리에 없는지 */
export const isLost = (meme: ShelvedMeme) => (isFileMeme(meme) ? meme.media.missing : meme.missing);

/** 보관함의 한 칸 */
export interface Shelf {
  /** null이면 공용 밈이다 */
  channel: string | null;
  /** 최근에 넣은 것부터 */
  memes: ShelvedMeme[];
}

export const shelfName = (channel: string | null) =>
  channel === null ? t('공용 밈') : t('{0}의 짤', channel);

/** 방송인마다 한 칸, 맨 아래에 공용 밈. first는 맨 위에 둘 방송인이다. */
export function shelvesOf(memes: MemeCard[], fileMemes: FileMeme[], first?: string): Shelf[] {
  const all = [...memes, ...fileMemes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const channels = new Set([first, ...all.map((meme) => meme.channel)].filter((one) => one));
  return [...(channels as Set<string>), null].map((channel) => ({
    channel,
    memes: all.filter((meme) => meme.channel === channel),
  }));
}

const MAX_FILE_NAME = 60;
/** 찾은 말 앞에 남기는 글자 수. 좁은 목록에서도 찾은 말이 보일 만큼만 남긴다 */
const LEAD = 8;

/** 이름을 비워 두면 쓰는 이름 */
export const nameFor = (title: string, startMs: number) => `${title} ${formatTime(startMs)}`;
/** 파일로 넣은 짤이면 파일 이름에서 확장자를 뺀 것이다 */
export const nameFromFile = (fileName: string) =>
  fileName.normalize('NFC').replace(/(?<=.)\.[^.]*$/, '');

/** 사람이 쓴 태그를 나눈다. "웃김, 한타 대승"이나 "#웃김 #표정"처럼 쓸 수 있다. */
export function parseTags(text: string): string[] {
  const tags = text.split(/[,#]/).map((tag) => tag.trim());
  return [...new Set(tags.filter(Boolean))];
}

/** 후보에서 저장할 때 처음 넣어 둘 태그: 반응의 뜻. 목소리는 왜 커졌는지 몰라서 넣지 않는다 */
export function tagsFor(reasons: Reason[]): string[] {
  return reasons.flatMap(
    ({ reaction }) => REACTIONS.find((r) => r.kind === reaction)?.meaning || [],
  );
}

/** 짤이나 편집본의 이름으로 파일 이름을 짓는다. 같은 이름이 있으면 번호를 붙인다. */
export function fileNameFor(name: string, isTaken: (file: string) => boolean): string {
  const clean = name
    .replace(/\p{Cc}/gu, '')
    .replace(/[/\\:]/g, '-')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const base = [...clean].slice(0, MAX_FILE_NAME).join('').trim() || t('짤');
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? ` ${n}` : ''}.mp4`;
    if (!isTaken(file)) return file;
  }
}

/**
 * 찾을 말을 낱말로 나누고 글자만 남긴다.
 * 이모지나 문장 부호만 적었으면 적은 그대로 찾는다.
 */
export function wordsOf(query: string): string[] {
  const words = query.split(/[\s,#]+/).filter(Boolean);
  const letters = words.map(lettersOf).filter(Boolean);
  return letters.length > 0 ? letters : words;
}

/** 짤에 적은 것, 방송 제목이나 파일 이름, 채널, 한 말에 낱말이 모두 들어 있는 짤을 찾는다. */
export function searchMemes<T extends ShelvedMeme>(memes: T[], query: string): T[] {
  const words = wordsOf(query);
  if (words.length === 0) return memes;
  return memes.filter((meme) => {
    const { name, tags, kind, line = '', when = '', channel } = meme;
    const from = isFileMeme(meme) ? meme.media.name : meme.title;
    const label = MEME_KINDS.find((one) => one.kind === kind)?.label ?? '';
    const labels = [name, ...tags, label, line, when, from, channel ?? t('공용 밈')];
    const said = isFileMeme(meme) ? '' : (meme.said ?? '');
    const text = [...labels, ...[...labels, said].map(lettersOf)].join('\n');
    return words.every((word) => text.includes(word));
  });
}

/**
 * 짤에서 한 말을 찾은 곳과 나머지로 나눈다.
 * 한 줄만 보여줘도 왜 나왔는지 알 수 있게, 처음 찾은 곳의 바로 앞부터 남긴다.
 */
export function saidParts(said: string, query: string): { text: string; isMatch: boolean }[] {
  const words = wordsOf(query);
  // 편집 화면은 끄는 동안 목록을 계속 다시 그린다. 찾는 말이 없으면 글자를 세지 않는다.
  if (words.length === 0) return [{ text: said, isMatch: false }];
  const parts = markWords(said, words);
  const [before, ...rest] = parts;
  if (!before || before.isMatch || !rest.length || before.text.length <= LEAD) return parts;
  // 잘린 낱말이 남지 않게, 뒤에 다른 낱말이 있으면 첫 낱말을 뺀다.
  const lead = before.text.slice(-LEAD).replace(/^\S*\s+(?=\S)/, '');
  return [{ text: `…${lead}`, isMatch: false }, ...rest];
}
