import { t } from '@/core/language';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { EditView } from '@/core/api';
import { edgesOf, placeOf, trackOf, type Track } from '@/core/board';
import type { Board, Clip, Edge, NewClip } from '@/core/edit';
import { infoOf } from '@/core/effect';
import { materialOf } from '@/core/material';
import { TRANSITIONS } from '@/core/stage';
import { formatClock, formatExactTime, formatSceneLength, formatTime } from '@/core/time';
import {
  filmstrip,
  gapAt,
  lanesOf,
  layOut,
  lengthOf,
  pixelsPerSecond,
  rulerOf,
  snap,
  spanOf,
  totalMs,
} from '@/core/timeline';
import type { Span } from '@/core/types';
import { useClock, type Clock } from '../clock';
import { useWidth } from '../use-width';
import { frameUrl } from '../video-url';
import { Wave } from './Wave';

/** 목록에서 끌어온 것 */
export interface Dragged {
  added: NewClip;
  /** 소리만 있는 파일인지 */
  isSound?: boolean;
}

const SIDE_PX = 16;
const RULER_PX = 24;
const GAP_PX = 4;
const HEIGHTS: Record<Track, number> = { texts: 24, effects: 24, over: 44, main: 66, sounds: 38 };
/** 마지막 눈금의 글자가 들어갈 자리 */
const TICK_PX = 44;
const CLICK_PX = 4;
const SNAP_PX = 8;
export const MAX_ZOOM = 400;
const EDGES: [Edge, string][] = [
  ['start', t('시작')],
  ['end', t('끝')],
];
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

interface Props {
  /** 기록한 모습 */
  board: Board;
  /** 끄는 동안의 모습 */
  shown: Board;
  /** 끝을 끌고 있는 이어진 화면. 놓을 때까지 뒤의 것을 당기지 않는다 */
  trimming: { clip: Clip; edge: Edge } | null;
  view: EditView;
  clock: Clock;
  isPlaying: boolean;
  /** 고른 것. 고르지 않았으면 재생 위치의 클립이다 */
  targets: number[];
  selected: number[];
  /** 1초의 픽셀. null이면 다 보이게 맞춘다 */
  zoom: number | null;
  onZoom: (zoom: number) => void;
  isSnapping: boolean;
  dragged: Dragged | null;
  onSelect: (ids: number[]) => void;
  onSeek: (ms: number) => void;
  /** 이어진 화면을 gap번째 앞으로 */
  onReorder: (id: number, gap: number) => void;
  /** 이어진 화면에서 빼서 얹는다 */
  onLift: (id: number, atMs: number) => void;
  /** 얹은 화면을 이어진 화면에 끼운다 */
  onSettle: (id: number, gap: number) => void;
  onMoving: (id: number, toMs: number) => void;
  onTrimming: (id: number, edge: Edge, byMs: number) => void;
  /** 끌던 것을 놓았을 때 */
  onDone: () => void;
  onDrop: (what: Dragged | FileList, to: { gap: number } | { atMs: number }) => void;
  /** 비어 있을 때 보여 줄 것 */
  children: ReactNode;
}

interface Grab {
  id: number;
  track: Track;
  x: number;
  y: number;
  place: Span;
  isDrag: boolean;
}

