import { t } from '@/core/language';
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import type { BroadcastView } from '@/core/api';
import { chatReasons } from '@/core/candidates';
import { highestPerColumn } from '@/core/graph';
import type { Row } from '@/core/people';
import { REACTIONS } from '@/core/reactions';
import { formatTime } from '@/core/time';
import type { RankedCandidate } from '../screens/FindScreen';
import { useWidth } from '../use-width';

const LEFT = 92;
const RIGHT = 20;
const TOP = 20;
const GAP = 8;
const AXIS = 20;
/** 위에서부터 그리는 줄. 채팅 전체를 가장 먼저 보게 더 높게 그린다 */
const LINES: { row: Row; name: string; height: number }[] = [
  { row: 'all', name: t('채팅 전체'), height: 36 },
  ...REACTIONS.map(({ kind, label, meaning }) => ({
    row: kind,
    name: [meaning, label].filter(Boolean).join(' '),
    height: 20,
  })),
];
const BOTTOM = LINES.reduce((bottom, { height }) => bottom + height + GAP, TOP);
const HEIGHT = BOTTOM + AXIS;
const HOUR = 3_600_000;
/** 그래프를 접어 둔 것을 기억하는 이름 */
const FOLDED = 'timeline-folded';
/** 이만큼 가까이 가리키면 그 후보를 가리킨 것으로 본다 */
const NEAR_PX = 12;

interface Props {
  view: BroadcastView;
  candidates: RankedCandidate[];
  selected: number | null;
  /** 재생 중인 시각 */
  atMs: number | null;
  onPlay: (candidate: RankedCandidate) => void;
  onPlayFrom: (atMs: number) => void;
}

/** 방송 시간을 따라 몇 명이 채팅을 쳤고 반응마다 몇 명이 반응했는지 보여준다. 누르면 그 시각부터 재생한다. */
export function ReactionTimeline(props: Props) {
  const { view, candidates, selected, atMs, onPlay, onPlayFrom } = props;
  const { graph, emoteOnly, broadcast } = view;
  const { durationMs, chatUntilMs } = broadcast;
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [pointed, setPointed] = useState<{ ms: number; candidate?: RankedCandidate } | null>(null);
  const [isFolded, setFolded] = useState(() => localStorage.getItem(FOLDED) === 'yes');
  const fold = (yes: boolean) => {
    setFolded(yes);
    localStorage.setItem(FOLDED, yes ? 'yes' : 'no');
  };

  const plot = Math.max(1, Math.floor(width - LEFT - RIGHT));
  const x = (ms: number) => LEFT + (ms / durationMs) * plot;
  const rows = useMemo(() => {
    const columns = Math.max(1, Math.round((chatUntilMs / durationMs) * plot));
    let base = TOP - GAP;
    return LINES.map(({ row, name, height }) => {
      const bottom = (base += height + GAP);
      const highest = Math.max(0, ...graph.people[row]);
      const y = (people: number) => bottom - (people / (highest || 1)) * (height - 4);
      const steps = highestPerColumn(graph.people[row], columns);
      const line = steps.map((people, px) => `L${LEFT + px},${y(people).toFixed(1)}`).join('');
      const area = `M${LEFT},${bottom}${line}L${LEFT + columns},${bottom}Z`;
      const yAt = (ms: number) => y(graph.people[row][Math.floor(ms / graph.stepMs)] ?? 0);
      return { row, name, base: bottom, highest, yAt, area };
    });
  }, [graph, chatUntilMs, durationMs, plot]);

  const pointAt = (event: MouseEvent) => {
    const px = event.clientX - box.current!.getBoundingClientRect().left;
    if (px < LEFT || px > LEFT + plot) return null;
    const near = candidates
      .map((candidate) => ({ candidate, gap: Math.abs(x(candidate.peakMs) - px) }))
      .filter(({ gap }) => gap <= NEAR_PX)
      .sort((a, b) => a.gap - b.gap)[0]?.candidate;
    return near
      ? { ms: near.peakMs, candidate: near }
      : { ms: Math.round(((px - LEFT) / plot) * durationMs) };
  };
  const press = (event: MouseEvent) => {
    const at = pointAt(event);
    if (at?.candidate) onPlay(at.candidate);
    else if (at) onPlayFrom(at.ms);
  };
  const hourGap = plot / (durationMs / HOUR) < 48 ? 2 : 1;
  const hours = Array.from(
    { length: Math.floor(durationMs / HOUR / hourGap) + 1 },
    (_, i) => i * hourGap,
  );

  return (
    <section className="timeline" aria-label={t('채팅 반응')}>
      <div className="timeline-head">
        <h2>{t('채팅 반응')}</h2>
        <ul className="legend muted" hidden={isFolded}>
          <li>
            <i className="people" />
            {t('20초 동안 채팅을 친 사람 수')}
          </li>
          <li>
            <i className="unseen" />
            {t('후보')}
          </li>
          <li>
            <i className="picked" />
            {t('고른 후보')}
          </li>
          <li>
            <i className="dropped" />
            {t('버린 후보')}
          </li>
        </ul>
        <span className="muted hint" hidden={isFolded}>
          {t('누르면 그 시각부터 재생돼요. 줄마다 높이 기준이 달라요.')}
        </span>
        <button type="button" className="chip" onClick={() => fold(!isFolded)}>
          {isFolded ? t('펼치기') : t('접기')}
        </button>
      </div>
      <div className="plot" ref={box} hidden={isFolded}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={t('방송 시간에 따른 채팅 반응. 같은 후보가 목록에도 있어요.')}
          style={{ cursor: pointed?.candidate ? 'pointer' : 'crosshair' }}
          onMouseMove={(event) => setPointed(pointAt(event))}
          onMouseLeave={() => setPointed(null)}
          onClick={press}
        >
          {hours.map((hour) => (
            <g key={hour}>
              <line className="grid" x1={x(hour * HOUR)} x2={x(hour * HOUR)} y1={TOP} y2={BOTTOM} />
              <text x={x(hour * HOUR)} y={HEIGHT - 5} textAnchor={hour ? 'middle' : 'start'}>
                {hour ? t('{0}시간', hour) : t('시작')}
              </text>
            </g>
          ))}
          {emoteOnly.map(({ startMs, endMs }) => (
            <Band
              key={startMs}
              from={x(startMs)}
              to={x(endMs)}
              label={t('이모티콘만 올라온 시간')}
            />
          ))}
          {chatUntilMs < durationMs && (
            <Band from={x(chatUntilMs)} to={x(durationMs)} label={t('채팅을 못 받은 시간')} />
          )}
          {rows.map(({ row, name, base, highest, yAt, area }) => (
            <g key={row}>
              <path className="people" d={area} />
              <line className="base" x1={LEFT} x2={LEFT + plot} y1={base} y2={base} />
              <text className="name" x={0} y={base - 13}>
                {name}
              </text>
              <text x={0} y={base}>
                {t('최대 {0}명', highest)}
              </text>
              {candidates.flatMap((candidate) =>
                marksOn(row, candidate).map((ms) => (
                  <g key={candidate.peakMs} className={`mark ${candidate.verdict}`}>
                    <line x1={x(ms)} x2={x(ms)} y1={base} y2={yAt(ms)} />
                    <circle cx={x(ms)} cy={yAt(ms)} r={candidate.peakMs === selected ? 6 : 4} />
                  </g>
                )),
              )}
            </g>
          ))}
          {atMs !== null && (
            <g className="playhead">
              <line x1={x(atMs)} x2={x(atMs)} y1={TOP - 4} y2={BOTTOM} />
              <path d={`M${x(atMs) - 5},${TOP - 10}h10l-5,7z`} />
            </g>
          )}
          {pointed && (
            <line className="cross" x1={x(pointed.ms)} x2={x(pointed.ms)} y1={TOP} y2={BOTTOM} />
          )}
        </svg>
        {pointed && <Tip {...pointed} view={view} left={x(pointed.ms)} width={width} />}
      </div>
    </section>
  );
}

