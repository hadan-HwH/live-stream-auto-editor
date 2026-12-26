import { t } from '@/core/language';
import { useState } from 'react';
import { isFileMeme, isLost, MEME_KINDS, type MemeLabel, type ShelvedMeme } from '@/core/meme';
import { formatDate, formatSceneLength, formatTime } from '@/core/time';
import { actionsFor } from '../meme-actions';
import { VIDEO_PROBLEMS } from '../problems';
import { fileUrl, memeUrl } from '../video-url';
import { Icon } from './Icon';
import { LabelForm } from './LabelForm';
import { Said } from './Said';

interface Props {
  meme: ShelvedMeme;
  query: string;
  onTag: (tag: string) => void;
  /** 고치거나 뺐다. 보관함을 다시 읽는다 */
  onChanged: () => Promise<void>;
}

/** 보관함의 짤 하나 */
export function ShelfCard({ meme, query, onTag, onChanged }: Props) {
  const { name, tags, kind, line, when, usedIn, isMuted } = meme;
  /** 적은 것을 고치는 중인지, 고치기를 막 닫았는지, 지울지 묻는 중인지 */
  const [mode, setMode] = useState<'editing' | 'edited' | 'asking'>();
  const [problem, setProblem] = useState<string | null>(null);
  const isEditing = mode === 'editing';
  const isAsking = mode === 'asking';
  const isFile = isFileMeme(meme);
  const actions = actionsFor(meme);

  const change = async (label: MemeLabel) => {
    await actions.change(label);
    await onChanged();
  };
  const find = async () => {
    const result = await window.lorecut.findFileMeme(meme.id);
    if (!result) return;
    setProblem(result.ok ? null : VIDEO_PROBLEMS[result.reason]);
    await onChanged();
  };
  return (
    <li>
      {isLost(meme) ? (
        <div className="lost">
          <p>{t('파일이 그 자리에 없어요. 옮겼거나 지웠을 수 있어요.')}</p>
          {isFile && (
            <button type="button" onClick={() => void find()}>
              {t('다시 찾기')}
            </button>
          )}
        </div>
      ) : (
        <Preview meme={meme} />
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {isEditing ? (
        <LabelForm meme={meme} onSave={change} onClose={() => setMode('edited')} />
      ) : (
        <>
          <div className="card-name">
            <h3>{name}</h3>
            {kind && (
              <span className="kind">{MEME_KINDS.find((one) => one.kind === kind)!.label}</span>
            )}
          </div>
          {line && <p>{line}</p>}
          {when && (
            <p>
              <span className="muted">{t('언제 쓰나')}</span> {when}
            </p>
          )}
        </>
      )}
      {!isFile && <Said text={meme.said} query={query} />}
      <p className="muted">
        {isFile ? (
          <span className="from">{meme.media.name}</span>
        ) : (
          <>
            <span className="from">{meme.title}</span>
            {meme.startedAt && `${formatDate(meme.startedAt)} · `}
            {t(
              '{0}부터 {1}',
              formatTime(meme.startMs),
              formatSceneLength(meme.endMs - meme.startMs),
            )}
          </>
        )}
      </p>
      {!isEditing && tags.length > 0 && (
        <div className="chips">
          {tags.map((tag) => (
            <button key={tag} type="button" className="chip" onClick={() => onTag(tag)}>
              #{tag}
            </button>
          ))}
        </div>
      )}
      {usedIn.length > 0 && (
        <p className={isAsking && !isFile ? 'problem' : 'muted'}>
          {t('편집본 {0}에 썼어요.', usedIn.map((edit) => `‘${edit}’`).join(', '))}
          {isAsking && !isFile && t(' 지우면 편집본에서도 빠져요.')}
        </p>
      )}
      {isMuted && (
        <p className="muted-note">
          {t('추천에서 뺐어요.')}
          <button
            type="button"
            className="chip"
            onClick={() => void actions.mute(false).then(onChanged)}
          >
            {t('다시 추천')}
          </button>
        </p>
      )}
      {isAsking && isFile && (
        <p className="muted">{t('보관함에서만 빼요. 파일은 그대로 있어요.')}</p>
      )}
      {isAsking && (
        <div className="card-foot">
          <button type="button" onClick={() => void actions.remove().then(onChanged)}>
            {isFile ? t('보관함에서 빼기') : t('휴지통으로 보내기')}
          </button>
          <button type="button" onClick={() => setMode(undefined)}>
            {t('그대로 두기')}
          </button>
        </div>
      )}
      {!isEditing && !isAsking && (
        <div className="card-foot">
          <button type="button" disabled={isLost(meme)} onClick={() => void actions.show()}>
            {t('Finder에서 보기')}
          </button>
          {/* 고치기를 닫으면 키보드로 이어서 쓸 수 있게 누르던 버튼으로 돌아온다. */}
          <button type="button" autoFocus={mode === 'edited'} onClick={() => setMode('editing')}>
            {t('고치기')}
          </button>
          <button type="button" onClick={() => setMode('asking')}>
            {isFile ? t('빼기') : t('지우기')}
          </button>
        </div>
      )}
    </li>
  );
}

function Preview({ meme }: { meme: ShelvedMeme }) {
  if (!isFileMeme(meme)) return <video src={memeUrl(meme.id)} controls preload="metadata" />;
  const { id, kind } = meme.media;
  // 파일을 다시 이으면 새 파일을 읽도록 주소에 위치를 붙인다.
  const url = `${fileUrl(id)}?${encodeURIComponent(meme.media.path)}`;
  if (kind === 'video') return <video src={url} controls preload="metadata" />;
  if (kind === 'image') return <img src={url} alt="" />;
  return (
    <div className="sound-preview">
      <Icon name="audio" />
      <audio src={url} controls preload="metadata" />
    </div>
  );
}
