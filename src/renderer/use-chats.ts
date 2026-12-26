import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatLine, Chats } from '@/core/chat-overlay';

/** 방송마다 화면에 띄울 만한 채팅. 한 번 읽으면 편집 화면을 닫을 때까지 다시 읽지 않는다. */
export function useChats(broadcastIds: number[]) {
  const asked = useRef(new Map<number, Promise<ChatLine[]>>());
  const [chats, setChats] = useState<Chats>({});
  const needed = [...new Set(broadcastIds)].sort((a, b) => a - b).join();
  /** 다 읽을 때까지 기다린다 */
  const read = useCallback(async (): Promise<Chats> => {
    const ids = needed.split(',').filter(Boolean).map(Number);
    const all = ids.map(async (id) => {
      const lines = asked.current.get(id) ?? window.lorecut.chat(id);
      asked.current.set(id, lines);
      return [id, await lines] as const;
    });
    return Object.fromEntries(await Promise.all(all));
  }, [needed]);
  useEffect(() => {
    let isOver = false;
    void read().then((all) => !isOver && setChats(all));
    return () => {
      isOver = true;
    };
  }, [read]);
  return { chats, read };
}
