import { t } from '@/core/language';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { EditView } from '@/core/api';
import type { Board } from '@/core/edit';
import { heardIn } from '@/core/said';
import { scriptOf, type ScriptItem, type ScriptKind, type ScriptPart } from '@/core/script';
import { SWEAR } from '@/core/swear';
import { formatClock } from '@/core/time';
import type { Span } from '@/core/types';
import { useClock, type Clock } from '../clock';
import { useLoudnessOf } from '../loudness';
import { useSpeeches } from '../use-speeches';
import { SpeechStatus } from './SpeechStatus';

interface Props {
  view: EditView;
  board: Board;
  clock: Clock;
  isPlaying: boolean;
  onSeek: (ms: number) => void;
  /** 고른 조각을 편집본에서 잘라 낸다 */
  onCut: (parts: ScriptPart[], chosen: ReadonlySet<ScriptItem>) => void;
  /** 고른 낱말을 삐 소리로 덮거나 푼다 */
  onBleep: (parts: ScriptPart[], chosen: ReadonlySet<ScriptItem>, isOn: boolean) => void;
}

/** 대본에 적는, 말이 아닌 조각의 이름 */
const NAMES: Record<Exclude<ScriptKind, 'word'>, string> = {
  gap: '',
  silent: t('말 없는 장면'),
  waiting: t('아직 받아쓰지 않은 곳'),
  muted: t('소리를 끈 장면'),
  still: t('멈춘 화면'),
  file: t('가져온 파일'),
};
const seconds = ({ startMs, endMs }: Span) => t('{0}초', ((endMs - startMs) / 1_000).toFixed(1));
const nameOf = (item: ScriptItem) =>
  item.kind === 'word' ? item.text! : `${NAMES[item.kind]} ${seconds(item)}`.trim();
const idOf = (item: ScriptItem) => `script-${item.startMs}`;

/** 받아쓴 말을 글로 펼쳐 놓고, 글을 지워 영상을 자른다. */
export function ScriptPanel({ view, board, clock, isPlaying, onSeek, onCut, onBleep }: Props) {
  const { clips } = board;
  const { memes } = view;
  const speeches = useSpeeches(clips, view);
  const { loudAt, isReady } = useLoudnessOf(clips, view);
  const [isTidying, setTidying] = useState(false);
  const from = useMemo(() => ({ speeches, memes, loudAt }), [speeches, memes, loudAt]);
  const hasWords = Object.values(speeches).some((s) => s.words.length > 0);

  if (!clips.some((clip) => heardIn(clip, memes))) {
    return <p className="muted">{t('말이 나오는 장면을 넣으면 여기에 글로 나와요.')}</p>;
  }
  return (
    <section className="script" aria-label={t('글로 자르기')}>
      <SpeechStatus view={view} speeches={speeches} />
      {hasWords && (
        <button type="button" className="wide" onClick={() => setTidying(!isTidying)}>
          {isTidying ? t('대본으로 돌아가기') : t('말 없는 곳 줄이기')}
        </button>
      )}
      {hasWords && isTidying && <QuietList {...{ clips, from, isReady, onSeek, onCut }} />}
      {hasWords && !isTidying && (
        <ScriptText {...{ clips, from, clock, isPlaying, onSeek, onCut, onBleep }} />
      )}
    </section>
  );
}

type From = Parameters<typeof scriptOf>[1];
interface TextProps extends Pick<Props, 'clock' | 'isPlaying' | 'onSeek' | 'onCut' | 'onBleep'> {
  clips: Board['clips'];
  from: From;
}

/** 처음 누른 조각과 마지막으로 닿은 조각. 편집본이 바뀌어 그 자리에 없으면 고르지 않은 것이 된다 */
interface Choice {
  anchor: ScriptItem;
  head: ScriptItem;
}
const isSame = (a: ScriptItem, b: ScriptItem) =>
  a.startMs === b.startMs && a.kind === b.kind && a.text === b.text;

