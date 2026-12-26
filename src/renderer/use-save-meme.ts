import { useEffect, useState } from 'react';
import type { VideoProblem } from '@/core/api';
import type { MemeDraft } from '@/core/meme';
import type { JudgedCandidate } from '@/core/types';

const IDLE: Saving = { status: 'idle', name: '', peakMs: null, ratio: 0 };

export interface Saving {
  status: 'idle' | 'running' | 'saved' | 'failed';
  /** 저장하는 짤의 이름 */
  name: string;
  /** 어느 후보에서 저장하는지 */
  peakMs: number | null;
  /** 얼마나 저장했는지 0에서 1까지 */
  ratio: number;
  problem?: VideoProblem;
}

/** 구간을 잘라 보관함에 넣는다. 저장하는 동안 다른 후보를 봐도 결과를 알 수 있게 화면이 들고 있는다. */
export function useSaveMeme(broadcastId: number) {
  const [saving, setSaving] = useState(IDLE);
  useEffect(
    () => window.lorecut.onSaveProgress((ratio) => setSaving((now) => ({ ...now, ratio }))),
    [],
  );

  const save = async (candidate: JudgedCandidate, draft: MemeDraft) => {
    const started: Saving = { ...IDLE, name: draft.name, peakMs: candidate.peakMs };
    setSaving({ ...started, status: 'running' });
    const result = await window.lorecut.saveMeme(broadcastId, candidate, draft);
    setSaving(
      result.ok
        ? { ...started, status: 'saved' }
        : { ...started, status: 'failed', problem: result.reason },
    );
    return result;
  };
  const clear = () => setSaving((now) => (now.status === 'running' ? now : IDLE));
  return { saving, save, clear };
}
