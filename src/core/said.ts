import { widthOf } from './spoken';
import { isBleeped } from './bleep';
import type { Clip } from './edit';
import type { MemeCard } from './meme';
import type { PlacedClip } from './timeline';
import type { Word } from './transcript';
import type { Span } from './types';

// 편집본에서 들리는 말. 자막과 대본이 같은 시각을 쓰게 여기에서만 옮긴다.

/** 한글 한 글자를 말하는 데 길어야 이만큼 걸린다고 본다 */
const LETTER_MS = 250;
/** 이보다 오래 쉬고 한 말은 시작이 일찍 적혀 있을 수 있다 */
const REST_MS = 200;

/** 편집본에서 들리는 낱말 */
export interface HeardWord extends Word {
  /** 삐 소리로 덮었는지 */
  isBleeped?: boolean;
}

type Memes = Pick<MemeCard, 'id' | 'broadcastId' | 'startMs'>[];

/** 클립이 나온 방송. 클립의 시각에 shiftMs를 더하면 방송의 시각이다. 가져온 파일이면 null이다. */
export function replayOf(
  clip: Clip,
  memes: Memes,
): { broadcastId: number; shiftMs: number } | null {
  if (clip.kind === 'scene') return { broadcastId: clip.broadcastId, shiftMs: 0 };
  const meme = clip.kind === 'meme' && memes.find((m) => m.id === clip.memeId);
  return meme ? { broadcastId: meme.broadcastId, shiftMs: meme.startMs } : null;
}

/** 클립에서 들리는 방송의 구간. 들리지 않으면 null이다. */
export function heardIn(clip: Clip, memes: Memes): (Span & { broadcastId: number }) | null {
  const replay = replayOf(clip, memes);
  if (!replay || clip.still !== undefined || clip.volume === 0) return null;
  const { broadcastId, shiftMs } = replay;
  return { broadcastId, startMs: clip.startMs + shiftMs, endMs: clip.endMs + shiftMs };
}

/** 들리는 구간의 낱말을 편집본의 시각으로 옮긴다. words의 시각은 방송의 시각이다. */
export function wordsHeard(
  { clip, fromMs, toMs }: PlacedClip,
  heard: Span,
  words: Word[],
): HeardWord[] {
  const { speed = 1 } = clip;
  const editMs = (ms: number) => fromMs + (ms - heard.startMs) / speed;
  const middleOf = (w: Word) => (w.startMs + w.endMs) / 2;
  return settled(words)
    .filter((w) => {
      // 절반 넘게 잘려 나간 낱말은 들리지 않는다.
      return heard.startMs <= middleOf(w) && middleOf(w) < heard.endMs;
    })
    .map((w) => ({
      text: w.text,
      startMs: Math.max(fromMs, Math.round(editMs(w.startMs))),
      endMs: Math.min(toMs, Math.round(editMs(w.endMs))),
      ...(isBleeped(clip, middleOf(w) - heard.startMs + clip.startMs) && { isBleeped: true }),
    }));
}

/** 방송 하나의 낱말은 몇만 개다. 클립마다 다시 고치지 않는다 */
const known = new WeakMap<Word[], Word[]>();

/** 받아쓰기는 조용하다가 처음 한 말의 시작을 1초쯤 일찍 적는다. 글자 수에 맞게 늦춘다. */
function settled(words: Word[]): Word[] {
  let made = known.get(words);
  if (!made) {
    made = words.map((word, i) => {
      const isFirst = word.startMs - (words[i - 1]?.endMs ?? -Infinity) > REST_MS;
      const longest = Math.max(400, widthOf(word.text) * LETTER_MS);
      return isFirst ? { ...word, startMs: Math.max(word.startMs, word.endMs - longest) } : word;
    });
    known.set(words, made);
  }
  return made;
}
