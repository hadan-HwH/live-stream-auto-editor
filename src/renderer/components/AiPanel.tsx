import { t } from '@/core/language';
import { useEffect, useRef, useState } from 'react';
import { providerOf, type AiView } from '@/core/ai';
import type { Change } from '@/core/ai-changes';
import type { EditView } from '@/core/api';
import type { Board } from '@/core/edit';
import { formatClock } from '@/core/time';
import { AI_PROBLEMS } from '../problems';
import { isUndone, type AiTurn } from '../use-ai';
import { useSpeeches } from '../use-speeches';
import { Icon } from './Icon';
import { SpeechStatus } from './SpeechStatus';

const EXAMPLES = [
  t('고른 장면으로 40초 안쪽 세로 숏츠 만들어줘. 말 없는 데는 자르고 자막도 깔아줘.'),
  t('마지막은 서서히 어두워지게 해줘.'),
  t('자막에 틀린 글자 있으면 고쳐줘.'),
];

interface Props {
  view: EditView;
  board: Board;
  settings: AiView;
  turns: AiTurn[];
  isAsking: boolean;
  onAsk: (prompt: string) => void;
  onStop: () => void;
  onUndo: () => void;
  onSeek: (ms: number) => void;
  onSettings: () => void;
}

/** 글로 부탁하고 바뀐 것을 본다. */
export function AiPanel({ view, board, settings, turns, isAsking, ...on }: Props) {
  const [text, setText] = useState('');
  const speeches = useSpeeches(board.clips, view);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const { now } = settings;
  const last = turns.at(-1);
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [turns]);

  const send = () => {
    const prompt = text.trim();
    if (!prompt || isAsking) return;
    setText('');
    on.onAsk(prompt);
  };

  if (!now)
    return (
      <section className="ai" aria-label={t('AI 편집')}>
        <p>
          {t('어떻게 고칠지 적으면 AI가 이 편집본을 고쳐요. 그다음 이어서 직접 고칠 수 있어요.')}
        </p>
        <p className="muted">{t('먼저 쓸 AI를 고르고 API 키를 넣어 주세요.')}</p>
        <button type="button" className="primary wide" onClick={on.onSettings}>
          {t('AI 설정')}
        </button>
      </section>
    );

  const { name } = providerOf(now);
  return (
    <section className="ai" aria-label={t('AI 편집')}>
      <div className="ai-now">
        <span className="muted" title={settings.saved[now]?.model}>
          {now === 'custom' ? '' : `${name} · `}
          {settings.saved[now]?.model}
        </span>
        <button type="button" className="chip" disabled={isAsking} onClick={on.onSettings}>
          {t('AI 설정')}
        </button>
      </div>
      <div className="ai-turns">
        {turns.length === 0 && (
          <>
            <p>
              {t(
                '어떻게 고칠지 적으면 AI가 이 편집본을 고쳐요. 그다음 이어서 직접 고칠 수 있어요.',
              )}
            </p>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="ai-example"
                onClick={() => {
                  setText(example);
                  box.current?.focus();
                }}
              >
                {example}
              </button>
            ))}
          </>
        )}
        {turns.map((turn) =>
          turn === last ? (
            <Turn key={turn.id} turn={turn} board={board} {...on} />
          ) : (
            <details key={turn.id} className="ai-past">
              <summary>
                <b>{turn.prompt}</b>
                <span className="muted">{summaryOf(turn)}</span>
              </summary>
              <Result turn={turn} isBack={turn.wasUndone} onSeek={on.onSeek} />
            </details>
          ),
        )}
        <div ref={end} />
      </div>
      <SpeechStatus view={view} speeches={speeches} />
      <form
        className="ai-ask"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          ref={box}
          aria-label={t('AI에게 부탁할 것')}
          placeholder={t('어떻게 고칠지 적어 주세요')}
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // 한글을 조합하는 중에 누른 Enter는 글자를 끝내는 것이다.
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        <button
          type="submit"
          className="primary"
          aria-label={t('보내기')}
          disabled={!text.trim() || isAsking}
        >
          <Icon name="send" />
        </button>
      </form>
      <p className="muted ai-sent">
        {t(
          '받아쓴 글(방송에서 부른 닉네임 포함), 채팅, 방송 제목, 짤에 적은 글, 파일 이름을 {0} 보내요. 영상과 소리는 보내지 않아요. 요금은 그 계정에서 나가고 모델마다 달라요. Claude Sonnet 5.5로는 한 번에 평균 40원이었어요.',
          now === 'custom' ? t('설정에 적은 주소로') : t('{0}에', name),
        )}
      </p>
    </section>
  );
}

