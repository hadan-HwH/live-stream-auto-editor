import type { Board } from './edit';
import type { MemeCard } from './meme';
import { heardIn, wordsHeard, type HeardWord } from './said';
import { widthOf } from './spoken';
import { CAPTION_PLACE, CAPTION_STYLE, type NewText, type TextBlock } from './text';
import { layOut } from './timeline';
import type { Word } from './transcript';

/** 한 번에 보여 줄 너비(한글 14자)와 시간 */
const MAX_WIDTH = 14;
const MAX_MS = 3_000;
/** 이보다 오래 쉬면 자막을 나눈다 */
const PAUSE_MS = 600;
/** 다음 자막이 이보다 가까우면 그때까지 보여줘서 깜빡이지 않게 한다 */
const NEAR_MS = 400;
const MIN_MS = 400;

/** 이어지는 화면에서 한 말로 자막을 만든다. wordsOf는 그 방송에서 한 말이고, 시각은 방송의 시각이다. */
export function captionsFor(
  { clips }: Pick<Board, 'clips'>,
  wordsOf: (broadcastId: number) => Word[],
  memes: MemeCard[],
): NewText[] {
  const cues = layOut(clips).flatMap((placed) => {
    const heard = heardIn(placed.clip, memes);
    return heard ? group(wordsHeard(placed, heard, wordsOf(heard.broadcastId))) : [];
  });
  const lastMs = layOut(clips).at(-1)?.toMs ?? 0;
  return cues.map((words, i) => {
    const startMs = words[0]!.startMs;
    const nextMs = cues[i + 1]?.[0]!.startMs ?? lastMs;
    const saidMs = Math.max(words.at(-1)!.endMs, startMs + MIN_MS);
    return {
      text: words.map((w) => (w.isBleeped ? '*'.repeat(w.text.length) : w.text)).join(' '),
      startMs,
      endMs: nextMs - saidMs < NEAR_MS ? Math.max(nextMs, startMs + 1) : saidMs,
      isCaption: true,
      beats: words.map((w) => w.startMs - startMs),
      style: CAPTION_STYLE,
      ...CAPTION_PLACE,
    };
  });
}

function group(words: HeardWord[]): HeardWord[][] {
  const cues: HeardWord[][] = [];
  for (const word of words) {
    const cue = cues.at(-1);
    const width = cue ? widthOf([...cue, word].map((w) => w.text).join(' ')) : 0;
    const isSame =
      cue &&
      word.startMs - cue.at(-1)!.endMs < PAUSE_MS &&
      width <= MAX_WIDTH &&
      word.endMs - cue[0]!.startMs <= MAX_MS;
    if (isSame) cue.push(word);
    else cues.push([word]);
  }
  return cues;
}

/** 자막을 다른 편집 프로그램이나 유튜브에 넣을 수 있는 SRT로 적는다. */
export const toSrt = (texts: Pick<TextBlock, 'text' | 'startMs' | 'endMs'>[]) =>
  texts
    .toSorted((a, b) => a.startMs - b.startMs)
    .map((t, i) => `${i + 1}\n${stamp(t.startMs)} --> ${stamp(t.endMs)}\n${t.text}\n`)
    .join('\n');

const stamp = (ms: number) => {
  const pad = (value: number, length = 2) => String(Math.floor(value)).padStart(length, '0');
  const [h, m, s] = [ms / 3_600_000, (ms / 60_000) % 60, (ms / 1_000) % 60];
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1_000, 3)}`;
};
