/** 되돌릴 수 있는 값. 고칠 때마다 이전 값을 쌓아 둔다. */
export interface History<T> {
  past: T[];
  now: T;
  /** 되돌린 값. 가장 최근에 되돌린 것이 맨 앞이다 */
  future: T[];
}

export const startHistory = <T>(now: T): History<T> => ({ past: [], now, future: [] });

/** 고친 값을 적는다. 바뀐 것이 없으면 적지 않는다. */
export const record = <T>(history: History<T>, next: T): History<T> =>
  next === history.now ? history : { past: [...history.past, history.now], now: next, future: [] };

export function undo<T>(history: History<T>): History<T> {
  const { past, now, future } = history;
  if (past.length === 0) return history;
  return { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future] };
}

export function redo<T>(history: History<T>): History<T> {
  const { past, now, future } = history;
  if (future.length === 0) return history;
  return { past: [...past, now], now: future[0]!, future: future.slice(1) };
}

/** 기록에 있는 값을 모두 고친다. */
export const amend = <T>({ past, now, future }: History<T>, fix: (value: T) => T): History<T> => ({
  past: past.map(fix),
  now: fix(now),
  future: future.map(fix),
});
