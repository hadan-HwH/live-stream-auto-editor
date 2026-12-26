import { t } from '@/core/language';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { ReplayState } from '@/core/api';
import { formatTime } from '@/core/time';

interface Props {
  state: ReplayState;
  /** 방송 사이트에서 다시보기를 틀 수 있는지. 영상 파일로 시작한 방송이면 없다 */
  hasReplay: boolean;
  /** 연결한 영상 파일을 재생하는 화면. 파일이 없으면 비어 있다 */
  video: ReactNode;
  /** 시작을 맞추는 중이면 아래 줄 대신 보여줄 것 */
  align: ReactNode;
  children: ReactNode;
}

/** 영상을 보는 자리. 다시보기 페이지는 이 위에 앱이 따로 띄운다. */
export function ReplayPanel({ state, hasReplay, video, align, children }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const placed = useRef('');
  const place = () => {
    const { x, y, width, height } = stage.current!.getBoundingClientRect();
    const bounds = { x, y, width, height };
    if (placed.current === JSON.stringify(bounds)) return;
    placed.current = JSON.stringify(bounds);
    window.lorecut.placeReplay(bounds);
  };
  // 위쪽 안내가 생기거나 없어지면 크기는 그대로인데 자리만 바뀐다. 그래서 그릴 때마다 다시 잰다.
  useLayoutEffect(place);
  useEffect(() => {
    const observer = new ResizeObserver(place);
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="replay" aria-label={hasReplay ? t('다시보기') : t('영상')}>
      <div className="stage" ref={stage}>
        {video}
        {state.status === 'failed' ? (
          <p>
            {t('앱에서 재생하지 못했어요.')}
            <br />
            {t('아래 버튼을 누르면 브라우저로 볼 수 있어요.')}
          </p>
        ) : (
          <p>
            {t('장면을 누르면 여기서 바로 재생돼요.')}
            {hasReplay && (
              <>
                <br />
                {t('광고가 먼저 나올 수 있어요.')}
              </>
            )}
          </p>
        )}
      </div>
      <div className="replay-foot">
        {align || (
          <>
            <span className="number">{describe(state)}</span>
            {children}
          </>
        )}
      </div>
    </section>
  );
}

function describe({ status, atMs }: ReplayState): string {
  const time = formatTime(Math.max(0, atMs ?? 0));
  switch (status) {
    case 'closed':
    case 'failed':
      return '';
    case 'loading':
      return t('다시보기를 여는 중이에요');
    case 'ad':
      return t('광고가 끝나면 {0}부터 재생돼요', time);
    case 'playing':
      return t('{0} 재생 중', time);
    case 'paused':
      return t('{0}에서 멈춤', time);
  }
}
