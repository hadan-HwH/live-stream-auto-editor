import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

/** 구간의 끝을 이만큼 넘었으면 사람이 뒤로 옮긴 것이다. 그때는 멈추지 않는다 */
const JUMPED_MS = 3_000;

export interface FileState {
  paused: boolean;
  /** 파일의 재생 위치 */
  fileMs: number;
}

/** 여기의 시각은 모두 파일의 시각이고, 첫 장면이 0이다 */
export interface FilePlayerHandle {
  play: (fileMs: number, untilMs?: number) => void;
  resume: () => void;
  pause: () => void;
  /** 멈춘 채로 그 시각의 화면을 보여준다 */
  show: (fileMs: number) => void;
  now: () => number;
}

interface Props {
  ref: Ref<FilePlayerHandle>;
  url: string;
  /** 파일에 적힌 첫 장면의 시각. 재생기의 시각은 여기서부터 시작한다 */
  firstMs: number;
  /** 처음 보여줄 시각 */
  startMs: number;
  hidden: boolean;
  onState: (state: FileState) => void;
  onFail: () => void;
}

/** 연결한 영상 파일을 재생한다. */
export function FilePlayer({ ref, url, firstMs, startMs, hidden, onState, onFail }: Props) {
  const box = useRef<HTMLVideoElement>(null);
  const toVideo = (fileMs: number) => (fileMs + firstMs) / 1_000;
  const now = () => Math.round(box.current!.currentTime * 1_000) - firstMs;
  const [src] = useState(() => `${url}#t=${toVideo(Math.max(0, startMs))}`);
  const untilMs = useRef<number | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const stopAtEnd = () => {
    clearTimeout(stopTimer.current);
    const video = box.current;
    if (!video || video.paused || untilMs.current === null) return;
    const leftMs = untilMs.current - now();
    if (leftMs > 0) {
      stopTimer.current = setTimeout(stopAtEnd, leftMs / video.playbackRate);
      return;
    }
    untilMs.current = null;
    if (leftMs > -JUMPED_MS) video.pause();
  };
  const report = () => {
    onState({ paused: box.current!.paused, fileMs: now() });
    stopAtEnd();
  };
  // 화면을 떠나면 소리도 멈춘다.
  useEffect(() => {
    const video = box.current!;
    return () => video.pause();
  }, []);

  useImperativeHandle(ref, () => {
    const video = box.current!;
    // 재생을 시작하자마자 멈추면 실패로 알려 온다. 문제가 아니라서 넘긴다. 진짜 문제는 onError로 온다.
    const resume = () => void video.play().catch(() => {});
    return {
      play: (fileMs, until) => {
        untilMs.current = until ?? null;
        video.currentTime = toVideo(fileMs);
        resume();
      },
      resume,
      pause: () => video.pause(),
      show: (fileMs) => {
        video.pause();
        video.currentTime = toVideo(fileMs);
      },
      now,
    };
  }, [firstMs]);

  return (
    <video
      ref={box}
      src={src}
      hidden={hidden}
      controls
      preload="auto"
      onPlay={report}
      onPause={report}
      onSeeking={report}
      onTimeUpdate={report}
      onRateChange={report}
      onLoadedMetadata={report}
      onError={onFail}
    />
  );
}
