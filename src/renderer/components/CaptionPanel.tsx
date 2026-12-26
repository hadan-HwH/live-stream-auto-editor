import { t } from '@/core/language';
import { useState } from 'react';
import type { EditView } from '@/core/api';
import { captionsFor } from '@/core/captions';
import type { Board } from '@/core/edit';
import { heardIn } from '@/core/said';
import type { NewText } from '@/core/text';
import { formatClock } from '@/core/time';
import { useClock, type Clock } from '../clock';
import { useSpeeches } from '../use-speeches';
import { SpeechStatus } from './SpeechStatus';

interface Props {
  view: EditView;
  board: Board;
  clock: Clock;
  onMake: (captions: NewText[]) => void;
  onEdit: (id: number, text: string) => void;
  onEdited: () => void;
  onPick: (id: number) => void;
}

/** 받아쓴 말로 자막을 만들고, 목록에서 고친다. */
export function CaptionPanel({ view, board, clock, onMake, onEdit, onEdited, onPick }: Props) {
  const speeches = useSpeeches(board.clips, view);
  const [isEmpty, setEmpty] = useState(false);
  const isHeard = board.clips.some((clip) => heardIn(clip, view.memes));

  const captions = board.texts.filter((t) => t.isCaption).toSorted((a, b) => a.startMs - b.startMs);
  const now = useClock(
    clock,
    (ms) => captions.find((t) => t.startMs <= ms && ms < t.endMs)?.id ?? null,
  );
  const hasWords = Object.values(speeches).some((s) => s.words.length > 0);
  const make = () => {
    const made = captionsFor(board, (id) => speeches[id]?.words ?? [], view.memes);
    setEmpty(made.length === 0);
    if (made.length > 0) onMake(made);
  };

  return (
    <section className="captions" aria-label={t('자막')}>
      <button type="button" className="primary wide" disabled={!hasWords} onClick={make}>
        {captions.length > 0 ? t('말로 자막 다시 만들기') : t('말로 자막 만들기')}
      </button>
      {captions.length > 0 && (
        <p className="muted">{t('다시 만들면 고친 자막이 지워져요. 되돌리기로 살릴 수 있어요.')}</p>
      )}
      {!isHeard && <p className="muted">{t('말이 나오는 장면을 먼저 넣어 주세요.')}</p>}
      <SpeechStatus view={view} speeches={speeches} />
      {isEmpty && (
        <p className="problem" role="alert">
          {t('넣은 장면에서 받아쓴 말을 찾지 못했어요.')}
        </p>
      )}
      <ol aria-label={t('자막 목록')}>
        {captions.map((block) => (
          <li key={block.id} aria-current={block.id === now || undefined}>
            <button type="button" className="number" onClick={() => onPick(block.id)}>
              {formatClock(block.startMs, true)}
            </button>
            <input
              aria-label={t('{0} 자막', formatClock(block.startMs, true))}
              value={block.text}
              onFocus={() => onPick(block.id)}
              onChange={(event) => onEdit(block.id, event.target.value)}
              onBlur={onEdited}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
              spellCheck={false}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
