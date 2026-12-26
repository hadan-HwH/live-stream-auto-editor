import { t } from '@/core/language';
import { useEffect, useRef } from 'react';

const KEYS: [string, string][] = [
  ['Space', t('재생, 멈춤')],
  ['J · K · L', t('5초 뒤로 · 멈춤 · 빨리 재생')],
  ['← →', t('한 장면씩. ⇧를 함께 누르면 1초씩')],
  ['↑ ↓', t('앞뒤 클립의 경계로')],
  [t('⌘B 또는 S'), t('재생 위치에서 나누기')],
  ['⌘⇧B', t('모든 줄을 나누기')],
  [t('Q 또는 I'), t('재생 위치 왼쪽 삭제')],
  [t('W 또는 O'), t('재생 위치 오른쪽 삭제')],
  ['Delete', t('빼기')],
  ['⌘Z · ⌘⇧Z', t('되돌리기 · 다시 하기')],
  ['⌘C · ⌘X · ⌘V · ⌘D', t('복사 · 잘라내기 · 붙여넣기 · 복제')],
  ['⌘A', t('모두 고르기')],
  ['⌥← ⌥→', t('고른 것을 한 장면만큼 옮기기')],
  ['⌘T', t('글자 넣기')],
  ['R', t('90° 회전')],
  ['M', t('소리 끄기, 켜기')],
  ['⌘⇧S', t('소리 떼어 내기')],
  ['N', t('자석 켜기, 끄기')],
  ['`', t('연결 켜기, 끄기')],
  ['⌘+ · ⌘− · ⇧Z', t('타임라인 크게 · 작게 · 다 보이기')],
  ['⌘E', t('내보내기')],
];

export function KeysHelp({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog
      ref={dialog}
      className="keys-help"
      aria-label={t('단축키')}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div>
        <h2>{t('단축키')}</h2>
        <dl>
          {KEYS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="wide" onClick={onClose}>
          {t('닫기')}
        </button>
      </div>
    </dialog>
  );
}
