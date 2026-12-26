import { useEffect, useRef, useState } from 'react';
import type { AiFailure } from '@/core/ai';
import { changesOf, type Change } from '@/core/ai-changes';
import type { EditView } from '@/core/api';
import type { Board } from '@/core/edit';

/** 부탁 하나와 그 결과 */
export interface AiTurn {
  id: number;
  prompt: string;
  before: Board;
  /** 앞의 부탁이 끝난 다음 사람이 고친 것 */
  byHand: Change[];
  startedAt: number;
  /** 되돌린 다음 새로 부탁했는지 */
  wasUndone?: boolean;
  /** 아직 고치는 중이면 비어 있다 */
  result?: { after: Board; changes: Change[]; reply: string; seconds: number } | AiFailure;
}

/** 부탁하기 전으로 돌아가 있는지. ⌘Z로 되돌려도 안다 */
export const isUndone = ({ before, result }: AiTurn, board: Board) =>
  result !== undefined && 'after' in result && result.after !== before && board === before;

interface Options {
  editId: number;
  view: EditView | null;
  /** 고친 것을 적고, 적은 뒤의 편집본을 돌려준다 */
  change: (to: (board: Board) => Board) => Board;
}

/** 이 편집본에 한 부탁들. 화면을 떠나면 하던 부탁을 멈추고 목록도 비운다. */
export function useAi({ editId, view, change }: Options) {
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      void window.lorecut.stopAi();
    };
  }, [editId]);

  const last = turns.at(-1);
  const isAsking = last !== undefined && last.result === undefined;

  const ask = async (prompt: string) => {
    if (!view || isAsking) return;
    const before = change((board) => board);
    const past = turns.map((turn) =>
      isUndone(turn, before) ? { ...turn, wasUndone: true } : turn,
    );
    // 고치지 못했거나 되돌린 부탁은 건너뛰고, 마지막으로 고친 모습과 견준다.
    const done = past.findLast(
      ({ result, wasUndone }) => result && 'after' in result && !wasUndone,
    );
    const from = done?.result && 'after' in done.result ? done.result.after : before;
    const id = (last?.id ?? 0) + 1;
    const byHand = changesOf(from, before, view).filter(({ isKept }) => !isKept);
    const startedAt = Date.now();
    setTurns([...past, { id, prompt, before, byHand, startedAt }]);
    const answer = await window.lorecut
      .askAi(editId, prompt, before)
      .catch((error: unknown): AiFailure => {
        console.error(error);
        return { ok: false, reason: 'failed' };
      });
    if (isGone.current) return;
    const finish = (result: AiTurn['result']) =>
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, result } : turn)));
    if (!answer.ok) return finish(answer);
    const { board, reply } = answer;
    const after = board ? change(() => board) : before;
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1_000));
    finish({ after, changes: changesOf(before, after, view), reply, seconds });
  };

  return { turns, isAsking, ask, stop: () => void window.lorecut.stopAi() };
}
