import { useEffect, useRef, useState } from 'react';
import type { ReplayState } from '@/core/api';
import { covers, toFileMs, toReplayMs, type Source } from '@/core/source';
import type { FilePlayerHandle, FileState } from './components/FilePlayer';

const CLOSED: ReplayState = { status: 'closed', atMs: null };
/** 다시보기 페이지의 재생 위치는 0.3초마다 온다. 그 사이는 시계로 채우되 이보다 멀리 가지 않는다 */
const MAX_GUESS_MS = 1_000;

/**
 * 연결한 영상 파일로 재생한다. 파일이 없거나 파일에 없는 시각이면 다시보기 페이지로 재생한다.
 * 시각은 모두 다시보기 시작부터 잰다.
 */
export function usePlayer(broadcastId: number, file: Source | undefined) {
  const video = useRef<FilePlayerHandle>(null);
  const [fileState, setFileState] = useState<FileState>({ paused: true, fileMs: 0 });
  const [replay, setReplay] = useState(CLOSED);
  const heardAt = useRef(0);
  /** 방금 고른 시각이 없던 파일. 이 파일을 연결해 둔 동안은 다시보기 페이지로 재생한다 */
  const [lacking, setLacking] = useState<string | null>(null);
  /** 마지막으로 고른 시각. 앱에서 재생하지 못했을 때 브라우저로 이 시각을 연다 */
  const [askedMs, setAskedMs] = useState(0);
  const onFile = file !== undefined && file.path !== lacking;

  useEffect(() => {
    const stopListening = window.lorecut.onReplayState((state) => {
      heardAt.current = performance.now();
      setReplay(state);
    });
    return () => {
      stopListening();
      window.lorecut.closeReplay();
      setReplay(CLOSED);
    };
  }, []);
  useEffect(() => {
    if (onFile) window.lorecut.closeReplay();
  }, [onFile]);

  const state: ReplayState = onFile
    ? {
        status: fileState.paused ? 'paused' : 'playing',
        atMs: toReplayMs(file, fileState.fileMs),
      }
    : replay;

  /** 그 시각부터 재생한다. untilMs가 있으면 거기서 멈춘다. */
  const play = (atMs: number, untilMs?: number) => {
    const inFile = file !== undefined && covers(file, atMs);
    setAskedMs(atMs);
    setLacking(file && !inFile ? file.path : null);
    if (inFile) {
      video.current?.play(toFileMs(file, atMs), untilMs && toFileMs(file, untilMs));
    } else {
      video.current?.pause();
      void window.lorecut.play(broadcastId, atMs, untilMs);
    }
  };
  const pause = () => (onFile ? video.current?.pause() : window.lorecut.pauseReplay());
  const toggle = () => {
    if (state.status === 'playing') pause();
    else if (onFile) video.current?.resume();
    else if (state.status === 'paused' && state.atMs !== null) play(state.atMs);
  };
  /** 멈춘 채로 그 시각의 화면을 보여준다. 다시보기 페이지는 옮길 때마다 새로 받아야 해서 하지 않는다. */
  const show = (atMs: number) => {
    if (onFile && covers(file, atMs)) video.current?.show(toFileMs(file, atMs));
  };
  /** 지금 보이는 화면의 시각. 아직 재생한 적이 없으면 null */
  const now = (): number | null => {
    if (onFile) return video.current && toReplayMs(file, video.current.now());
    if (replay.status === 'paused') return replay.atMs;
    if (replay.status !== 'playing' || replay.atMs === null) return null;
    return replay.atMs + Math.min(MAX_GUESS_MS, performance.now() - heardAt.current);
  };

  return {
    video,
    state,
    askedMs,
    /** 파일을 새로 연결했을 때 처음 보여줄 시각. 다시보기 페이지로 보던 곳에서 이어진다 */
    resumeMs: replay.atMs ?? askedMs,
    onFile,
    setFileState,
    play,
    pause,
    toggle,
    show,
    now,
  };
}

export type Player = ReturnType<typeof usePlayer>;
