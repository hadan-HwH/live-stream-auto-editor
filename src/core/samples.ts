import type { Language } from './language';
import { widthOf } from './spoken';
import { SWEAR } from './swear';
import type { Candidate, ChatMessage } from './types';

const BEFORE_MS = 5_000;
const AFTER_MS = 35_000;
/** 한글 32자의 너비 */
const MAX_WIDTH = 32;
/** 한글이나 영어 낱말이 이만큼은 있어야 무슨 장면인지 짐작할 만하다. 그런 글이 없으면 뒤의 값으로 고른다 */
const MIN_SYLLABLES = [3, 2];
const UNIT: Record<Language, RegExp> = { ko: /[가-힣]/g, en: /[가-힣]|[a-z][a-z'’]+/gi };
const EMOTE = /\{:[^:]+:\}/g;
const REACTION_ONLY = /[ㅋㅎㅠㅜㄷ?!.~\s]/g;
const SKIP = /@|https?:/;

/** 후보가 어떤 장면인지 짐작할 만한 채팅을 고른다. */
export function sampleChats(
  messages: ChatMessage[],
  { reasons }: Candidate,
  language: Language = 'ko',
  count = 4,
): string[] {
  const times = reasons.map((r) => r.atMs);
  const from = Math.min(...times) - BEFORE_MS;
  const to = Math.max(...times) + AFTER_MS;

  const lines = new Map<string, string>();
  for (const { kind, atMs, text } of messages) {
    if (kind !== 'chat' || atMs < from || atMs >= to) continue;
    const line = text.replace(EMOTE, '').replace(/\s+/g, ' ').trim();
    const said = line.replace(REACTION_ONLY, '');
    if (widthOf(line) > MAX_WIDTH || SKIP.test(line) || SWEAR.test(line)) continue;
    if (!lines.has(said)) lines.set(said, line);
  }
  const countUnits = (text: string) => text.match(UNIT[language])?.length ?? 0;
  const picks = MIN_SYLLABLES.map((min) =>
    [...lines]
      .filter(([said, line]) => countUnits(language === 'en' ? line : said) >= min)
      .map(([, line]) => line),
  );
  return spread(picks.find((picked) => picked.length > 0) ?? [], count);
}

/** 앞에서 뒤까지 고르게 count개를 남긴다. */
function spread(lines: string[], count: number): string[] {
  if (lines.length <= count) return lines;
  const gap = (lines.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => lines[Math.floor(i * gap)]!);
}
