import { t } from '@/core/language';
import { formatTime } from '@/core/time';
import type { TranscriptProgress } from '@/core/transcript';
import type { SpeechAction, SpeechNotice } from '../speech-notice';

interface Props {
  notice: SpeechNotice | undefined;
  /** 얼마나 받아썼는지. 연결한 파일이 없으면 비어 있다 */
  progress: TranscriptProgress | undefined;
  isRunning: boolean;
  onAction: (action: SpeechAction) => void;
}

/** 받아쓰기가 지금 어떤지와 할 수 있는 일. 말 탭과 목소리 탭이 같이 쓴다. */
export function NoticeBar({ notice, progress, isRunning, onAction }: Props) {
  if (!notice) return null;
  const { text, button } = notice;
  return (
    <div className="speech-notice">
      <p>
        {text}{' '}
        {isRunning && progress && (
          <span className="muted number">
            {formatTime(progress.untilMs)} / {formatTime(progress.endMs)}
          </span>
        )}
      </p>
      {button && (
        <button type="button" onClick={() => onAction(button.action)}>
          {button.label}
        </button>
      )}
      {isRunning && (
        <progress max={100} value={progress?.percent ?? 0} aria-label={t('받아쓰기')} />
      )}
    </div>
  );
}
