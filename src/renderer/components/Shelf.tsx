import { t } from '@/core/language';
import { useState, type DragEvent } from 'react';
import { shelfName, type FileMeme, type Shelf as ShelfOf } from '@/core/meme';
import type { MemeEntry } from '@/core/meme-dictionary';
import { ShelfCard } from './ShelfCard';

type Place = Pick<FileMeme, 'channel' | 'entry'>;

interface Props {
  shelf: ShelfOf;
  query: string;
  onTag: (tag: string) => void;
  onChanged: () => Promise<void>;
  /** 파일을 넣는다. paths가 없으면 고르는 창을 연다 */
  onPut: (place: Place, paths?: string[]) => void;
  /** 아직 파일을 넣지 않은 밈 사전의 밈. 공용 밈 칸에만 있다 */
  entries: MemeEntry[];
}

/** 보관함의 한 칸. 한 방송인의 짤이거나 공용 밈이다. */
export function Shelf({ shelf, query, onTag, onChanged, onPut, entries }: Props) {
  const { channel, memes } = shelf;
  const [isOver, setOver] = useState(false);
  const name = shelfName(channel);
  const use =
    channel === null
      ? t('누구의 방송에서나 추천에 나와요')
      : t('{0}의 방송을 편집할 때만 추천에 나와요', channel);

  const isFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const drop = (event: DragEvent) => {
    if (!isFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    const files = [...event.dataTransfer.files];
    onPut(
      { channel },
      files.map((file) => window.lorecut.pathOf(file)),
    );
  };
  return (
    <section
      className={`shelf${isOver ? ' over' : ''}`}
      aria-label={name}
      onDragOver={(event) => {
        if (!isFiles(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)
      }
      onDrop={drop}
    >
      <div className="shelf-head">
        <i className={channel === null ? 'common' : 'own'} />
        <h2>{name}</h2>
        <span className="muted">{t('{0}개 · {1}', memes.length, use)}</span>
        <button type="button" onClick={() => onPut({ channel })}>
          {t('파일 넣기')}
        </button>
      </div>
      {memes.length === 0 && !query.trim() && (
        <p className="empty muted">
          {channel === null
            ? t(
                '아직 넣은 밈이 없어요. 가지고 있는 밈 영상, 그림, 효과음을 넣거나 여기로 끌어다 놓으세요.',
              )
            : t(
                '아직 {0}의 짤이 없어요. 장면을 짤로 저장하거나, 만들어 둔 파일을 여기로 끌어다 놓으세요.',
                channel,
              )}
        </p>
      )}
      <ul className="cards" aria-label={name}>
        {memes.map((meme) => (
          <ShelfCard
            key={'media' in meme ? `file ${meme.id}` : meme.id}
            meme={meme}
            query={query}
            onTag={onTag}
            onChanged={onChanged}
          />
        ))}
      </ul>
      {entries.length > 0 && (
        <>
          <p className="dictionary-head">
            <b>{t('밈 사전')}</b>{' '}
            <span className="muted">
              {t(
                '널리 쓰는 밈이에요. 가지고 있는 파일을 넣으면 추천에 나와요. 파일은 앱에 들어 있지 않아요.',
              )}
            </span>
          </p>
          <ul className="dictionary" aria-label={t('밈 사전')}>
            {entries.map(({ name: entry, line, when }) => (
              <li key={entry}>
                <p>
                  <b>{t(entry)}</b> <span>{t(line)}</span>
                  <span className="when">
                    <span className="muted">{t('언제 쓰나')}</span> {t(when)}
                  </span>
                </p>
                <button
                  type="button"
                  aria-label={t('‘{0}’ 파일 넣기', t(entry))}
                  onClick={() => onPut({ channel, entry })}
                >
                  {t('파일 넣기')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
