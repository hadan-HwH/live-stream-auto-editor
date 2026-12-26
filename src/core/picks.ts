import type { EditView, PickedScene } from './api';
import { hasScene, type Board } from './edit';
import { isFileMeme, isLost, type ShelvedMeme } from './meme';
import { editMsOf, layOut } from './timeline';
import type { ChatReason } from './types';
import { wordKey, wordsAround } from './words';

// 편집본에 놓은 장면에 지난 짤을 잇는다. 밖으로 보내는 것이 없다.

/** 장면 하나에 잇는 짤의 수와, 그 가운데 공용 밈의 수 */
const MAX_PICKS = 3;
const MAX_COMMON = 1;
/** 이보다 짧은 말은 뜻을 알기 어려워 잇지 않는다 */
const MIN_LETTERS = 2;
/** 이보다 짧은 말은 다른 말의 일부일 때가 많다. "가자"와 "가자미"처럼 */
const MIN_PART = 3;
/** 채팅이 위로하거나 사과하는 말로 찼으면 웃길 장면이 아니다 */
const SERIOUS =
  /힘내|쾌차|명복|애도|조의|위로|건강|병원|수술|사과(드|하|합|했)|사죄|죄송|condolence|funeral|hospital|surgery|cancer|getwel|pasedaway|prayer/;

/** 이 방송인의 짤만, 같이, 공용 밈만 */
export type PickFrom = 'own' | 'both' | 'common';

/** 장면에 이은 짤 하나 */
export interface MemePick {
  meme: ShelvedMeme;
  /** 같은 유행어 */
  word: string;
  /** 그때도 채팅에 쏟아졌는지(chat), 이름이나 태그에 있는지(label), 짤에서 한 말인지(said) */
  why: 'chat' | 'label' | 'said';
}

/** 편집본에 놓은 장면 하나와 거기에 이은 짤 */
export interface ScenePicks {
  broadcastId: number;
  scene: PickedScene;
  /** 이 장면을 쓰는 클립. 나눠 놓았으면 여럿이다 */
  clipIds: number[];
  /** 유행어가 나온 때. 그때를 잘라 냈으면 장면의 처음이다. 편집본의 시각이다 */
  atMs: number;
  /** 장면에서 채팅에 쏟아진 유행어 */
  words: ChatReason[];
  /** 앞의 것이 더 잘 맞는다 */
  picks: MemePick[];
}

type From = Pick<EditView, 'broadcasts' | 'memes' | 'fileMemes'>;

/** 놓은 장면마다 유행어가 같은 짤을 잇는다. 놓인 차례대로다. */
export function linkByWords(board: Board, view: From, from: PickFrom = 'both'): ScenePicks[] {
  const free = [...view.memes, ...view.fileMemes].filter(
    (meme) => !meme.isMuted && !isLost(meme) && !isPlaced(board, meme),
  );
  return scenesOn(board, view).map(({ channel, ...found }) => {
    const own = from === 'common' ? [] : linked(free, channel, found.words);
    const common = from === 'own' ? [] : linked(free, null, found.words).slice(0, MAX_COMMON);
    return { ...found, picks: [...own, ...common].slice(0, MAX_PICKS) };
  });
}

type FoundScene = Omit<ScenePicks, 'picks'> & { channel: string };

function scenesOn(board: Board, { broadcasts }: From): FoundScene[] {
  const found = new Map<number, FoundScene>();
  for (const { clip, fromMs } of layOut(board.clips)) {
    if (clip.kind !== 'scene') continue;
    const { id: broadcastId, channel, scenes } = broadcasts.find((b) => b.id === clip.broadcastId)!;
    for (const scene of scenes.filter((one) => hasScene([clip], broadcastId, one))) {
      const words = wordsAround(scene.reasons, scene);
      const known = found.get(scene.id) ?? {
        ...{ broadcastId, channel, scene, words },
        clipIds: [],
        atMs: fromMs,
      };
      const spokenMs = words[0]?.atMs ?? -1;
      const isHere = clip.startMs <= spokenMs && spokenMs < clip.endMs;
      found.set(scene.id, {
        ...known,
        clipIds: [...known.clipIds, clip.id],
        ...(isHere && { atMs: editMsOf(board.clips, { clipId: clip.id, atMs: spokenMs }) }),
      });
    }
  }
  return [...found.values()];
}

/** 그 칸에서 유행어가 같은 짤. 채팅까지 같은 것부터다. */
function linked(memes: ShelvedMeme[], channel: string | null, words: ChatReason[]): MemePick[] {
  const picks = memes
    .filter((meme) => meme.channel === channel)
    .flatMap((meme) => {
      const [best] = words
        .flatMap(({ word }): MemePick[] => {
          const why = whyLinked(meme, word!);
          return why ? [{ meme, word: word!, why }] : [];
        })
        .sort(byWhy);
      return best ?? [];
    });
  return picks.sort(byWhy);
}

const ORDER: MemePick['why'][] = ['chat', 'label', 'said'];
const byWhy = (a: MemePick, b: MemePick) => ORDER.indexOf(a.why) - ORDER.indexOf(b.why);

/** 영어 낱말은 띄어 써서 다른 낱말의 일부와 구별된다. "ace"는 "place"에서 찾지 않는다 */
const LATIN = /^[a-z0-9]+$/;
const eachKey = (text: string) => text.split(/\s+/).map(wordKey).filter(Boolean).join(' ');
const wholeWord = (word: string) =>
  new RegExp(`(?<![a-z0-9])${eachKey(word).replaceAll(' ', '\\s*')}(?![a-z0-9])`);

function whyLinked(meme: ShelvedMeme, word: string): MemePick['why'] | null {
  const key = wordKey(word);
  if (key.length < MIN_LETTERS || SERIOUS.test(key)) return null;
  const isPart = key.length >= MIN_PART;
  const whole = LATIN.test(key) && wholeWord(word);
  const isIn = (text: string) =>
    whole
      ? whole.test(eachKey(text))
      : isPart
        ? wordKey(text).includes(key)
        : text.split(/\s+/).some((one) => wordKey(one) === key);
  const { words = [], said = '' } = isFileMeme(meme) ? {} : meme;
  if (words.some((one) => wordKey(one) === key)) return 'chat';
  if ([meme.name, ...meme.tags].some(isIn)) return 'label';
  return isPart && isIn(said) ? 'said' : null;
}

/** 편집본에 이미 놓았는지. 놓은 장면에서 저장한 짤은 같은 화면이라 놓은 것으로 본다. */
function isPlaced({ clips, over, sounds }: Board, meme: ShelvedMeme): boolean {
  const all = [...clips, ...over, ...sounds];
  if (isFileMeme(meme)) return all.some((c) => c.kind === 'file' && c.fileId === meme.media.id);
  return (
    all.some((c) => c.kind === 'meme' && c.memeId === meme.id) ||
    hasScene(all, meme.broadcastId, meme)
  );
}
