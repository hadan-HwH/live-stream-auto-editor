import { t } from '@/core/language';
import { formatTime } from '@/core/time';
import { PROBLEMS } from '../problems';
import type { Finding } from '../use-find';

/** 채팅을 받는 모습과, 받지 못한 이유 */
export function FindStatus({ running, progress, problem, stop }: Finding) {
  if (running) {
    const { title, untilMs, durationMs } = progress ?? { title: '', untilMs: 0, durationMs: 0 };
    return (
      <div className="progress">
        <div className="progress-text">
          <span>
            {progress ? t('채팅을 받고 있어요 · {0}', title) : t('방송 정보를 읽고 있어요')}
          </span>
          <button type="button" onClick={stop}>
            {t('멈추기')}
          </button>
        </div>
        <progress max={durationMs || 1} value={untilMs} aria-label={t('채팅 받기')} />
        {progress && (
          <span className="muted number">
            {formatTime(untilMs)} / {formatTime(durationMs)}
          </span>
        )}
      </div>
    );
  }
  if (!problem || problem === 'stopped') return null;
  return (
    <p className="problem" role="alert">
      {PROBLEMS[problem]}
    </p>
  );
}
