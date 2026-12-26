import { useEffect, useState } from 'react';
import type { MakeChoice, ToMake, VideoProblem } from '@/core/api';
import type { Short } from '@/core/edit';

/** 편집본을 숏츠로 뽑는 일 */
export interface Making {
  editId: number;
  status: 'running' | 'done' | 'failed';
  /** 얼마나 뽑았는지 0에서 1까지 */
  ratio: number;
  short?: Short;
  problem?: VideoProblem;
}

/** 편집본을 뽑는다. 다른 화면을 봐도 이어지도록 앱이 들고 있는다. */
export function useMaking() {
  const [making, setMaking] = useState<Making | null>(null);
  useEffect(
    () => window.lorecut.onShortProgress((ratio) => setMaking((now) => now && { ...now, ratio })),
    [],
  );

  const make = async (editId: number, choice: MakeChoice, what: ToMake) => {
    const started: Making = { editId, status: 'running', ratio: 0 };
    setMaking(started);
    const result = await window.lorecut.makeShort(editId, choice, what);
    if (!result) setMaking(null);
    else if (result.ok) setMaking({ ...started, status: 'done', short: result.short });
    else setMaking({ ...started, status: 'failed', problem: result.reason });
  };
  const stop = () => void window.lorecut.stopShort();
  return { making, make, stop };
}
