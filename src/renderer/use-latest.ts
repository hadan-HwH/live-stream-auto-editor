import { useCallback, useLayoutEffect, useRef } from 'react';

/** 그릴 때마다 새로 생기는 함수를 늘 같은 함수로 바꾼다. 부르면 마지막에 그린 화면의 것이 돈다. */
export function useLatest<Args extends unknown[]>(run: (...args: Args) => void) {
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
