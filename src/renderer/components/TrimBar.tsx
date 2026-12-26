import { t } from '@/core/language';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { isFromSpeech, isFromVoice } from '@/core/candidates';
import type { Edge } from '@/core/edit';
import { ticksIn, viewAround, withEnd, withStart } from '@/core/span';
import { formatExactTime, formatTime } from '@/core/time';
import type { Candidate, Span } from '@/core/types';

const EDGES: [Edge, string][] = [
  ['start', t('시작')],
  ['end', t('끝')],
];
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

interface Props {
  candidate: Candidate;
  scene: Span;
  /** 방송 길이 */
  durationMs: number;
  /** 재생 중인 시각 */
  atMs: number | null;
  /** 손잡이를 끄는 동안 */
  onMove: (scene: Span, edge: Edge) => void;
  /** 손잡이를 놓았을 때 */
  onTrim: (scene: Span, edge: Edge) => void;
  onPlayFrom: (atMs: number) => void;
}

/** 후보 앞뒤를 펼쳐 놓고 양쪽 손잡이로 장면의 시작과 끝을 고친다. 막대를 누르면 거기서부터 재생한다. */
export function TrimBar(props: Props) {
  const { candidate, scene, durationMs, atMs, onMove, onTrim, onPlayFrom } = props;
  const bar = useRef<HTMLDivElement>(null);
  /** 끄는 중이면 그 자리. 놓으면 비운다 */
  const [moved, setMoved] = useState<Span | null>(null);
  /** 손잡이를 잡은 곳과 손잡이가 가리키는 시각의 차이 */
  const grabbedMs = useRef(0);

  const view = viewAround(candidate, scene, durationMs);
  const shown = moved ?? scene;
  const percent = (ms: number) => `${((ms - view.startMs) / (view.endMs - view.startMs)) * 100}%`;
  const msAt = ({ clientX }: PointerEvent) => {
    const { left, width } = bar.current!.getBoundingClientRect();
    return view.startMs + ((clientX - left) / width) * (view.endMs - view.startMs);
  };

  const move = (from: Span, edge: Edge, toMs: number) => {
    const next = (edge === 'start' ? withStart : withEnd)(from, toMs, durationMs);
    setMoved(next);
    onMove(next, edge);
  };
  const drop = (edge: Edge) => {
    if (!moved) return;
    setMoved(null);
    onTrim(moved, edge);
  };
  const timeOf = (edge: Edge, span: Span) => (edge === 'start' ? span.startMs : span.endMs);

  const grab = (event: PointerEvent, edge: Edge) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbedMs.current = msAt(event) - timeOf(edge, scene);
  };
  const drag = (event: PointerEvent, edge: Edge) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    // 반대쪽을 밀어냈다가 돌아오면 반대쪽도 제자리로 오도록 처음 자리에서 다시 잰다.
    move(scene, edge, msAt(event) - grabbedMs.current);
  };
  /** 화살표는 0.1초씩, Shift와 함께 누르면 1초씩 */
  const step = (event: KeyboardEvent, edge: Edge) => {
    const direction = ARROWS[event.key];
    if (!direction) return;
    event.preventDefault();
    move(shown, edge, timeOf(edge, shown) + direction * (event.shiftKey ? 1_000 : 100));
  };

  return (
    <div className="bar" ref={bar} onPointerDown={(event) => onPlayFrom(Math.round(msAt(event)))}>
      <div className="ticks">
        {ticksIn(view).map((ms) => (
          <span key={ms} className="number" style={{ left: percent(ms) }}>
            {formatTime(ms)}
          </span>
        ))}
      </div>
      <span className="peak" style={{ left: percent(candidate.peakMs) }}>
        {peakNameOf(candidate)}
      </span>
      <div
        className="scene"
        style={{
          left: percent(shown.startMs),
          right: `calc(100% - ${percent(shown.endMs)})`,
        }}
      />
      {atMs !== null && atMs >= view.startMs && atMs <= view.endMs && (
        <div className="now" style={{ left: percent(atMs) }} />
      )}
      {EDGES.map(([edge, name]) => (
        <div
          key={edge}
          role="slider"
          tabIndex={0}
          aria-label={name}
          aria-valuemin={view.startMs}
          aria-valuemax={view.endMs}
          aria-valuenow={timeOf(edge, shown)}
          aria-valuetext={formatExactTime(timeOf(edge, shown))}
          className={`handle ${edge}`}
          style={{ left: percent(timeOf(edge, shown)) }}
          onPointerDown={(event) => grab(event, edge)}
          onPointerMove={(event) => drag(event, edge)}
          onLostPointerCapture={() => drop(edge)}
          onKeyDown={(event) => step(event, edge)}
          onKeyUp={() => drop(edge)}
          onBlur={() => drop(edge)}
        />
      ))}
    </div>
  );
}

function peakNameOf(candidate: Candidate): string {
  if (isFromSpeech(candidate)) return t('말이 시작하는 곳');
  return isFromVoice(candidate) ? t('목소리가 가장 컸던 곳') : t('채팅이 가장 몰린 곳');
}
