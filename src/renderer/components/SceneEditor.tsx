import { t } from '@/core/language';
import type { Edge } from '@/core/edit';
import { JUST_BEFORE_MS, withEnd, withStart } from '@/core/span';
import { formatExactTime, formatSceneLength } from '@/core/time';
import type { Span } from '@/core/types';
import type { ReactNode } from 'react';
import type { RankedCandidate } from '../screens/FindScreen';
import type { Player } from '../use-player';
import { useShortcuts } from '../use-shortcuts';
import { TrimBar } from './TrimBar';

/** 끝을 고치면 이만큼 앞에서부터 들려준다 */
const HEAR_BEFORE_END_MS = 2_000;

interface Props {
  candidate: RankedCandidate;
  scene: Span;
  /** 방송 길이 */
  durationMs: number;
  player: Player;
  onTrim: (scene: Span) => void;
  children: ReactNode;
}

/** 고른 후보의 시작과 끝을 고친다. */
export function SceneEditor({ candidate, scene, durationMs, player, onTrim, children }: Props) {
  const { startMs, endMs } = scene;
  const isPlaced = player.state.status === 'playing' || player.state.status === 'paused';
  const isTrimmed = startMs !== candidate.startMs || endMs !== candidate.endMs;

  const markStart = () => {
    const now = player.now();
    if (now !== null) onTrim(withStart(scene, now, durationMs));
  };
  const markEnd = () => {
    const now = player.now();
    if (now === null) return;
    player.pause();
    onTrim(withEnd(scene, now, durationMs));
  };
  const drop = (next: Span, edge: Edge) => {
    onTrim(next);
    const fromEnd = Math.max(next.startMs, next.endMs - HEAR_BEFORE_END_MS);
    player.play(edge === 'start' ? next.startMs : fromEnd, next.endMs);
  };
  useShortcuts({ KeyI: markStart, KeyO: markEnd });

  return (
    <section className="editor" aria-label={t('장면 다듬기')}>
      <div className="editor-head">
        <div className="trim">
          <button type="button" onClick={() => player.play(startMs, endMs)}>
            {t('구간 재생')}
          </button>
          <button type="button" onClick={markStart} disabled={!isPlaced} title={t('단축키 I')}>
            {t('여기서 시작')}
          </button>
          <span className="number">
            {formatExactTime(startMs)} – {formatExactTime(endMs)}
            <b>{formatSceneLength(endMs - startMs)}</b>
          </span>
          <button type="button" onClick={markEnd} disabled={!isPlaced} title={t('단축키 O')}>
            {t('여기서 끝')}
          </button>
          {isTrimmed && (
            <button
              type="button"
              onClick={() => onTrim({ startMs: candidate.startMs, endMs: candidate.endMs })}
            >
              {t('처음대로')}
            </button>
          )}
        </div>
        {children}
      </div>
      <TrimBar
        candidate={candidate}
        scene={scene}
        durationMs={durationMs}
        atMs={player.state.atMs}
        onMove={(next, edge) =>
          player.show(edge === 'start' ? next.startMs : next.endMs - JUST_BEFORE_MS)
        }
        onTrim={drop}
        onPlayFrom={(atMs) => player.play(atMs)}
      />
    </section>
  );
}