/** 그 줄에서 후보를 표시할 시각. 채팅 전체에는 채팅으로 뽑은 후보를 모두 표시한다. */
function marksOn(row: Row, candidate: RankedCandidate): number[] {
  const reasons = chatReasons(candidate);
  if (row === 'all') return reasons.length > 0 ? [candidate.peakMs] : [];
  return reasons.flatMap((r) => (r.reaction === row ? r.atMs : []));
}

function Band({ from, to, label }: { from: number; to: number; label: string }) {
  const fits = to - from > 130;
  return (
    <g>
      <rect className="band" x={from} y={TOP} width={to - from} height={BOTTOM - TOP} />
      {fits && (
        <text x={(from + to) / 2} y={TOP - 7} textAnchor="middle">
          {label}
        </text>
      )}
    </g>
  );
}

interface TipProps {
  ms: number;
  candidate?: RankedCandidate;
  view: BroadcastView;
  left: number;
  width: number;
}
const TIP_WIDTH = 148;

function Tip({ ms, candidate, view: { graph }, left, width }: TipProps) {
  const step = Math.floor(ms / graph.stepMs);
  const flip = left + TIP_WIDTH + 24 > width;
  return (
    <div
      className="tip"
      style={{ left: flip ? left - TIP_WIDTH - 12 : left + 12, width: TIP_WIDTH }}
    >
      <b className="number">
        {formatTime(step * graph.stepMs)}
        {candidate && t(' · 후보 {0}', candidate.rank)}
      </b>
      <TipRow name={t('채팅 전체')} people={graph.people.all[step]} />
      {REACTIONS.map(({ kind, label }) => (
        <TipRow key={kind} name={label} people={graph.people[kind][step]} />
      ))}
      {candidate &&
        chatReasons(candidate).map(
          ({ word, people }) => word && <TipRow key={word} name={`‘${word}’`} people={people} />,
        )}
    </div>
  );
}

const TipRow = ({ name, people = 0 }: { name: string; people?: number }) => (
  <span>
    <span className="muted">{name}</span>
    <b className="number">{t('{0}명', people)}</b>
  </span>
);
