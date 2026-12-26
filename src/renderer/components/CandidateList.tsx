import { t } from '@/core/language';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { chatReasons, fewPeople, isFromChat, isFromSpeech } from '@/core/candidates';
import { REACTIONS, reasonText } from '@/core/reactions';
import { formatTime } from '@/core/time';
import { saidFor, type Word } from '@/core/transcript';
import type { Candidate, ChatReason, Reason, Verdict } from '@/core/types';
import { loudIn } from '@/core/voice';
import type { Order, RankedCandidate } from '../screens/FindScreen';

const VERDICTS: [Verdict, string][] = [
  ['picked', t('고르기')],
  ['dropped', t('버리기')],
];
const ORDERS: [Order, string][] = [
  ['strong', t('센 순서')],
  ['time', t('시간 순서')],
];

/** 골라 볼 수 있는 이유 */
const FILTERS: [ChatReason['reaction'], string][] = [
  ...REACTIONS.map((r): [ChatReason['reaction'], string] => [
    r.kind,
    [r.meaning, r.label].filter(Boolean).join(' '),
  ]),
  ['word', t('유행어')],
];

interface Props {
  all: RankedCandidate[];
  shown: RankedCandidate[];
  /** 채팅이 있는 방송인지. 없으면 말로 찾은 장면만 있다 */
  hasChat: boolean;
  /** 방송인이 한 말 */
  words: Word[];
  /** 방송인이 크게 말한 곳. 크게 튄 순서다 */
  loud: Candidate[];
  reaction: ChatReason['reaction'] | null;
  onReaction: (reaction: ChatReason['reaction'] | null) => void;
  order: Order;
  onOrder: (order: Order) => void;
  selected: number | null;
  onPlay: (candidate: RankedCandidate) => void;
  onJudge: (candidate: RankedCandidate, verdict: Verdict) => void;
}

export function CandidateList(props: Props) {
  const { all, shown, hasChat, words, loud, reaction, onReaction, order, onOrder } = props;
  const { selected, onPlay, onJudge } = props;
  const count = (kind: ChatReason['reaction']) =>
    all.filter((c) => c.reasons.some((r) => r.reaction === kind)).length;
  const few = fewPeople(all);
  const title = hasChat ? t('후보 {0}개', all.length) : t('말로 찾은 장면 {0}개', all.length);

  return (
    <>
      <ListHead {...{ title, all, order, onOrder }}>
        <div className="chips" role="group" aria-label={t('반응 고르기')} hidden={!hasChat}>
          <Chip on={reaction === null} onClick={() => onReaction(null)}>
            {t('전체 {0}', all.length)}
          </Chip>
          {FILTERS.map(([kind, name]) => (
            <Chip key={kind} on={reaction === kind} onClick={() => onReaction(kind)}>
              {name} {count(kind)}
            </Chip>
          ))}
        </div>
        {hasChat && few !== null && (
          <p className="few muted">
            {t(
              '크게 터진 곳이 적어서 {0}명만 반응한 곳도 넣었어요. 번호가 클수록 덜 확실해요. 채팅이 조용했던 곳은 ‘목소리’에서 찾아보세요.',
              few,
            )}
          </p>
        )}
      </ListHead>
      {shown.length === 0 && (
        <p className="empty muted">
          {all.length > 0
            ? t('이 반응으로 뽑힌 후보가 없어요.')
            : t(
                '여럿이 함께 반응한 곳을 찾지 못했어요. 채팅이 조용한 방송이면 ‘목소리’에서 찾아보세요.',
              )}
        </p>
      )}
      <ol aria-label={hasChat ? t('후보') : t('말로 찾은 장면')}>
        {shown.map((candidate) => (
          <CandidateRow
            key={candidate.peakMs}
            candidate={candidate}
            louder={loudIn(candidate, loud)}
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

interface HeadProps {
  title: string;
  all: RankedCandidate[];
  order: Order;
  onOrder: (order: Order) => void;
  children?: ReactNode;
}

/** 목록 위에 몇 개인지, 몇 개를 고르고 버렸는지, 어떤 순서인지 적는다. */
export function ListHead({ title, all, order, onOrder, children }: HeadProps) {
  const judged = (verdict: Verdict) => all.filter((c) => c.verdict === verdict).length;
  return (
    <div className="candidates-head">
      <h2>
        {title}
        <span className="muted">
          {t('고름 {0} · 버림 {1}', judged('picked'), judged('dropped'))}
        </span>
      </h2>
      <div className="chips" role="group" aria-label={t('순서')}>
        {ORDERS.map(([value, label]) => (
          <Chip key={value} on={order === value} onClick={() => onOrder(value)}>
            {label}
          </Chip>
        ))}
      </div>
      {children}
    </div>
  );
}

interface RowProps {
  candidate: RankedCandidate;
  /** 이 후보 안에서 크게 말한 곳 */
  louder?: Candidate;
  words: Word[];
  selected: boolean;
  onPlay: () => void;
  onJudge: (verdict: Verdict) => void;
}

export function CandidateRow(props: RowProps) {
  const { candidate, louder, words, selected, onPlay, onJudge } = props;
  const { rank, peakMs, samples, verdict, memeCount = 0 } = candidate;
  const isChat = isFromChat(candidate);
  const reasons = [...candidate.reasons, ...(louder?.reasons ?? [])];
  const time = formatTime(isChat ? Math.min(...chatReasons(candidate).map((r) => r.atMs)) : peakMs);
  const said = useMemo(() => saidFor(words, candidate), [words, candidate]);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <li ref={row} className={verdict} aria-current={selected || undefined}>
      <span className="rank number">{rank}</span>
      <button
        type="button"
        className="play number"
        onClick={onPlay}
        aria-label={t('{0} 장면 보기', time)}
      >
        {time}
      </button>
      <div className="verdict" role="group" aria-label={t('{0} 장면 판단', time)}>
        {VERDICTS.map(([value, label]) => (
          <Chip key={value} on={verdict === value} onClick={() => onJudge(value)}>
            {label}
          </Chip>
        ))}
      </div>
      <p className="reasons">
        {isFromSpeech(candidate) && <b>{t('말로 찾은 장면')}</b>}
        {reasons.map((reason, i) => (
          <ReasonText key={reasonText(reason)} reason={reason} isFirst={i === 0} />
        ))}
        {memeCount > 0 && <span className="saved">{t('짤 {0}개', memeCount)}</span>}
      </p>
      {said && (
        <p className="said">
          <span className="who">{t('말')}</span> {said}
        </p>
      )}
      {isChat && (
        <p className="samples muted">
          <span className="who">{t('채팅')}</span>{' '}
          {samples.length > 0
            ? samples.join('  /  ')
            : t('짧은 반응만 올라와서 보여줄 글이 없어요')}
        </p>
      )}
    </li>
  );
}

/** 왜 뽑혔는지와 사람 수를 보여준다. 가장 센 이유에는 평소의 사람 수도 함께 적는다. */
const ReasonText = ({ reason, isFirst }: { reason: Reason; isFirst: boolean }) => {
  const usual = reason.reaction === 'voice' ? undefined : t('평소 {0}명', reason.usual);
  return (
    <span title={usual}>
      <b>{reasonText(reason)}</b> {isFirst && usual && <span className="muted">{usual}</span>}
    </span>
  );
};

interface ChipProps {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}
const Chip = ({ on, onClick, children }: ChipProps) => (
  <button type="button" className="chip" aria-pressed={on} onClick={onClick}>
    {children}
  </button>
);
