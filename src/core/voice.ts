import { isFromVoice } from './candidates';
import type { Word } from './transcript';
import type { Candidate, ListedCandidate, Span, VoiceReason } from './types';
import { overlaps } from './verdicts';

// 기준값은 모두 임시다.
/** 소리의 세기를 재는 단위 */
const FRAME_MS = 25;
/** 이보다 낮은 소리는 빼고 잰다. 폭발음이나 북소리는 대부분 이 아래에 있다 */
const LOWEST_HZ = 300;
/**
 * 낱말 안에서 이만큼째로 센 순간을 낱말의 크기로 본다.
 * 조용하다가 말을 시작하면 yap은 첫 낱말이 1초쯤 먼저 시작한다고 알려서, 고르게 재면 작게 나온다.
 */
const LOUD_PART = 0.9;
/** 앞뒤 2초에서 이만큼째로 약한 순간을 말 뒤에 깔린 소리로 보고 뺀다 */
const FLOOR_PART = 0.1;
const FLOOR_NEAR_MS = 2_000;
/** 소리가 없을 때의 크기 */
const SILENT_DB = -90;

/** 이 시간 안에 이만큼의 낱말을 크게 말해야 한다. 한 낱말만 보면 잘못 잰 것에 휘둘린다 */
const WINDOW_MS = 3_000;
const LOUD_WORDS = 2;
const USUAL_MS = 10 * 60_000;
/** 평소 크기를 새로 재는 간격 */
const USUAL_STEP_MS = 60_000;
const MIN_LOUDER_DB = 4;
const MERGE_MS = 60_000;
const BEFORE_MS = 10_000;
const AFTER_MS = 15_000;
const LIMIT = 30;

type MeasuredWord = Word & { loudDb: number };

/** 낱말마다 말소리의 크기를 잰다. 낱말의 시각은 이 소리의 처음이 0이다. */
export function measureVoice(samples: Int16Array, rate: number, words: Word[]): MeasuredWord[] {
  const powers = powersOf(samples, rate);
  const near = FLOOR_NEAR_MS / FRAME_MS;
  return words.map((word) => {
    const from = Math.floor(word.startMs / FRAME_MS);
    const to = Math.max(from + 1, Math.ceil(word.endMs / FRAME_MS));
    const loud = partOf(powers.subarray(from, to), LOUD_PART);
    const floor = partOf(powers.subarray(Math.max(0, from - near), to + near), FLOOR_PART);
    // 뒤에 깔린 소리가 말소리만큼 커도 조금은 남겨서, 말한 낱말을 소리가 없는 것으로 보지 않는다.
    return { ...word, loudDb: toDb(Math.max(loud - floor, loud / 100)) };
  });
}

/** 25ms마다의 세기. 300Hz보다 낮은 소리는 2차 버터워스 고역 통과 필터로 줄인다. */
function powersOf(samples: Int16Array, rate: number): Float64Array {
  const size = Math.round((rate * FRAME_MS) / 1_000);
  const powers = new Float64Array(Math.ceil(samples.length / size));
  const turn = (2 * Math.PI * LOWEST_HZ) / rate;
  const cos = Math.cos(turn);
  const alpha = Math.sin(turn) / Math.SQRT2;
  const scale = 1 + alpha;
  const b = (1 + cos) / 2 / scale;
  const a1 = (-2 * cos) / scale;
  const a2 = (1 - alpha) / scale;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]! / 32_768;
    const y = b * (x - 2 * x1 + x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    powers[Math.floor(i / size)]! += (y * y) / size;
  }
  return powers;
}

/** 약한 것부터 줄 세웠을 때 part만큼 간 곳의 값 */
const partOf = (powers: Float64Array, part: number) =>
  powers.toSorted()[Math.floor(powers.length * part)] ?? 0;

/** 소수점 아래 한 자리까지 적는다. 시험에서 같은 말도 0.5dB쯤은 다르게 재졌다. */
const toDb = (power: number) =>
  Math.max(SILENT_DB, Math.round(100 * Math.log10(power || Number.MIN_VALUE)) / 10);

