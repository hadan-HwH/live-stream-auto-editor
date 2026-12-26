import { t } from '@/core/language';
import { useMemo, useState } from 'react';
import { isFromSpeech } from '@/core/candidates';
import { fileClip, hasScene, sceneClip, wholeClip, type Board, type MediaFile } from '@/core/edit';
import { isFileMeme, searchMemes, shelfName, shelvesOf } from '@/core/meme';
import { linkByWords } from '@/core/picks';
import { shortReasons } from '@/core/reactions';
import { formatTime } from '@/core/time';
import { noMemeFound } from '../problems';
import { Item, memeItem, type Put } from './MaterialItem';
import { PickPanel, type Picking } from './PickPanel';
import { Said } from './Said';

const KINDS = [
  ['scene', t('장면')],
  ['meme', t('짤')],
  ['file', t('파일')],
  ['pick', t('추천')],
] as const;

interface Props extends Put {
  board: Board;
  onImport: () => void;
  onRemoveFile: (id: number) => void;
}

/** 편집본에 넣을 장면, 짤, 파일, 추천. 끌면 놓은 자리에 들어간다. */
export function MaterialPanel(props: Props & { picking: Picking }) {
  const { board, onImport, onRemoveFile, picking, ...put } = props;
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('scene');
  const [query, setQuery] = useState('');
  const { broadcasts, memes, fileMemes, files } = put.view;
  const own = broadcasts[0]!;
  const { channel } = own;
  const withScenes = broadcasts.filter((b) => b.scenes.length > 0);
  /** 이 방송인의 짤, 공용 밈, 다른 방송인의 짤 */
  const shelves = useMemo(() => {
    const [own, ...others] = shelvesOf(
      searchMemes(memes, query),
      searchMemes(fileMemes, query),
      channel,
    );
    const common = others.splice(-1);
    return [own!, ...common, ...others].filter((shelf) => shelf.memes.length > 0);
  }, [memes, fileMemes, query, channel]);
  const linked = useMemo(() => linkByWords(board, put.view), [board, put.view]);
  const pickCount = new Set(linked.flatMap(({ picks }) => picks.map((pick) => pick.meme))).size;
  const used = [...board.clips, ...board.over, ...board.sounds];

  return (
    <section className="materials" aria-label={t('넣을 것')}>
      <div className="materials-head">
        <div className="chips" role="group" aria-label={t('넣을 것 고르기')}>
          {KINDS.map(([name, label]) => (
            <button
              key={name}
              type="button"
              className="chip"
              aria-pressed={kind === name}
              onClick={() => setKind(name)}
            >
              {label}
              {name === 'pick' && pickCount > 0 && ` ${pickCount}`}
            </button>
          ))}
        </div>
        {kind === 'file' && (
          <button type="button" className="chip import" onClick={onImport}>
            {t('가져오기')}
          </button>
        )}
      </div>
      {kind === 'meme' && (
        <input
          type="search"
          className="find-meme"
          aria-label={t('짤 찾기')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('이름, 태그, 방송, 한 말, 언제 쓰나로 찾기')}
        />
      )}
      <div className="materials-list">
        {kind === 'scene' &&
          withScenes.map(({ id, title, scenes }) => (
            <div key={id}>
              <h3>{title}</h3>
              <ul aria-label={t('넣을 장면')}>
                {scenes.map((scene) => (
                  <Item
                    key={scene.id}
                    {...put}
                    clip={sceneClip(id, scene)}
                    name={t('{0} 장면', formatTime(scene.startMs))}
                    title={<span className="number">{formatTime(scene.startMs)}</span>}
                    detail={isFromSpeech(scene) ? t('말로 찾은 장면') : shortReasons(scene.reasons)}
                    isUsed={hasScene(used, id, scene)}
                  />
                ))}
              </ul>
            </div>
          ))}
        {kind === 'scene' && own.isVideo && (
          <div>
            <h3>{own.title}</h3>
            <ul aria-label={t('영상 전체')}>
              <Item
                {...put}
                clip={wholeClip(own)}
                name={t('영상 전체')}
                title={t('영상 전체')}
                detail=""
                isUsed={hasScene(used, own.id, { startMs: 0, endMs: own.durationMs })}
              />
            </ul>
          </div>
        )}
        {kind === 'scene' && withScenes.length === 0 && !own.isVideo && (
          <p className="empty muted">{t('고른 장면이 없어요. 방송에서 후보를 골라 주세요.')}</p>
        )}
        {kind === 'meme' &&
          shelves.map((shelf) => (
            <div key={shelf.channel ?? ''}>
              <h3>{shelfName(shelf.channel)}</h3>
              <ul aria-label={t('넣을 짤')}>
                {shelf.memes.map((meme) => (
                  <Item
                    key={isFileMeme(meme) ? `file ${meme.id}` : meme.id}
                    {...put}
                    {...memeItem(meme)}
                    detail={meme.tags.map((tag) => `#${tag}`).join(' ')}
                    more={!isFileMeme(meme) && <Said text={meme.said} query={query} />}
                    isUsed={used.some((c) =>
                      isFileMeme(meme)
                        ? c.kind === 'file' && c.fileId === meme.media.id
                        : c.kind === 'meme' && c.memeId === meme.id,
                    )}
                  />
                ))}
              </ul>
            </div>
          ))}
        {kind === 'meme' && shelves.length === 0 && (
          <p className="empty muted">
            {memes.length + fileMemes.length === 0
              ? t(
                  '아직 저장한 짤이 없어요. 방송에서 후보를 고르고 ‘짤로 저장’을 누르면 여기에 나와요.',
                )
              : noMemeFound(memes, query)}
          </p>
        )}
        {kind === 'pick' && <PickPanel {...put} {...picking} board={board} channel={channel} />}
        {kind === 'file' && (
          <FileList
            {...put}
            files={files.filter(
              (f) => f.kind !== 'sound' && !fileMemes.some((meme) => meme.media.id === f.id),
            )}
            board={board}
            onRemoveFile={onRemoveFile}
            empty={t('영상이나 그림을 가져오거나, Finder에서 여기로 끌어다 놓으세요.')}
          />
        )}
      </div>
    </section>
  );
}

