import { t } from '@/core/language';
import { useState, type FormEvent } from 'react';
import { formatExactTime, parseTime } from '@/core/time';

interface Props {
  /** 지금 보이는 장면의 방송 시각. 아직 맞추기 전이라 틀릴 수 있다 */
  shownMs: number;
  onAlign: (replayMs: number) => void;
  onClose: () => void;
}

/** 파일이 방송과 다른 때 시작했으면, 보이는 장면의 방송 시각을 적어 맞춘다. */
export function AlignForm({ shownMs, onAlign, onClose }: Props) {
  const [text, setText] = useState(() => formatExactTime(shownMs));
  const [wrong, setWrong] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const replayMs = parseTime(text);
    if (replayMs === null) setWrong(true);
    else onAlign(replayMs);
  };
  return (
    <form className="align" onSubmit={submit}>
      {wrong ? (
        <span className="problem" role="alert">
          {t('시:분:초로 적어 주세요. 예: 1:23:45')}
        </span>
      ) : (
        <span>{t('지금 보이는 장면은 방송의')}</span>
      )}
      <input
        aria-label={t('지금 보이는 장면의 방송 시각')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
        autoFocus
      />
      <button type="submit">{t('맞추기')}</button>
      <button type="button" onClick={onClose}>
        {t('그만두기')}
      </button>
    </form>
  );
}