function summaryOf({ result, wasUndone }: AiTurn): string {
  if (!result || !('after' in result)) return t('고치지 못했어요');
  if (wasUndone) return t('되돌렸어요');
  const [first, ...rest] = result.changes;
  if (!first) return t('바꾼 것이 없어요');
  return rest.length > 0 ? t('{0} 외 {1}가지', first.text, rest.length) : first.text;
}

type TurnProps = { turn: AiTurn; board: Board } & Pick<
  Props,
  'onAsk' | 'onStop' | 'onUndo' | 'onSeek' | 'onSettings'
>;

/** 마지막 부탁. 되돌리거나 다시 할 수 있다 */
function Turn({ turn, board, onAsk, onStop, onUndo, onSeek, onSettings }: TurnProps) {
  const { prompt, byHand, before, result } = turn;
  // 그 뒤에 손으로 고친 것이 있으면 되돌리기 한 번으로 돌아가지 않는다.
  const canUndo = result && 'after' in result && result.after === board && before !== board;
  return (
    <>
      {byHand.length > 0 && (
        <p className="muted ai-by-hand" title={byHand.map((c) => c.text).join('\n')}>
          {t(
            '직접 고침 · {0}',
            byHand.length > 1
              ? t('{0} 외 {1}가지', byHand[0]!.text, byHand.length - 1)
              : byHand[0]!.text,
          )}
        </p>
      )}
      <p className="ai-prompt">{prompt}</p>
      <div className="ai-result" role="status">
        {!result ? (
          <>
            <Working since={turn.startedAt} />
            <button type="button" onClick={onStop}>
              {t('멈추기')}
            </button>
          </>
        ) : (
          <>
            <Result turn={turn} isBack={isUndone(turn, board)} onSeek={onSeek} />
            <div className="ai-foot">
              {canUndo && (
                <button type="button" className="with-icon" onClick={onUndo}>
                  <Icon name="undo" />
                  {t('되돌리기')}
                </button>
              )}
              {!('after' in result) && (
                <>
                  <button type="button" onClick={() => onAsk(prompt)}>
                    {t('다시 하기')}
                  </button>
                  {result.reason !== 'stopped' && (
                    <button type="button" onClick={onSettings}>
                      {t('AI 설정')}
                    </button>
                  )}
                </>
              )}
              {'after' in result && (
                <span className="muted number">{t('{0}초', result.seconds)}</span>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

interface ResultProps {
  turn: AiTurn;
  /** 되돌려 놓았는지 */
  isBack?: boolean;
  onSeek: (ms: number) => void;
}

function Result({ turn: { result }, isBack, onSeek }: ResultProps) {
  if (!result) return null;
  if (!('after' in result))
    return (
      <>
        <p>{t('{0} 편집본은 그대로예요.', AI_PROBLEMS[result.reason])}</p>
        {result.detail && <small className="muted">{t('AI 쪽 답: {0}', t(result.detail))}</small>}
      </>
    );
  const { changes, reply } = result;
  return (
    <>
      <p className="muted">
        {isBack ? t('되돌렸어요') : changes.length > 0 ? t('바뀐 것') : t('바꾼 것이 없어요')}
      </p>
      {changes.length > 0 && !isBack && (
        <ul aria-label={t('바뀐 것')}>
          {changes.map((change, i) => (
            <ChangeLine key={i} change={change} onSeek={onSeek} />
          ))}
        </ul>
      )}
      {reply && !isBack && <p className="ai-reply">{reply}</p>}
    </>
  );
}

const ChangeLine = ({ change, onSeek }: { change: Change; onSeek: (ms: number) => void }) => {
  const { atMs, text } = change;
  return (
    <li>
      {atMs !== undefined && (
        <button type="button" className="chip number" onClick={() => onSeek(atMs)}>
          {formatClock(atMs, true)}
        </button>
      )}
      <span>{text}</span>
    </li>
  );
};

/** 몇 초째인지는 눈으로만 보여준다. 읽어 주는 프로그램이 1초마다 읽지 않게 한다 */
function Working({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p>
      {t('고치고 있어요')}
      <span aria-hidden="true">
        {t(' · {0}초', Math.max(0, Math.floor((now - since) / 1_000)))}
      </span>
    </p>
  );
}
