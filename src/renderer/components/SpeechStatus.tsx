import { t } from '@/core/language';
import type { EditView } from '@/core/api';
import type { SpeechOf } from '../use-speeches';

/** 아직 다 받아쓰지 않은 방송을 알려주고, 멈춰 있으면 받아쓰게 한다. */
export const SpeechStatus = ({ view, speeches }: { view: EditView; speeches: SpeechOf }) => (
  <>
    {Object.entries(speeches)
      .filter(([, { percent }]) => percent < 100)
      .map(([id, { isRunning, percent }]) => {
        const title = view.broadcasts.find((b) => b.id === Number(id))?.title;
        const name = title ? `‘${title}’` : t('방송');
        return (
          <p key={id} className="muted">
            {isRunning
              ? t('{0}의 말을 받아쓰는 중이에요({1}%).', name, percent)
              : t('{0}의 말을 {1}%만 받아썼어요.', name, percent)}{' '}
            {!isRunning && (
              <button
                type="button"
                className="chip"
                onClick={() => void window.lorecut.startTranscript(Number(id))}
              >
                {t('받아쓰기 시작')}
              </button>
            )}
          </p>
        );
      })}
  </>
);
