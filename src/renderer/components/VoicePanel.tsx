import { t } from '@/core/language';
import type { TranscriptProgress, Word } from '@/core/transcript';
import type { Verdict } from '@/core/types';
import type { Order, RankedCandidate } from '../screens/FindScreen';
import type { SpeechAction, SpeechNotice } from '../speech-notice';
import { CandidateRow, ListHead } from './CandidateList';
import { NoticeBar } from './NoticeBar';

interface Props {
  /** 크게 말한 곳. 크게 튄 순서로 번호를 붙였다 */
  all: RankedCandidate[];
  shown: RankedCandidate[];
  /** 이미 후보에 있어서 뺀 곳의 수 */
  coveredCount: number;
  /** 방송인이 한 말 */
  words: Word[];
  notice: SpeechNotice | undefined;
  progress: TranscriptProgress | undefined;
  isRunning: boolean;
  onAction: (action: SpeechAction) => void;
  order: Order;
  onOrder: (order: Order) => void;
  selected: number | null;
  onPlay: (candidate: RankedCandidate) => void;
  onJudge: (candidate: RankedCandidate, verdict: Verdict) => void;
}

/** 방송인이 평소보다 크게 말한 곳. 채팅으로 뽑은 후보와 섞지 않고 따로 보여준다. */
export function VoicePanel(props: Props) {
  const { all, shown, coveredCount, words, notice, progress, isRunning, onAction } = props;
  const { order, onOrder, selected, onPlay, onJudge } = props;
  return (
    <>
      {all.length > 0 && (
        <ListHead title={t('크게 말한 곳 {0}곳', all.length)} {...{ all, order, onOrder }}>
          <p className="few muted">
            {t(
              '앞뒤 10분에 한 말보다 크게 말한 곳이에요. 게임이나 다른 사람의 목소리도 섞일 수 있어요.',
            )}
            {coveredCount > 0 && t(' 후보에 이미 있는 {0}곳은 뺐어요.', coveredCount)}
          </p>
        </ListHead>
      )}
      <NoticeBar {...{ notice, progress, isRunning, onAction }} />
      {all.length === 0 && !notice && (
        <p className="empty muted">
          {coveredCount > 0
            ? t('크게 말한 곳 {0}곳은 모두 후보에 있어요.', coveredCount)
            : t('평소보다 크게 말한 곳이 없어요. 내내 비슷한 크기로 말한 방송이에요.')}
        </p>
      )}
      <ol className="candidates" aria-label={t('크게 말한 곳')}>
        {shown.map((candidate) => (
          <CandidateRow
            key={candidate.peakMs}
            candidate={candidate}
            words={words}
            selected={candidate.peakMs === selected}
            onPlay={() => onPlay(candidate)}
            onJudge={(verdict) => onJudge(candidate, verdict)}
          />
        ))}
      </ol>
    </>
  );
}
