import type { Span } from './types';

/** 방송에 연결한 영상 파일. 파일은 고치거나 옮기지 않고 위치만 안다 */
export interface Source {
  path: string;
  /** 다시보기가 시작하는 순간이 이 파일의 몇 밀리초인지. 파일이 더 늦게 시작하면 0보다 작다 */
  offsetMs: number;
  /**
   * 파일에 적힌 첫 장면의 시각. 보통 0이고, 방송 중간부터 받은 파일은 0이 아닐 수 있다.
   * 앱의 다른 곳에서 말하는 파일의 시각은 모두 첫 장면을 0으로 센다.
   */
  firstMs: number;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  /** 파일을 옮겼거나 지웠으면 missing */
  status: 'linked' | 'missing';
}

/** 다시보기와 그대로 받은 파일의 길이는 이만큼까지 다를 수 있다 */
const NEAR_MS = 3_000;
/** 같은 녹화본이면 길이가 이보다 덜 다르다 */
const SAME_FILE_MS = 1_000;

type Place = Pick<Source, 'offsetMs'>;
export const toFileMs = ({ offsetMs }: Place, atMs: number) => atMs + offsetMs;
export const toReplayMs = ({ offsetMs }: Place, fileMs: number) => fileMs - offsetMs;

/** 그 시각의 화면이 파일에 있는지 */
export function covers(source: Place & Pick<Source, 'durationMs'>, atMs: number): boolean {
  const fileMs = toFileMs(source, atMs);
  return fileMs >= 0 && fileMs < source.durationMs;
}

/** 장면이 파일 안에 모두 있는지 */
export function holds(source: Place & Pick<Source, 'durationMs'>, scene: Span): boolean {
  const isAfterStart = toFileMs(source, scene.startMs) >= 0;
  return isAfterStart && toFileMs(source, scene.endMs) <= source.durationMs + NEAR_MS;
}

/** 장면이 파일의 어디인지. 파일이 조금 일찍 끝나면 있는 데까지다. */
export const spanInFile = (source: Place & Pick<Source, 'durationMs'>, scene: Span): Span => ({
  startMs: toFileMs(source, scene.startMs),
  endMs: Math.min(toFileMs(source, scene.endMs), source.durationMs),
});

/** 방송에서 파일로 쓸 수 있는 범위. 파일이 없으면 방송 전체다. */
export const reachOf = (
  broadcastMs: number,
  source: (Place & Pick<Source, 'durationMs'>) | undefined,
): Span => ({
  startMs: source ? Math.max(0, toReplayMs(source, 0)) : 0,
  endMs: source ? Math.min(broadcastMs, toReplayMs(source, source.durationMs)) : broadcastMs,
});

/** 같은 녹화본인지. 파일을 옮기거나 이름만 바꿨으면 길이가 그대로다. */
export const isSameFile = (durationMs: number, previous?: Pick<Source, 'durationMs'>) =>
  previous !== undefined && Math.abs(previous.durationMs - durationMs) < SAME_FILE_MS;

/** 새로 연결할 파일의 시작. 옮긴 파일을 다시 연결했으면 맞춰 둔 값을 그대로 쓴다. */
export const offsetFor = (
  durationMs: number,
  previous?: Pick<Source, 'offsetMs' | 'durationMs'>,
): number => (previous && isSameFile(durationMs, previous) ? previous.offsetMs : 0);

/** 다시보기를 그대로 받은 파일로 볼 수 있는지. 아니면 시작을 맞춰야 할 수 있다 */
export const isSameLength = ({ durationMs }: Pick<Source, 'durationMs'>, broadcastMs: number) =>
  Math.abs(durationMs - broadcastMs) <= NEAR_MS;