/** 한 말을 이어 적은 글. 문서처럼 끌어서 고르고 지운다. */
function ScriptText({ clips, from, clock, isPlaying, onSeek, onCut, onBleep }: TextProps) {
  const box = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const parts = useMemo(() => scriptOf({ clips }, from), [clips, from]);
  const items = useMemo(() => parts.flatMap((part) => part.items), [parts]);
  const now = useClock(clock, (ms) => items.findLast((i) => i.startMs <= ms)?.startMs ?? null);

  const isThere = (one: ScriptItem) => items.some((item) => isSame(item, one));
  const kept = choice && isThere(choice.anchor) && isThere(choice.head) ? choice : null;
  const ends = kept ? [kept.anchor.startMs, kept.head.startMs] : [];
  const [firstMs, lastMs] = [Math.min(...ends), Math.max(...ends)];
  const isChosen = ({ startMs }: ScriptItem) => firstMs <= startMs && startMs <= lastMs;
  const chosen = items.filter(isChosen);
  const words = chosen.filter((item) => item.kind === 'word');
  const isCovered = words.length > 0 && words.every((word) => word.isBleeped);
  const rough = items.filter((i) => i.kind === 'word' && !i.isBleeped && SWEAR.test(i.text!));

  const show = (item: ScriptItem | undefined) =>
    item && document.getElementById(idOf(item))?.scrollIntoView({ block: 'nearest' });
  useEffect(() => {
    if (isPlaying && now !== null) show(items.find((i) => i.startMs === now));
  }, [isPlaying, now, items]);

  const choose = (item: ScriptItem, isMore: boolean) =>
    setChoice({ anchor: isMore && kept ? kept.anchor : item, head: item });
  const cut = () => {
    if (chosen.length === 0) return;
    onCut(parts, new Set(chosen));
    setChoice(null);
    // 이어서 자판으로 고를 수 있게 한다.
    box.current?.focus();
  };

  const under = (event: PointerEvent) => {
    const id = (event.target as Element).closest('[role=option]')?.id;
    return items.find((item) => idOf(item) === id);
  };
  const press = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const item = under(event);
    if (!item) return setChoice(null);
    choose(item, event.shiftKey);
    if (!event.shiftKey) onSeek(item.startMs);
  };
  const sweep = (event: PointerEvent) => {
    const item = event.buttons === 1 && kept && under(event);
    if (item && !isSame(item, kept.head)) choose(item, true);
  };
  const type = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      // 고른 말이 없어도 클립을 통째로 빼는 단축키로 넘어가지 않게 한다.
      event.preventDefault();
      return cut();
    }
    if (event.key === 'Escape' && kept) {
      event.preventDefault();
      return setChoice(null);
    }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = items.findIndex((i) => i.startMs === (kept?.head.startMs ?? now));
    const next = items[Math.min(Math.max(at + step, 0), items.length - 1)];
    if (!next) return;
    choose(next, event.shiftKey);
    show(next);
    onSeek(next.startMs);
  };

  return (
    <>
      {rough.length > 0 && (
        <button type="button" onClick={() => onBleep(parts, new Set(rough), true)}>
          {t('거친 말 {0}곳에 삐 넣기', rough.length)}
        </button>
      )}
      <div
        ref={box}
        className="script-text"
        role="listbox"
        aria-label={t('대본')}
        aria-multiselectable
        aria-activedescendant={kept ? idOf(kept.head) : undefined}
        tabIndex={0}
        onPointerDown={press}
        onPointerOver={sweep}
        onKeyDown={type}
      >
        {parts.map((part) => (
          <div key={part.clipId} role="group" aria-label={t('{0}부터', formatClock(part.startMs))}>
            <span className="number" aria-hidden="true">
              {formatClock(part.startMs)}
            </span>
            {part.items.map((item) => (
              <Piece
                key={item.startMs}
                item={item}
                isChosen={isChosen(item)}
                isNow={item.startMs === now}
              />
            ))}
          </div>
        ))}
      </div>
      {chosen.length > 0 ? (
        <div className="script-tools">
          <span className="muted">
            {seconds({ startMs: firstMs, endMs: chosen.at(-1)!.endMs })}
          </span>
          {words.length > 0 && (
            <button type="button" onClick={() => onBleep(parts, new Set(words), !isCovered)}>
              {isCovered ? t('삐 빼기') : t('삐 넣기')}
            </button>
          )}
          <button type="button" className="primary" title={t('단축키 Delete')} onClick={cut}>
            {t('고른 말 자르기')}
          </button>
        </div>
      ) : (
        <p className="muted">{t('낱말을 누르거나 끌어서 고르고 지우면 영상에서도 잘려요.')}</p>
      )}
    </>
  );
}

