import { useCallback, useEffect, useState } from 'react';
import type { ClipKind, EditView } from '@/core/api';
import type { Clip } from '@/core/edit';
import { materialOf } from '@/core/material';
import { clipUrl, originOf } from './video-url';

// 소리의 크기를 10초씩 받아 둔다. 파일 하나를 여는 데 시간이 걸려서 몇 개씩만 한꺼번에 받는다.

export const BLOCK_MS = 10_000;
export const EACH_MS = 10;
const AT_ONCE = 3;

const known = new Map<string, Uint8Array>();
const asked = new Set<string>();
const waiting: (() => Promise<void>)[] = [];
const listeners = new Set<() => void>();
let running = 0;

function next() {
  while (running < AT_ONCE && waiting.length > 0) {
    running += 1;
    void waiting.pop()!().finally(() => {
      running -= 1;
      next();
    });
  }
}

function ask(key: string, kind: ClipKind, id: number, block: number) {
  if (asked.has(key)) return;
  asked.add(key);
  waiting.push(async () => {
    const nothing = () => new Uint8Array();
    known.set(key, await window.lorecut.loudness(kind, id, block).catch(nothing));
    for (const listener of listeners) listener();
  });
  next();
}

/** 파일의 fromMs부터 toMs까지의 소리 크기를 읽는 함수. 아직 모르는 곳은 0이다. url이 바뀌면 새로 잰다. */
export function useLoudness(
  url: string | null,
  kind: ClipKind,
  id: number,
  fromMs: number,
  toMs: number,
) {
  const [, redraw] = useState(0);
  const first = Math.max(0, Math.floor(fromMs / BLOCK_MS));
  const last = Math.max(first, Math.floor((toMs - 1) / BLOCK_MS));
  // 몇십 분을 한눈에 볼 때는 파형이 보이지도 않고, 재는 데 오래 걸린다.
  const isTooLong = last - first > 40;
  useEffect(() => {
    if (!url || isTooLong) return;
    const listener = () => redraw((n) => n + 1);
    listeners.add(listener);
    for (let block = first; block <= last; block++) ask(`${url} ${block}`, kind, id, block);
    return () => void listeners.delete(listener);
  }, [url, kind, id, first, last, isTooLong]);
  return (ms: number) => {
    const block = Math.floor(ms / BLOCK_MS);
    return known.get(`${url} ${block}`)?.[Math.floor((ms - block * BLOCK_MS) / EACH_MS)] ?? 0;
  };
}

/**
 * 여러 클립의 소리 크기를 읽는 함수. 시각은 클립의 시각이고, 아직 모르는 곳은 undefined다.
 * isReady는 잴 수 있는 곳을 모두 쟀는지다.
 */
export function useLoudnessOf(clips: Clip[], view: EditView) {
  const [version, redraw] = useState(0);
  const needed = clips.flatMap((clip) => {
    const material = materialOf(clip, view);
    const url = clipUrl(clip, material);
    if (!url || clip.still !== undefined) return [];
    const first = Math.max(0, Math.floor((clip.startMs + material.offsetMs) / BLOCK_MS));
    const last = Math.floor((clip.endMs + material.offsetMs - 1) / BLOCK_MS);
    const [kind, id] = originOf(clip);
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => ({
      ...{ key: `${url} ${first + i}`, kind, id, block: first + i },
    }));
  });
  const all = JSON.stringify(needed);
  useEffect(() => {
    const listener = () => redraw((n) => n + 1);
    listeners.add(listener);
    const list = JSON.parse(all) as typeof needed;
    for (const { key, kind, id, block } of list) ask(key, kind, id, block);
    // 다른 화면이 이미 재 둔 것이 있을 수 있다.
    listener();
    return () => void listeners.delete(listener);
  }, [all]);
  const loudAt = useCallback(
    (clip: Clip, atMs: number) => {
      const material = materialOf(clip, view);
      const ms = atMs + material.offsetMs;
      const block = Math.floor(ms / BLOCK_MS);
      const heard = known.get(`${clipUrl(clip, material)} ${block}`);
      return heard?.[Math.floor((ms - block * BLOCK_MS) / EACH_MS)];
    },
    // 새로 잰 것이 있으면 읽는 쪽도 다시 센다.
    [view, version],
  );
  return { loudAt, isReady: needed.every(({ key }) => known.has(key)) };
}
