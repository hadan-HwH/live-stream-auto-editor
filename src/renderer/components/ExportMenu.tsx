import { t } from '@/core/language';
import { useEffect, useRef, useState } from 'react';
import type { MakeChoice } from '@/core/api';
import { sizeOf } from '@/core/stage';
import type { Canvas } from '@/core/edit';
import { formatClock } from '@/core/time';
import { Choices } from './Slider';

interface Props {
  canvas: Canvas;
  lengthMs: number;
  hasTexts: boolean;
  onMake: (choice: MakeChoice) => void;
  onSaveCaptions: () => void;
  onSavePicture: () => void;
  onClose: () => void;
}

let last: MakeChoice = { shortSide: 1_080, fps: 60, quality: 'normal' };

/** 어떤 모양으로 뽑을지 고르는 창 */
export function ExportMenu({ canvas, lengthMs, hasTexts, ...on }: Props) {
  const { onMake, onSaveCaptions, onSavePicture, onClose } = on;
  const [choice, setChoice] = useState(last);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  const change = (patch: Partial<MakeChoice>) => {
    last = { ...choice, ...patch };
    setChoice(last);
  };
  const { width, height } = sizeOf(canvas, choice.shortSide);
  return (
    <dialog
      ref={dialog}
      className="export"
      aria-label={t('내보내기')}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div>
        <h2>{t('내보내기')}</h2>
        <span className="muted">{t('해상도')}</span>
        <Choices
          label={t('해상도')}
          options={[
            [720, '720p'],
            [1_080, '1080p'],
            [1_440, '2K'],
            [2_160, '4K'],
          ]}
          value={choice.shortSide}
          onChoose={(shortSide) => change({ shortSide })}
        />
        <span className="muted">{t('1초에 보여 줄 장면')}</span>
        <Choices
          label={t('1초에 보여 줄 장면')}
          options={[
            [30, t('30장')],
            [60, t('60장')],
          ]}
          value={choice.fps}
          onChoose={(fps) => change({ fps })}
        />
        <span className="muted">{t('화질')}</span>
        <Choices
          label={t('화질')}
          options={[
            ['small', t('파일 작게')],
            ['normal', t('보통')],
            ['high', t('높음')],
          ]}
          value={choice.quality}
          onChoose={(quality) => change({ quality })}
        />
        <p className="number muted">
          {width}×{height} · {formatClock(lengthMs, true)} · MP4
        </p>
        <button type="button" className="primary wide" onClick={() => onMake(choice)}>
          {t('MP4로 뽑기')}
        </button>
        <div className="also">
          <button type="button" disabled={!hasTexts} onClick={onSaveCaptions}>
            {t('자막 파일(SRT) 저장')}
          </button>
          <button type="button" onClick={onSavePicture}>
            {t('지금 화면을 그림으로 저장')}
          </button>
        </div>
        <button type="button" className="wide" onClick={onClose}>
          {t('닫기')}
        </button>
      </div>
    </dialog>
  );
}
