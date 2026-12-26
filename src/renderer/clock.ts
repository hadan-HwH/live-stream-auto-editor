import { useSyncExternalStore } from 'react';

/** 재생 위치. 편집본의 시각이다. 재생하는 동안 1초에 60번 바뀌어서, 필요한 곳만 따로 듣는다. */
export class Clock {
  private ms = 0;
  private listeners = new Set<() => void>();
  get = () => this.ms;
  set = (ms: number) => {
    if (ms === this.ms) return;
    this.ms = ms;
    for (const listener of this.listeners) listener();
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}

/** 재생 위치에서 뽑아낸 값. 그 값이 달라질 때만 다시 그린다. */
export const useClock = <T extends number | string | null | undefined>(
  clock: Clock,
  pick: (ms: number) => T,
): T => useSyncExternalStore(clock.subscribe, () => pick(clock.get()));
