import { useLayoutEffect, useState, type RefObject } from 'react';

/** 칸의 너비. 창 크기를 바꾸면 따라 바뀐다. */
export function useWidth(box: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current!.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    measure();
    return () => observer.disconnect();
  }, [box]);
  return width;
}