/** 여러 줄 타임라인. 글자, 효과, 얹은 화면, 이어진 화면, 소리 순서로 쌓는다. */
export function EditTimeline(props: Props) {
  const { board, shown, trimming, view, clock, isPlaying, targets, selected, zoom } = props;
  const rail = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [seenPx, setSeenPx] = useState(0);
  const grabbed = useRef<Grab>(null);
  /** 끄는 이어진 화면이 원래 자리에서 옮겨진 만큼 */
  const [carried, setCarried] = useState<{ id: number; dx: number; dy: number } | null>(null);
  const [gap, setGap] = useState<number | null>(null);
  const [stuckMs, setStuckMs] = useState<number | null>(null);

  const now = trimming ? board : shown;
  const lengthMs = totalMs(now.clips);
  const width = Math.max(1, useWidth(rail) - 2 * SIDE_PX);
  const laidEndMs = Math.max(
    lengthMs,
    ...[...now.over, ...now.sounds].map((c) => spanOf(c).endMs),
    ...[...now.effects, ...now.texts].map((item) => item.endMs),
  );
  const perSecond = zoom ?? pixelsPerSecond(laidEndMs, width);
  const pxPerMs = perSecond / 1_000;
  const px = (ms: number) => ms * pxPerMs;
  const trackPx = Math.max(width, Math.floor(px(laidEndMs) + width * 0.1));
  const seen: Span = {
    startMs: Math.max(0, (seenPx - width / 2) / pxPerMs),
    endMs: (seenPx + 1.5 * width) / pxPerMs,
  };

  // 줄마다 놓을 높이. 위에서부터 글자, 효과, 얹은 화면, 이어진 화면, 소리다.
  const lanes = {
    texts: lanesOf(now.texts),
    effects: lanesOf(now.effects),
    over: lanesOf(now.over.map(spanOf)),
    sounds: lanesOf(now.sounds.map(spanOf)),
  };
  const rows = (list: number[]) => Math.max(0, ...list.map((lane) => lane + 1));
  const tall = (name: Track, count: number) => count * (HEIGHTS[name] + GAP_PX);
  const effectTop = RULER_PX + GAP_PX + tall('texts', rows(lanes.texts));
  const overTop = effectTop + tall('effects', rows(lanes.effects));
  const mainTop = overTop + tall('over', rows(lanes.over));
  const soundTop = mainTop + tall('main', 1);
  const height = soundTop + tall('sounds', Math.max(1, rows(lanes.sounds))) + 8;
  const topOf = {
    texts: (lane: number) => effectTop - tall('texts', lane + 1),
    effects: (lane: number) => overTop - tall('effects', lane + 1),
    over: (lane: number) => mainTop - tall('over', lane + 1),
    sounds: (lane: number) => soundTop + tall('sounds', lane),
  };

  const msAt = ({ clientX }: { clientX: number }) =>
    (clientX - track.current!.getBoundingClientRect().left) / pxPerMs;
  const yAt = ({ clientY }: { clientY: number }) =>
    clientY - track.current!.getBoundingClientRect().top;
  const snapped = (edges: number[], id: number) =>
    props.isSnapping
      ? snap(edges, [...edgesOf(board, [id]), clock.get()], SNAP_PX / pxPerMs)
      : { byMs: 0, atMs: null };

  // 재생 위치가 보이는 데를 벗어나면 따라간다.
  const headPage = useClock(clock, (ms) => Math.floor(px(ms)));
  useEffect(() => {
    const at = rail.current!;
    if (grabbed.current) return;
    const x = headPage + SIDE_PX;
    if (x < at.scrollLeft) at.scrollLeft = Math.max(0, headPage - 40);
    else if (x > at.scrollLeft + at.clientWidth - 8) {
      at.scrollLeft = isPlaying ? x - 80 : headPage - at.clientWidth + 2 * SIDE_PX + 40;
    }
  }, [headPage, isPlaying]);

  // 확대하고 줄여도 재생 위치가 화면의 같은 곳에 있게 한다.
  const lastScale = useRef(pxPerMs);
  useEffect(() => {
    const at = rail.current!;
    const before = clock.get() * lastScale.current - at.scrollLeft;
    const isSeen = before >= 0 && before <= at.clientWidth;
    if (zoom !== null && lastScale.current !== pxPerMs && isSeen) {
      at.scrollLeft = clock.get() * pxPerMs - before;
    }
    lastScale.current = pxPerMs;
  }, [pxPerMs, zoom, clock]);

  const { onZoom } = props;
  useEffect(() => {
    const at = rail.current!;
    // 트랙패드를 오므리고 벌리면 Ctrl과 휠로 온다.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      onZoom(perSecond * Math.exp(-event.deltaY * 0.01));
    };
    at.addEventListener('wheel', wheel, { passive: false });
    return () => at.removeEventListener('wheel', wheel);
  }, [onZoom, perSecond]);

  const scrub = (event: PointerEvent) => {
    if (event.button !== 0 && event.type === 'pointerdown') return;
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!event.shiftKey && yAt(event) > RULER_PX) props.onSelect([]);
    }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const ms = Math.max(0, msAt(event));
    const { byMs } = event.shiftKey ? snapped([ms], -1) : { byMs: 0 };
    props.onSeek(Math.min(ms + byMs, lengthMs));
  };

  const grab = (id: number) => (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbed.current = {
      ...{ id, track: trackOf(board, id)!, place: placeOf(board, id)! },
      ...{ x: event.clientX, y: event.clientY, isDrag: false },
    };
  };
  const isOverMain = (event: PointerEvent) => {
    const y = yAt(event);
    return mainTop - 6 <= y && y <= soundTop + 6;
  };
  const drag = (event: PointerEvent) => {
    const from = grabbed.current;
    if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (!from.isDrag) {
      if (Math.hypot(dx, dy) <= CLICK_PX) return;
      from.isDrag = true;
      if (!selected.includes(from.id)) props.onSelect([from.id]);
    }
    if (from.track === 'main') {
      setCarried({ id: from.id, dx, dy });
      setGap(yAt(event) < mainTop - 6 ? null : gapAt(board.clips, msAt(event)));
      return;
    }
    if (from.track === 'over' && isOverMain(event)) {
      setGap(gapAt(board.clips, msAt(event)));
      return;
    }
    setGap(null);
    const { startMs, endMs } = from.place;
    const byMs = dx / pxPerMs;
    const near = snapped([startMs + byMs, endMs + byMs], from.id);
    setStuckMs(near.atMs);
    props.onMoving(from.id, startMs + byMs + near.byMs);
  };
  const release = (event: PointerEvent) => {
    const from = grabbed.current;
    grabbed.current = null;
    setCarried(null);
    setGap(null);
    setStuckMs(null);
    if (!from) return;
    const { id } = from;
    if (!from.isDrag) {
      const isMore = event.shiftKey || event.metaKey;
      if (!isMore) {
        props.onSelect([id]);
        props.onSeek(Math.min(Math.max(msAt(event), from.place.startMs), from.place.endMs));
      } else if (selected.includes(id)) props.onSelect(selected.filter((one) => one !== id));
      else props.onSelect([...selected, id]);
    } else if (from.track === 'main') {
      if (yAt(event) < mainTop - 6) {
        props.onLift(id, from.place.startMs + (event.clientX - from.x) / pxPerMs);
      } else props.onReorder(id, gapAt(board.clips, msAt(event)));
    } else if (gap !== null) props.onSettle(id, gap);
    else props.onDone();
  };

  const over = (event: DragEvent) => {
    if (!props.dragged && !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const isMain = !props.dragged?.isSound && yAt(event) >= mainTop - 6;
    setGap(isMain || board.clips.length === 0 ? gapAt(board.clips, msAt(event)) : null);
    setStuckMs(isMain ? null : Math.max(0, msAt(event)));
  };
  const leave = ({ currentTarget, relatedTarget }: DragEvent) => {
    if (currentTarget.contains(relatedTarget as Node | null)) return;
    setGap(null);
    setStuckMs(null);
  };
  const drop = (event: DragEvent) => {
    const what = props.dragged ?? event.dataTransfer.files;
    event.preventDefault();
    event.stopPropagation();
    const isMain = !props.dragged?.isSound && yAt(event) >= mainTop - 6;
    setGap(null);
    setStuckMs(null);
    const atMs = Math.max(0, msAt(event));
    props.onDrop(what, isMain ? { gap: gapAt(board.clips, atMs) } : { atMs });
  };

  const placed = layOut(now.clips);
  const bar = { view, pxPerMs, seen, onDrag: drag, onRelease: release };
  const item = (id: number) => ({
    isTarget: targets.includes(id),
    isSelected: selected.includes(id),
    onGrab: grab(id),
    onPress: () => {
      props.onSelect([id]);
      props.onSeek(placeOf(board, id)!.startMs);
    },
    trim: {
      isOnly: targets.length === 1 && targets[0] === id,
      pxPerMs,
      onTrim: (edge: Edge, byMs: number, isExact: boolean) => {
        const place = placeOf(board, id)!;
        const from = edge === 'start' ? place.startMs : place.endMs;
        const near = isExact ? { byMs: 0, atMs: null } : snapped([from + byMs], id);
        setStuckMs(near.atMs);
        props.onTrimming(id, edge, byMs + near.byMs);
      },
      onDone: () => {
        setStuckMs(null);
        props.onDone();
      },
    },
  });

  return (
    <div
      className="rail"
      ref={rail}
      onScroll={(event) => {
        // 조금 움직일 때마다 다시 그리지 않게 200픽셀씩 끊는다.
        const at = Math.floor(event.currentTarget.scrollLeft / 200) * 200;
        if (at !== seenPx) setSeenPx(at);
      }}
    >
      <div
        className="track"
        ref={track}
        style={{ width: trackPx, height }}
        onDragOver={over}
        onDragLeave={leave}
        onDrop={drop}
        onPointerDown={scrub}
        onPointerMove={scrub}
      >
        <div className="ruler" onDoubleClick={(event) => event.preventDefault()}>
          {rulerOf(
            { ...seen, endMs: Math.min(seen.endMs, (trackPx - TICK_PX) / pxPerMs) },
            pxPerMs,
          ).map((ms) => (
            <span key={ms} className="number" style={{ left: px(ms) }}>
              {formatClock(ms, ms % 1_000 !== 0)}
            </span>
          ))}
        </div>
        <ol aria-label={t('글자')}>
          {now.texts.map((block, i) => (
            <Bar
              key={block.id}
              {...item(block.id)}
              {...bar}
              kind={block.isCaption ? 'caption' : 'text'}
              place={block}
              top={topOf.texts(lanes.texts[i]!)}
              height={HEIGHTS.texts}
              label={block.text || t('글자')}
            />
          ))}
        </ol>
        <ol aria-label={t('효과')}>
          {now.effects.map((effect, i) => (
            <Bar
              key={effect.id}
              {...item(effect.id)}
              {...bar}
              kind="effect"
              place={effect}
              top={topOf.effects(lanes.effects[i]!)}
              height={HEIGHTS.effects}
              label={infoOf(effect.kind).label}
            />
          ))}
        </ol>
        <ol aria-label={t('얹은 화면')}>
          {now.over.map((clip, i) => (
            <Bar
              key={clip.id}
              {...item(clip.id)}
              {...bar}
              kind="over"
              clip={clip}
              place={spanOf(clip)}
              top={topOf.over(lanes.over[i]!)}
              height={HEIGHTS.over}
            />
          ))}
        </ol>
        {now.clips.length === 0 && (
          <div
            className="no-clips"
            style={{ top: mainTop, height: HEIGHTS.main }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {props.children}
          </div>
        )}
        <ol aria-label={t('타임라인')}>
          {placed.map(({ clip, fromMs, toMs }) => {
            const cut = trimming?.clip.id === clip.id ? trimming.clip : clip;
            const byMs = (cut.startMs - clip.startMs) / (clip.speed ?? 1);
            const startMs = fromMs + byMs;
            return (
              <Bar
                key={clip.id}
                {...item(clip.id)}
                {...bar}
                kind="main"
                clip={cut}
                headMs={clip.startMs}
                place={{ startMs, endMs: cut === clip ? toMs : startMs + lengthOf(cut) }}
                top={mainTop}
                height={HEIGHTS.main}
                carried={carried?.id === clip.id ? carried : undefined}
              />
            );
          })}
        </ol>
        {placed
          .slice(1)
          .map(
            ({ clip, fromMs }) =>
              clip.transition && (
                <i
                  key={clip.id}
                  className="joint"
                  title={t('전환: {0}', TRANSITIONS.find(([k]) => k === clip.transition!.kind)![1])}
                  style={{ left: px(fromMs), top: mainTop + HEIGHTS.main / 2 }}
                />
              ),
          )}
        <ol aria-label={t('소리')}>
          {now.sounds.map((clip, i) => (
            <Bar
              key={clip.id}
              {...item(clip.id)}
              {...bar}
              kind="sound"
              clip={clip}
              place={spanOf(clip)}
              top={topOf.sounds(lanes.sounds[i]!)}
              height={HEIGHTS.sounds}
            />
          ))}
        </ol>
        {gap !== null && (
          <i
            className="gap"
            style={{
              ...{ left: px(placed[gap]?.fromMs ?? lengthMs), top: mainTop - 4 },
              height: HEIGHTS.main + 8,
            }}
          />
        )}
        {stuckMs !== null && <i className="snap-line" style={{ left: px(stuckMs) }} />}
        <Playhead clock={clock} pxPerMs={pxPerMs} />
      </div>
    </div>
  );
}

function Playhead({ clock, pxPerMs }: { clock: Clock; pxPerMs: number }) {
  const left = useClock(clock, (ms) => Math.round(ms * pxPerMs * 2) / 2);
  return <i className="playhead" style={{ left }} />;
}

interface BarProps {
  kind: 'main' | 'over' | 'sound' | 'effect' | 'text' | 'caption';
  /** 효과나 글자면 비어 있다 */
  clip?: Clip;
  /** 끌기 전의 시작. 필름의 첫 그림을 이때로 둔다 */
  headMs?: number;
  label?: string;
  place: Span;
  top: number;
  height: number;
  view: EditView;
  pxPerMs: number;
  seen: Span;
  isTarget: boolean;
  isSelected: boolean;
  carried?: { dx: number; dy: number };
  onGrab: (event: PointerEvent) => void;
  onDrag: (event: PointerEvent) => void;
  onRelease: (event: PointerEvent) => void;
  /** 자판으로 눌렀을 때 */
  onPress: () => void;
  trim: Omit<HandleProps, 'edge' | 'name' | 'valueMs'>;
}

/** 타임라인에 놓인 것 하나 */
function Bar(props: BarProps) {
  const { kind, clip, place, view, pxPerMs, seen, isTarget, isSelected, carried, trim } = props;
  const px = (ms: number) => ms * pxPerMs;
  const material = clip && materialOf(clip, view);
  const isScene = clip?.kind === 'scene';
  const name = props.label ?? (isScene ? formatTime(clip.still ?? clip.startMs) : material!.name);
  const speed = clip?.speed ?? 1;
  // 보이는 데만 그린다. 몇 시간짜리 방송도 통째로 놓을 수 있다.
  const [fromMs, toMs] = [Math.max(place.startMs, seen.startMs), Math.min(place.endMs, seen.endMs)];
  const isSeen = clip && !material!.problem && fromMs < toMs;
  const sourceMs = (ms: number) => clip!.startMs + (ms - place.startMs) * speed;
  const shown = isSeen && { startMs: sourceMs(fromMs), endMs: sourceMs(toMs) };
  const isStill = clip?.still !== undefined;
  const isSilent = clip?.volume === 0;
  const file = clip?.kind === 'file' && view.files.find((f) => f.id === clip.fileId);
  const image = file && file.kind === 'image' ? `media://file/${file.id}` : null;
  const left = shown ? px(fromMs - place.startMs) : 0;

  const film = () => {
    if (!shown || kind === 'sound') return null;
    const slot = props.height * (16 / 9);
    if (isStill) {
      const src = image ?? frameUrl(clip!, material!)!;
      const count = Math.min(60, Math.ceil(px(toMs - fromMs) / slot));
      return Array.from({ length: count }, (_, i) => (
        <img key={i} src={src} style={{ left: left + i * slot, width: slot }} alt="" />
      ));
    }
    return filmstrip(shown, pxPerMs / speed, props.headMs ?? clip!.startMs).map((one) => (
      <img
        key={one.startMs}
        src={frameUrl({ ...clip!, startMs: one.atMs }, material!)!}
        style={{
          left: px((one.startMs - clip!.startMs) / speed),
          width: px((one.endMs - one.startMs) / speed),
        }}
        alt=""
        loading="lazy"
        draggable={false}
      />
    ));
  };

  return (
    <li
      className={`clip ${kind} ${clip?.kind ?? ''} ${material?.problem ? 'blocked' : ''}`}
      aria-current={isTarget || undefined}
      aria-selected={isSelected || undefined}
      style={{
        ...{ left: px(place.startMs), width: Math.max(4, px(place.endMs - place.startMs)) },
        ...{ top: props.top, height: props.height },
        ...(carried && { translate: `${carried.dx}px ${carried.dy}px`, zIndex: 5, opacity: 0.75 }),
      }}
      onPointerDown={props.onGrab}
      onPointerMove={props.onDrag}
      onLostPointerCapture={props.onRelease}
    >
      <button
        type="button"
        title={clip ? `${material!.name} ${name}` : name}
        // 마우스는 끄는 것과 가려야 해서 위에서 따로 듣는다. 여기는 자판으로 누른 것만 온다.
        onClick={(event) => event.detail === 0 && props.onPress()}
      >
        <span className="clip-name number">
          {clip?.kind === 'meme' && <b className="badge">{t('짤')}</b>}
          <b>{name}</b>{' '}
          {clip &&
            [formatSceneLength(lengthOf(clip)), speed !== 1 && t('{0}배', speed)]
              .filter(Boolean)
              .join(' · ')}
          {isSilent && kind !== 'sound' && t(' · 소리 끔')}
          {clip?.chat && t(' · 채팅')}
        </span>
        {clip && (
          <span className="film">
            {film()}
            {shown && !isStill && !isSilent && (
              <Wave
                clip={clip}
                material={material!}
                seen={shown}
                leftPx={left}
                widthPx={px(toMs - fromMs)}
              />
            )}
            {shown &&
              !isStill &&
              !isSilent &&
              clip.bleeps?.map(({ startMs, endMs }) => (
                <span
                  key={startMs}
                  className="bleep"
                  style={{
                    left: px((startMs - clip.startMs) / speed),
                    width: px((endMs - startMs) / speed),
                  }}
                />
              ))}
          </span>
        )}
      </button>
      {EDGES.map(([edge, title]) => (
        <Handle
          key={edge}
          {...trim}
          edge={edge}
          name={title}
          valueMs={clip ? clip[`${edge}Ms`] : place[`${edge}Ms`]}
        />
      ))}
    </li>
  );
}

interface HandleProps {
  edge: Edge;
  name: string;
  valueMs: number;
  /** 하나만 골랐을 때만 자판으로도 옮긴다 */
  isOnly: boolean;
  pxPerMs: number;
  /** 잡은 곳에서 타임라인으로 이만큼 */
  onTrim: (edge: Edge, byMs: number, isExact: boolean) => void;
  onDone: () => void;
}

function Handle({ edge, name, valueMs, isOnly, pxPerMs, onTrim, onDone }: HandleProps) {
  const fromPx = useRef<number>(null);
  const stepped = useRef(0);
  const grab = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    fromPx.current = event.clientX;
  };
  const drag = (event: PointerEvent) => {
    event.stopPropagation();
    if (fromPx.current !== null) onTrim(edge, (event.clientX - fromPx.current) / pxPerMs, false);
  };
  const release = (event: PointerEvent) => {
    event.stopPropagation();
    fromPx.current = null;
    onDone();
  };
  /** 화살표는 0.1초씩, Shift와 함께 누르면 1초씩 */
  const step = (event: KeyboardEvent) => {
    const direction = ARROWS[event.key];
    if (!direction) return;
    event.preventDefault();
    stepped.current += direction * (event.shiftKey ? 1_000 : 100);
    onTrim(edge, stepped.current, true);
  };
  const settle = () => {
    if (stepped.current === 0) return;
    stepped.current = 0;
    onDone();
  };
  return (
    <div
      {...(isOnly
        ? {
            ...{ role: 'slider', tabIndex: 0, 'aria-label': name },
            ...{ 'aria-valuenow': valueMs, 'aria-valuetext': formatExactTime(valueMs) },
          }
        : { 'aria-hidden': true })}
      className={`trim-handle ${edge}`}
      // 마우스로 잡을 때는 초점을 받지 않는다. 그래야 놓은 뒤에 화살표가 재생 위치를 옮긴다.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={grab}
      onPointerMove={drag}
      onLostPointerCapture={release}
      onKeyDown={step}
      onKeyUp={settle}
      onBlur={settle}
    />
  );
}
