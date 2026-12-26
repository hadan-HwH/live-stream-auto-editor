import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditView } from '@/core/api';
import { keepMaterials } from '@/core/board';
import { emptyBoard, type Board } from '@/core/edit';
import { amend, record, redo, startHistory, undo, type History } from '@/core/history';
import { followTo } from '@/core/play';
import { Clock } from './clock';

type Change = (board: Board) => Board;
const DRAFT_MS = 300;

/** 편집본 하나를 열어 고친다. 고친 것은 바로 저장한다. */
export function useEdit(id: number) {
  const [view, setView] = useState<EditView | null>(null);
  const [name, setName] = useState('');
  const [clock] = useState(() => new Clock());
  const [history, setHistory] = useState<History<Board>>(() => startHistory(emptyBoard()));
  /** 끄는 동안의 모습. 놓으면 기록한다 */
  const [draft, setDraft] = useState<Board | null>(null);
  // 그림이 다시 그려지기 전에 연달아 고쳐도 앞의 것을 잃지 않게 가장 새 값을 따로 들고 있는다.
  const latest = useRef({ history, draft, name });
  /** 마지막으로 저장한 모습. 아직 열지 않았으면 비어 있다 */
  const saved = useRef<{ name: string; board: Board }>(undefined);
  /** 저장하지 못했는지 */
  const [isUnsaved, setUnsaved] = useState(false);
  const board = history.now;

  /** 보이는 그대로 저장한다. 끄거나 쓰는 중인 것도 넣는다 */
  const keep = useCallback(() => {
    const last = saved.current;
    const { name: title, draft: shown, history: now } = latest.current;
    const next = { name: title, board: shown ?? now.now };
    if (!last || (last.name === next.name && last.board === next.board)) return;
    saved.current = next;
    window.lorecut.saveEdit(id, { name: next.name, ...next.board }).then(
      () => setUnsaved(false),
      (error: unknown) => {
        console.error(error);
        // 다음에 고칠 때 통째로 다시 저장한다.
        if (saved.current === next) saved.current = last;
        setUnsaved(true);
      },
    );
  }, [id]);

  const drag = useCallback((next: Board | null) => {
    latest.current.draft = next;
    setDraft(next);
  }, []);
  const go = useCallback(
    (next: History<Board>, atMs?: number) => {
      const before = latest.current.history.now;
      latest.current.history = next;
      setHistory(next);
      drag(null);
      clock.set(atMs ?? followTo(before.clips, next.now.clips, clock.get()));
    },
    [clock, drag],
  );

  const load = useCallback(async () => {
    const opened = await window.lorecut.openEdit(id);
    if (!opened) return;
    const { id: _, broadcastId: __, name: title, ...first } = opened.edit;
    setView(opened);
    if (saved.current) {
      // 보관함에서 지운 짤은 되돌려도 다시 나오지 않아야 한다.
      // 글을 쓰거나 끄는 도중이면 그대로 이어서 한다.
      const { draft: doing } = latest.current;
      go(amend(latest.current.history, (one) => keepMaterials(one, opened)));
      if (doing) drag(keepMaterials(doing, opened));
      return;
    }
    saved.current = { name: title, board: first };
    latest.current.name = title;
    setName(title);
    go(startHistory(first), 0);
  }, [id, go, drag]);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (!draft) return keep();
    // 끄는 동안에는 잠깐 멈출 때만 저장한다.
    const timer = setTimeout(keep, DRAFT_MS);
    return () => clearTimeout(timer);
  }, [name, board, draft, keep]);
  useEffect(() => {
    window.addEventListener('pagehide', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, [keep]);

  return {
    view,
    name,
    /** 기록한 모습 */
    board,
    /** 화면에 보일 모습 */
    shown: draft ?? board,
    clock,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    isUnsaved,
    load,
    rename: (to: string) => {
      latest.current.name = to;
      setName(to);
    },
    /** 고친 것을 적는다. atMs를 주면 그곳을 본다 */
    change: (to: Change, atMs?: number) => {
      const { history: now } = latest.current;
      go(record(now, to(now.now)), atMs);
      return latest.current.history.now;
    },
    /** 끄는 동안의 모습을 바꾼다. 기록한 모습에서 시작한다 */
    drag: (to: Change) => drag(to(latest.current.history.now)),
    /** 끌던 것을 놓는다 */
    settle: (atMs?: number) => {
      const { history: now, draft: next } = latest.current;
      if (next) go(record(now, next), atMs);
    },
    undo: () => go(undo(latest.current.history)),
    redo: () => go(redo(latest.current.history)),
  };
}
