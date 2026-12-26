import { t } from '@/core/language';
import { memo, useEffect, useMemo, useState } from 'react';
import { formatTime } from '@/core/time';
import {
  findSpeech,
  indexLines,
  MAX_FOUND,
  toText,
  type FoundLine,
  type Line,
  type TranscriptProgress,
} from '@/core/transcript';
import type { SpeechAction, SpeechNotice } from '../speech-notice';
import { useLatest } from '../use-latest';
import { NoticeBar } from './NoticeBar';

/** 한글은 한 글자를 다 치기 전에 다른 글자로 보인다. 입력이 이만큼 멈추면 찾는다 */
const TYPING_MS = 200;

interface Props {
  /** 방송에서 한 말. 시각은 방송의 시각이다 */
  lines: Line[];
  notice: SpeechNotice | undefined;
  /** 얼마나 받아썼는지. 연결한 파일이 없으면 비어 있다 */
  progress: TranscriptProgress | undefined;
  isRunning: boolean;
  onAction: (action: SpeechAction) => void;
  onPlay: (atMs: number) => void;
  onMakeScene: (atMs: number) => void;
}

/** 방송인이 한 말을 시각과 함께 늘어놓고, 말로 장면을 찾는다. */
export function SpeechPanel(props: Props) {
  const { lines, notice, progress, isRunning, onAction } = props;
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  /** 막 복사한 줄 수 */
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    const wait = setTimeout(() => setQuery(typed.trim()), TYPING_MS);
    return () => clearTimeout(wait);
  }, [typed]);
  const index = useMemo(() => indexLines(lines), [lines]);
  const found = useMemo(() => findSpeech(index, query), [index, query]);
  const onPlay = useLatest(props.onPlay);
  const onMakeScene = useLatest(props.onMakeScene);

  const copy = async () => {
    await window.lorecut.copyText(toText(lines));
    setCopied(lines.length);
  };

  return (
    <>
      {lines.length > 0 && (
        <div className="speech-head">
          <input
            type="search"
            aria-label={t('말로 찾기')}
            placeholder={t('방송에서 한 말로 찾기')}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setCopied(null);
            }}
          />
          <button type="button" onClick={() => void copy()}>
            {t('받아쓴 글 복사')}
          </button>
          <p className="muted" role="status">
            {copied !== null
              ? t('{0}줄을 복사했어요. 쓰던 AI에 붙여 넣어 물어볼 수 있어요.', count(copied))
              : found && describe(query, found.count, progress)}
          </p>
        </div>
      )}
      <NoticeBar {...{ notice, progress, isRunning, onAction }} />
      {/* 새로 찾을 때마다 맨 위부터 보이도록 목록을 새로 만든다. */}
      <LineList key={query} {...{ lines, found: found?.rows, onPlay, onMakeScene }} />
    </>
  );
}

const count = (n: number) => n.toLocaleString('ko-KR');

/** 몇 곳을 찾았는지. 아직 다 받아쓰지 않았으면, 없는 말인지 모르는 것이라고 알린다. */
function describe(query: string, places: number, progress: TranscriptProgress | undefined): string {
  if (places > MAX_FOUND)
    return t('‘{0}’ {1}곳 가운데 앞의 {2}곳', query, count(places), MAX_FOUND);
  if (places > 0) return t('‘{0}’ {1}곳', query, places);
  if (progress && !progress.isDone) {
    return t('{0}까지는 없어요. 그 뒤는 아직 받아쓰지 않았어요.', formatTime(progress.untilMs));
  }
  return t('‘{0}’라고 한 곳이 없어요. 이름과 게임 용어는 다르게 적혔을 수 있어요.', query);
}

interface ListProps extends Pick<Props, 'lines' | 'onPlay' | 'onMakeScene'> {
  /** 찾은 줄. 찾는 말이 없으면 비어 있고, 모든 줄을 보여준다 */
  found: FoundLine[] | undefined;
}

// 재생하는 동안 찾기 화면은 1초에 네 번씩 다시 그린다. 그때마다 수천 줄을 다시 그리지 않도록 기억해 둔다.
const LineList = memo(function LineList({ lines, found, onPlay, onMakeScene }: ListProps) {
  const rows: { line: number; parts?: FoundLine['parts'] }[] =
    found ?? lines.map((_, line) => ({ line }));
  return (
    <ol aria-label={t('방송에서 한 말')}>
      {rows.map(({ line, parts }) => {
        const { startMs, text } = lines[line]!;
        return <LineRow key={line} {...{ startMs, text, parts, onPlay, onMakeScene }} />;
      })}
    </ol>
  );
});

interface RowProps extends Pick<Props, 'onPlay' | 'onMakeScene'>, Pick<Line, 'startMs' | 'text'> {
  /** 찾은 말을 가려낸 글 */
  parts?: FoundLine['parts'];
}

const LineRow = memo(function LineRow(props: RowProps) {
  const { startMs, text, parts, onPlay, onMakeScene } = props;
  const time = formatTime(startMs);
  return (
    <li>
      <button type="button" className="line" onClick={() => onPlay(startMs)}>
        <span className="number">{time}</span>
        <span>
          {parts
            ? parts.map((part, i) => (part.isMatch ? <mark key={i}>{part.text}</mark> : part.text))
            : text}
        </span>
      </button>
      <button
        type="button"
        className="chip"
        aria-label={t('{0} 장면 만들기', time)}
        onClick={() => onMakeScene(startMs)}
      >
        {t('장면 만들기')}
      </button>
    </li>
  );
});