/** 방송인이 평소보다 크게 말한 곳을, 크게 튄 순서로 뽑는다. reach는 볼 수 있는 구간이다. */
export function findLoud(words: Word[], reach: Span): Candidate[] {
  const kept: Rise[] = [];
  const rises = risesOf(words.filter((word): word is MeasuredWord => word.loudDb !== undefined));
  for (const rise of rises.sort((a, b) => b.louderDb - a.louderDb)) {
    if (kept.length === LIMIT || rise.louderDb < MIN_LOUDER_DB) break;
    if (kept.every(({ atMs }) => Math.abs(atMs - rise.atMs) > MERGE_MS)) kept.push(rise);
  }
  return kept.map(({ atMs, louderDb }) => ({
    startMs: Math.max(reach.startMs, atMs - BEFORE_MS),
    endMs: Math.min(reach.endMs, atMs + AFTER_MS),
    peakMs: atMs,
    reasons: [{ reaction: 'voice', louderDb: Math.round(louderDb), atMs }],
  }));
}

interface Rise {
  atMs: number;
  /** 앞뒤 10분에 한 말보다 얼마나 큰지 */
  louderDb: number;
}

/** 크게 말한 낱말마다, 거기서부터 3초 안에 낱말 두 개를 평소보다 얼마나 크게 말했는지 잰다. */
function risesOf(words: MeasuredWord[]): Rise[] {
  const usuals = usualPerStep(words);
  const rises: Rise[] = [];
  let end = 0;
  for (const [i, { startMs, loudDb }] of words.entries()) {
    while (end < words.length && words[end]!.startMs < startMs + WINDOW_MS) end += 1;
    const usualDb = usuals[Math.floor(startMs / USUAL_STEP_MS)]!;
    if (loudDb - usualDb < MIN_LOUDER_DB) continue;
    const loudest = words.slice(i, end).sort((a, b) => b.loudDb - a.loudDb);
    const last = loudest[LOUD_WORDS - 1];
    if (last) rises.push({ atMs: startMs, louderDb: last.loudDb - usualDb });
  }
  return rises;
}

/** 1분마다, 그 앞뒤 10분에 한 말의 크기의 가운데 값. 낱말은 시각 순서다 */
function usualPerStep(words: MeasuredWord[]): number[] {
  const steps = Math.floor((words.at(-1)?.startMs ?? 0) / USUAL_STEP_MS) + 1;
  let from = 0;
  let to = 0;
  return Array.from({ length: steps }, (_, step) => {
    const middleMs = (step + 0.5) * USUAL_STEP_MS;
    while (from < words.length && words[from]!.startMs < middleMs - USUAL_MS) from += 1;
    while (to < words.length && words[to]!.startMs <= middleMs + USUAL_MS) to += 1;
    const sorted = Float64Array.from(words.slice(from, to), (word) => word.loudDb).sort();
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  });
}

/** 그 구간 안에서 가장 크게 말한 곳. places는 크게 튄 순서다 */
export const loudIn = <T extends Candidate>({ startMs, endMs }: Span, places: T[]) =>
  places.find(({ peakMs }) => startMs <= peakMs && peakMs < endMs);

/**
 * 목소리 탭에 보여 줄 곳. 크게 튄 순서다.
 * 채팅이나 말로 이미 후보가 된 곳은 뺀다. 사람이 고르거나 버린 곳은 저장한 그대로 둔다.
 */
export function listPlaces(
  places: Candidate[],
  candidates: ListedCandidate[],
): { shown: ListedCandidate[]; coveredCount: number } {
  const saved = candidates.filter(isFromVoice);
  const others = candidates.filter((c) => !isFromVoice(c));
  const uncovered = places.filter((place) => !others.some((c) => loudIn(c, [place])));
  const fresh = uncovered
    .filter((place) => !saved.some((c) => overlaps(c, place)))
    .map((place): ListedCandidate => ({ ...place, verdict: 'unseen', samples: [] }));
  const louder = ({ reasons }: Candidate) => (reasons[0] as VoiceReason).louderDb;
  return {
    shown: [...saved, ...fresh].sort((a, b) => louder(b) - louder(a) || a.peakMs - b.peakMs),
    coveredCount: places.length - uncovered.length,
  };
}
