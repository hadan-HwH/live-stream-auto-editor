import { t } from '@/core/language';
import { useMemo, useState } from 'react';
import type { Board } from '@/core/edit';
import { josa } from '@/core/josa';
import { isFileMeme, type ShelvedMeme } from '@/core/meme';
import { linkByWords, type MemePick, type PickFrom, type ScenePicks } from '@/core/picks';
import { shortReasons } from '@/core/reactions';
import { formatAgo, formatTime } from '@/core/time';
import { actionsFor } from '../meme-actions';
import { Item, memeItem, type Put } from './MaterialItem';

/** 추천에서 하는 일 */
export interface Picking {
  /** 재생 위치에 보이는 클립 */
  underId: number | null;
  onSeek: (ms: number) => void;
  /** 짤을 추천에서 빼거나 되돌렸다. 편집본을 다시 읽는다 */
  onChanged: () => Promise<void>;
  onOpenLibrary: () => void;
}

interface Props extends Put, Picking {
  board: Board;
  /** 편집하는 방송인 */
  channel: string;
}

/** 놓은 장면에 유행어가 같은 지난 짤을 이어 보여준다. 밖으로 보내는 것은 없다. */
export function PickPanel(props: Props) {
  const { board, channel, underId, onSeek, onChanged, onOpenLibrary, ...put } = props;
  const { view } = put;
  const [from, setFrom] = useState<PickFrom>('both');
  const [muted, setMuted] = useState<ShelvedMeme | null>(null);
  const scenes = useMemo(() => linkByWords(board, view, from), [board, view, from]);
  const mute = async (meme: ShelvedMeme, isMuted: boolean) => {
    await actionsFor(meme).mute(isMuted);
    setMuted(isMuted ? meme : null);
    await onChanged();
  };

  if (view.memes.length + view.fileMemes.length === 0) {
    return (
      <p className="empty muted">
        {t('아직 저장한 짤이 없어요. 짤을 저장하거나 공용 밈을 넣으면 추천할 수 있어요.')}
        <button type="button" onClick={onOpenLibrary}>
          {t('짤 보관함')}
        </button>
      </p>
    );
  }
  const choices: [PickFrom, string][] = [
    ['own', t('{0} 짤만', channel)],
    ['both', t('같이')],
    ['common', t('공용 밈만')],
  ];
  return (
    <div className="picks">
      <div className="chips" role="group" aria-label={t('추천할 짤')}>
        {choices.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="chip"
            aria-pressed={from === value}
            onClick={() => setFrom(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {muted && (
        <p className="notice" role="status">
          {t('‘{0}’ 이제 추천하지 않아요.', muted.name)}
          <button type="button" onClick={() => void mute(muted, false)}>
            {t('다시 추천')}
          </button>
        </p>
      )}
      {scenes.length === 0 && (
        <p className="empty muted">{t('장면을 놓으면 어울리는 지난 짤을 찾아 드려요.')}</p>
      )}
      <ul aria-label={t('장면마다 이은 짤')}>
        {scenes.map((one) => {
          const isSeen = one.clipIds.includes(underId ?? -1);
          return (
            <li key={one.scene.id} aria-current={isSeen}>
              <button
                type="button"
                className="pick-scene"
                title={t('유행어가 나온 곳으로 가요')}
                onClick={() => onSeek(one.atMs)}
              >
                <b className="number">{formatTime(one.scene.startMs)}</b>
                <span>{shortReasons(one.scene.reasons) || t('말로 찾은 장면')}</span>
                <span className="muted">
                  {one.picks.length > 0 ? t('{0}개', one.picks.length) : t('없음')}
                </span>
              </button>
              {isSeen && one.picks.length === 0 && <p className="muted">{whyNone(one)}</p>}
              {isSeen && one.picks.length > 0 && (
                <ul aria-label={t('추천한 짤')}>
                  {one.picks.map((pick) => (
                    <Item
                      key={isFileMeme(pick.meme) ? `file ${pick.meme.id}` : pick.meme.id}
                      {...put}
                      {...memeItem(pick.meme)}
                      detail={cameFrom(pick.meme)}
                      why={reasonOf(pick)}
                      isUsed={false}
                      onRemove={() => void mute(pick.meme, true)}
                      removing={{ label: t('이제 추천 안 함'), title: t('이제 추천 안 함') }}
                    />
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const cameFrom = (meme: ShelvedMeme) => {
  if (meme.channel === null) return t('공용 밈');
  if (isFileMeme(meme)) return t('넣어 둔 파일');
  return formatAgo(meme.startedAt ?? meme.createdAt, Date.now());
};

/** 왜 어울리는지 */
function reasonOf({ meme, word, why }: MemePick): string {
  const said = `‘${word}’`;
  if (why === 'chat') return t('그때도 채팅에 {0}{1} 쏟아졌어요', said, josa(word, '이', '가'));
  if (why === 'said') return t('이 짤에서 {0}{1} 말했어요', said, josa(word, '이라고', '라고'));
  const isInName = meme.name.includes(word);
  return t('{0}에 {1}{2} 있어요', isInName ? t('이름') : t('태그'), said, josa(word, '이', '가'));
}

function whyNone({ words }: ScenePicks): string {
  if (words.length === 0) return t('유행어가 쏟아진 장면이 아니라서 이을 짤이 없어요.');
  const said = words.map(({ word }) => `‘${word}’`).join(', ');
  return t('유행어 {0}에 이을 지난 짤이 없어요.', said);
}