const titleOf = ({ isLoud, isBleeped }: ScriptItem) =>
  isLoud ? t('말은 없지만 큰 소리가 나요') : isBleeped ? t('삐 소리로 덮었어요') : undefined;

interface PieceProps {
  item: ScriptItem;
  isChosen: boolean;
  isNow: boolean;
}

const Piece = memo(({ item, isChosen, isNow }: PieceProps) => (
  <>
    <span
      id={idOf(item)}
      role="option"
      className={item.kind === 'word' ? 'word' : 'pause'}
      aria-selected={isChosen}
      data-now={isNow || undefined}
      data-loud={item.isLoud || undefined}
      data-bleeped={item.isBleeped}
      aria-label={item.isBleeped ? t('{0}, 삐 소리로 덮음', item.text!) : undefined}
      title={titleOf(item)}
    >
      {nameOf(item)}
    </span>{' '}
  </>
));

const REST_CHOICES = [500, 1_000, 2_000];

interface QuietProps extends Pick<Props, 'onSeek' | 'onCut'> {
  clips: Board['clips'];
  from: From;
  /** 소리를 다 살폈는지 */
  isReady: boolean;
}

/** 말 없이 쉬는 곳을 늘어놓고, 고른 곳을 한 번에 줄인다. */
function QuietList({ clips, from, isReady, onSeek, onCut }: QuietProps) {
  const [restMs, setRest] = useState(1_000);
  /** 처음에 골라 둔 것과 다르게 고른 곳. 시작하는 때로 적는다 */
  const [turned, setTurned] = useState<{ clips: Board['clips']; map: Record<number, boolean> }>();
  const parts = useMemo(() => scriptOf({ clips }, from, restMs), [clips, from, restMs]);
  const gaps = parts.flatMap((part) => part.items.filter((item) => item.kind === 'gap'));
  const map = turned?.clips === clips ? turned.map : {};
  const isChosen = ({ startMs, isLoud }: ScriptItem) => map[startMs] ?? !isLoud;
  const chosen = gaps.filter(isChosen);
  const totalMs = chosen.reduce((sum, { startMs, endMs }) => sum + endMs - startMs, 0);
  const turn = (list: ScriptItem[], to: boolean) =>
    setTurned({ clips, map: { ...map, ...Object.fromEntries(list.map((i) => [i.startMs, to])) } });

  return (
    <>
      <div className="chips" role="group" aria-label={t('얼마나 쉬면 줄일지')}>
        {REST_CHOICES.map((ms) => (
          <button
            key={ms}
            type="button"
            className="chip"
            aria-pressed={restMs === ms}
            onClick={() => setRest(ms)}
          >
            {t('{0}초 넘게', ms / 1_000)}
          </button>
        ))}
      </div>
      {!isReady && <p className="muted">{t('쉬는 동안 소리가 나는지 살피는 중이에요.')}</p>}
      {isReady && gaps.length === 0 && <p className="muted">{t('그만큼 쉬는 곳이 없어요.')}</p>}
      {isReady && gaps.length > 0 && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={chosen.length === gaps.length}
              onChange={(event) => turn(gaps, event.target.checked)}
            />
            {t('모두 고르기')}
          </label>
          <ul aria-label={t('말 없는 곳')}>
            {gaps.map((gap) => (
              <li key={gap.startMs}>
                <input
                  type="checkbox"
                  aria-label={t('{0}부터 {1}', formatClock(gap.startMs, true), seconds(gap))}
                  checked={isChosen(gap)}
                  onChange={(event) => turn([gap], event.target.checked)}
                />
                <button type="button" className="number" onClick={() => onSeek(gap.startMs)}>
                  {formatClock(gap.startMs, true)}
                </button>
                <span>{seconds(gap)}</span>
                {gap.isLoud && <span className="tag">{t('소리 있음')}</span>}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary wide"
            disabled={chosen.length === 0}
            onClick={() => onCut(parts, new Set(chosen))}
          >
            {t('{0}곳 줄이기 ({1}초)', chosen.length, (totalMs / 1_000).toFixed(1))}
          </button>
          <p className="muted">{t('웃음이나 큰 소리가 나는 곳은 처음에 빼 두었어요.')}</p>
        </>
      )}
    </>
  );
}
