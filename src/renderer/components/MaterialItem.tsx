import { t } from '@/core/language';
import type { ReactNode } from 'react';
import type { EditView } from '@/core/api';
import { fileClip, memeClip, type MediaFile, type NewClip } from '@/core/edit';
import { materialOf } from '@/core/material';
import { isFileMeme, type ShelvedMeme } from '@/core/meme';
import { formatSceneLength } from '@/core/time';
import { lengthOf } from '@/core/timeline';
import { fileUrl, frameUrl } from '../video-url';
import type { Dragged } from './EditTimeline';
import { Frame } from './Frame';
import { Icon } from './Icon';

/** 편집본에 넣는 방법 */
export interface Put {
  view: EditView;
  /** 보고 있는 클립 뒤에 넣는다 */
  onAdd: (clip: NewClip) => void;
  /** 재생 위치에 얹거나, 소리면 깐다 */
  onLay: (clip: NewClip, isSound: boolean) => void;
  onDrag: (dragged: Dragged | null) => void;
}

/** 짤을 넣을 때 쓰는 것 */
export const memeItem = (meme: ShelvedMeme) => ({
  ...(isFileMeme(meme)
    ? { clip: fileClip(meme.media), file: meme.media }
    : { clip: memeClip(meme) }),
  name: `‘${meme.name}’`,
  title: meme.name,
});

interface ItemProps extends Put {
  clip: NewClip;
  file?: MediaFile;
  /** 넣기 버튼을 읽어 줄 때 쓰는 이름 */
  name: string;
  title: ReactNode;
  detail: string;
  /** 짤에서 방송인이 한 말 */
  more?: ReactNode;
  /** 추천한 까닭. 아래에 한 줄로 길게 적는다 */
  why?: string;
  isUsed: boolean;
  onRemove?: () => void;
  /** 빼는 버튼이 무엇을 하는지 */
  removing?: { label: string; title: string };
}

const FROM_LIST = {
  label: t('목록에서 빼기'),
  title: t('목록에서만 빼요. 파일은 그대로 있어요'),
};

/** 편집본에 넣을 것 하나. 끌거나 버튼을 눌러 넣는다. */
export function Item({ removing = FROM_LIST, ...props }: ItemProps) {
  const { view, clip, file, name, title, detail, more, why, isUsed, ...on } = props;
  const material = materialOf(clip, view);
  const isLost = material.problem === 'lost';
  const isSound = file?.kind === 'sound';
  const isImage = file?.kind === 'image';
  const length = !isImage && formatSceneLength(lengthOf(clip));
  return (
    <li
      draggable={!isLost}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'copy';
        on.onDrag({ added: clip, isSound });
      }}
      onDragEnd={() => on.onDrag(null)}
    >
      {isSound ? (
        <span className="frame sound">
          <Icon name="audio" />
        </span>
      ) : (
        <Frame url={isImage && !isLost ? fileUrl(file.id) : frameUrl(clip, material)} />
      )}
      <div className="item-text">
        <b>{title}</b>
        <span className="muted">
          {isLost ? t('파일이 그 자리에 없어요') : [length, detail].filter(Boolean).join(' · ')}
        </span>
        {more}
        {isUsed && <span className="saved">{t('넣음')}</span>}
      </div>
      <div className="item-buttons">
        {!isSound && (
          <button
            type="button"
            className="chip"
            aria-label={t('{0} 넣기', name)}
            disabled={isLost}
            onClick={() => on.onAdd(clip)}
          >
            {t('넣기')}
          </button>
        )}
        <button
          type="button"
          className="chip"
          aria-label={isSound ? t('{0} 깔기', name) : t('{0} 얹기', name)}
          title={isSound ? t('재생 위치에 소리를 깔아요') : t('재생 위치에 다른 화면 위로 얹어요')}
          disabled={isLost}
          onClick={() => on.onLay(clip, isSound)}
        >
          {isSound ? t('깔기') : t('얹기')}
        </button>
        {on.onRemove && !isUsed && (
          <button
            type="button"
            className="chip"
            aria-label={`${name} ${removing.label}`}
            title={removing.title}
            onClick={on.onRemove}
          >
            ×
          </button>
        )}
      </div>
      {why && <p className="why">{why}</p>}
    </li>
  );
}
