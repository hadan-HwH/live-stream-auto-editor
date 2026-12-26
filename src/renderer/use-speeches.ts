import { useEffect, useState } from 'react';
import type { EditView, Speech } from '@/core/api';
import type { Clip } from '@/core/edit';
import { heardIn } from '@/core/said';

export type SpeechOf = Record<number, Speech>;
const AGAIN_MS = 3_000;

/** 이어진 화면에 나오는 방송마다 받아쓴 말. 아직 받아쓰는 중이면 새로 쓴 것을 계속 받는다. */
export function useSpeeches(clips: Clip[], { memes }: EditView): SpeechOf {
  const [speeches, setSpeeches] = useState<SpeechOf>({});
  const heard = clips.flatMap((clip) => heardIn(clip, memes)?.broadcastId ?? []);
  const needed = [...new Set(heard)].sort((a, b) => a - b).join();
  useEffect(() => {
    let isOver = false;
    let timer: ReturnType<typeof setTimeout>;
    const ids = needed.split(',').filter(Boolean).map(Number);
    const look = async () => {
      const all = await Promise.all(ids.map((id) => window.lorecut.speech(id)));
      if (isOver) return;
      setSpeeches((before) => {
        const next = ids.map((id, i) => [id, newer(before[id], all[i]!)] as const);
        const isSame =
          next.length === Object.keys(before).length && next.every(([id, s]) => before[id] === s);
        return isSame ? before : Object.fromEntries(next);
      });
      // 받아쓰는 중이면 조금 뒤에 다시 본다. 밖에서 시작할 수도 있어서 계속 본다.
      if (all.some((s) => s.percent < 100)) timer = setTimeout(() => void look(), AGAIN_MS);
    };
    void look();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [needed]);
  return speeches;
}

/** 새로 받아쓴 것이 없으면 전에 받은 것을 그대로 쓴다. 그래야 대본을 다시 만들지 않는다 */
function newer(before: Speech | undefined, now: Speech): Speech {
  if (!before || before.untilMs !== now.untilMs || before.words.length !== now.words.length)
    return now;
  const isSame = before.isRunning === now.isRunning && before.percent === now.percent;
  return isSame ? before : { ...now, words: before.words };
}