/** 음악과 효과음 */
export function SoundPanel(props: Props) {
  const { board, onImport, onRemoveFile, ...put } = props;
  return (
    <section className="materials" aria-label={t('넣을 소리')}>
      <div className="materials-head">
        <button type="button" className="chip import" onClick={onImport}>
          {t('소리 파일 가져오기')}
        </button>
      </div>
      <div className="materials-list">
        <FileList
          {...put}
          files={put.view.files.filter((f) => f.kind === 'sound')}
          board={board}
          onRemoveFile={onRemoveFile}
          empty={t('배경 음악이나 효과음을 가져오거나, Finder에서 여기로 끌어다 놓으세요.')}
        />
      </div>
    </section>
  );
}

interface FileListProps extends Put {
  files: MediaFile[];
  board: Board;
  empty: string;
  onRemoveFile: (id: number) => void;
}

function FileList({ files, board, empty, onRemoveFile, ...put }: FileListProps) {
  const used = [...board.clips, ...board.over, ...board.sounds];
  /** 여기서 빼면 다른 편집본이나 보관함에서도 사라지는 파일 */
  const isKept = (file: MediaFile) =>
    file.usedIn.some((id) => id !== put.view.edit.id) ||
    put.view.fileMemes.some((meme) => meme.media.id === file.id);
  if (files.length === 0) return <p className="empty muted">{empty}</p>;
  return (
    <ul aria-label={t('넣을 파일')}>
      {files.map((file) => (
        <Item
          key={file.id}
          {...put}
          clip={fileClip(file)}
          file={file}
          name={`‘${file.name}’`}
          title={file.name}
          detail={file.kind === 'image' ? t('그림') : ''}
          isUsed={used.some((c) => c.kind === 'file' && c.fileId === file.id)}
          onRemove={isKept(file) ? undefined : () => onRemoveFile(file.id)}
        />
      ))}
    </ul>
  );
}
