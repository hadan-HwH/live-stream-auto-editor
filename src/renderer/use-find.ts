import { useEffect, useState } from 'react';
import type { FindProblem, FindProgress } from '@/core/api';

export interface Finding {
  running: boolean;
  progress: FindProgress | null;
  problem: FindProblem | null;
  find: (link: string) => Promise<void>;
  stop: () => void;
}

/** 링크의 방송에서 채팅을 받는다. 다 받으면 onFound에 방송 id를 준다. */
export function useFind(onFound: (id: number) => void): Finding {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<FindProgress | null>(null);
  const [problem, setProblem] = useState<FindProblem | null>(null);
  useEffect(() => window.lorecut.onFindProgress(setProgress), []);

  const find = async (link: string) => {
    setRunning(true);
    setProgress(null);
    setProblem(null);
    const result = await window.lorecut.find(link);
    setRunning(false);
    if (result.ok) onFound(result.id);
    else setProblem(result.reason);
  };
  return { running, progress, problem, find, stop: () => void window.lorecut.stopFinding() };
}
