import { t } from '@/core/language';
import type { EditView } from '@/core/api';
import {
  CHAT_LOOK,
  chatIn,
  chatLookOf,
  CORNERS,
  cornerOf,
  hideLine,
  placeChat,
  reshapeChat,
  showChat,
  styleChat,
  type ChatLook,
  type Chats,
  type PlacedLine,
} from '@/core/chat-overlay';
import type { Board } from '@/core/edit';
import { replayOf } from '@/core/said';
import { sizeOf } from '@/core/stage';
import { formatClock } from '@/core/time';
import type { PlacedClip } from '@/core/timeline';
import { useClock, type Clock } from '../clock';
import { IconButton } from './Icon';
import { Choices, Slider } from './Slider';

type Change = (to: (on: Board) => Board) => void;

interface Props {
  view: EditView;
  board: Board;
  /** 고른 클립. 고르지 않았으면 보고 있는 클립이다 */
  placed: PlacedClip | undefined;
  /** 채팅을 켜고 끌 클립 */
  ids: number[];
  chats: Chats;
  clock: Clock;
  onChange: Change;
  /** 끄는 동안 */
  onSlide: Change;
  onDone: () => void;
  onSeek: (ms: number) => void;
  /** 그 채팅을 글자로 넣는다 */
  onWrite: (text: string, atMs: number) => void;
}

/** 그때 올라온 채팅을 화면 위에 띄우고, 띄우지 않을 줄을 고른다. */
export function ChatPanel({ view, board, placed, ids, chats, clock, ...on }: Props) {
  const { memes } = view;
  const stage = sizeOf(board.canvas, 1_080);
  const first = placeChat(CHAT_LOOK, stage, 'left', 'bottom');
  const look = chatLookOf(board);
  const all = board.clips.filter((clip) => replayOf(clip, memes));
  const isAll = all.every((clip) => clip.chat);
  const show = (some: number[], isOn: boolean) =>
    on.onChange((board) => showChat(board, some, isOn, first));
  const replay = placed && replayOf(placed.clip, memes);

  if (all.length === 0) {
    return (
      <p className="muted">
        {t('방송 장면이나 짤을 넣으면 그때 올라온 채팅을 화면에 띄울 수 있어요.')}
      </p>
    );
  }
  return (
    <section className="chat" aria-label={t('채팅')}>
      {replay && (
        <label className="check">
          <input
            type="checkbox"
            checked={placed.clip.chat !== undefined}
            onChange={(event) => show(ids, event.target.checked)}
          />
          {t('이 장면에 채팅 띄우기')}
        </label>
      )}
      <button
        type="button"
        className="wide"
        onClick={() =>
          show(
            all.map((clip) => clip.id),
            !isAll,
          )
        }
      >
        {isAll ? t('모든 장면에서 끄기') : t('모든 장면에 띄우기')}
      </button>
      {look && <LookFields {...{ look, stage }} {...on} />}
      {replay ? (
        <Lines
          key={placed.clip.id}
          lines={chatIn(placed, memes, chats, look ?? first)}
          isLoading={chats[replay.broadcastId] === undefined}
          isShown={placed.clip.chat !== undefined}
          {...{ placed, clock }}
          onHide={(atMs) => on.onChange((board) => hideLine(board, atMs))}
          onSeek={on.onSeek}
          onWrite={on.onWrite}
        />
      ) : (
        <p className="muted">{t('가져온 파일에는 채팅이 없어요.')}</p>
      )}
    </section>
  );
}

const ROWS = [
  [3, t('3줄')],
  [5, t('5줄')],
  [7, t('7줄')],
] as const;

interface LookProps extends Pick<Props, 'onChange' | 'onSlide' | 'onDone'> {
  look: ChatLook;
  stage: { width: number; height: number };
}

/** 채팅의 자리와 모양. 띄운 장면이 모두 같이 바뀐다 */
function LookFields({ look, stage, onChange, onSlide, onDone }: LookProps) {
  const to = (patch: Partial<ChatLook>) => (board: Board) => styleChat(board, patch);
  return (
    <>
      <Choices
        label={t('채팅 자리')}
        options={CORNERS.map((corner) => [corner[2], corner[2]] as const)}
        value={cornerOf(look, stage)?.[2]}
        onChoose={(name) => {
          const [side, end] = CORNERS.find((corner) => corner[2] === name)!;
          const { x, y } = placeChat(look, stage, side, end);
          onChange(to({ x, y }));
        }}
      />
      <Choices
        label={t('보이는 줄 수')}
        options={ROWS}
        value={look.rows}
        onChoose={(rows) => onChange(to(reshapeChat(look, { rows }, stage)))}
      />
      <Slider
        label={t('채팅 크기')}
        value={look.size}
        min={28}
        max={72}
        reset={CHAT_LOOK.size}
        onSlide={(size) => onSlide(to(reshapeChat(look, { size }, stage)))}
        onDone={onDone}
      />
      <Slider
        label={t('먼저 띄우기')}
        value={look.earlyMs / 1_000}
        min={0}
        max={10}
        step={0.5}
        show={(seconds) => t('{0}초', seconds)}
        reset={CHAT_LOOK.earlyMs / 1_000}
        onSlide={(seconds) => onSlide(to({ earlyMs: seconds * 1_000 }))}
        onDone={onDone}
      />
      <p className="muted">{t('채팅은 장면이 지나고 몇 초 뒤에 올라와서, 그만큼 먼저 띄워요.')}</p>
    </>
  );
}

interface LinesProps extends Pick<Props, 'clock' | 'onSeek' | 'onWrite'> {
  placed: PlacedClip;
  lines: PlacedLine[];
  isLoading: boolean;
  /** 이 장면에 띄웠는지. 띄우지 않았으면 숨길 것도 없다 */
  isShown: boolean;
  onHide: (atMs: number) => void;
}

function Lines({ placed, lines, isLoading, isShown, clock, onHide, onSeek, onWrite }: LinesProps) {
  const { fromMs } = placed;
  const now = useClock(clock, (ms) => lines.findLast((l) => l.editMs <= ms)?.atMs ?? null);
  if (isLoading) return <p className="muted">{t('채팅을 불러오는 중이에요.')}</p>;
  if (lines.length === 0) return <p className="muted">{t('이 장면에는 띄울 채팅이 없어요.')}</p>;
  return (
    <>
      <ol aria-label={t('올라온 채팅')}>
        {lines.map(({ atMs, editMs, text, isHidden }) => {
          const startMs = Math.max(editMs, fromMs);
          return (
            <li
              key={atMs}
              aria-current={atMs === now || undefined}
              data-hidden={isHidden || undefined}
            >
              <button type="button" className="line" onClick={() => onSeek(startMs)}>
                <span className="number">{formatClock(startMs, true)}</span>
                <span>{text}</span>
              </button>
              <IconButton
                icon="text"
                label={t('{0} 글자로 넣기', text)}
                onClick={() => onWrite(text, startMs)}
              />
              {isShown && (
                <IconButton
                  icon={isHidden ? 'unseen' : 'seen'}
                  label={`${text} ${isHidden ? t('다시 보이기') : t('숨기기')}`}
                  onClick={() => onHide(atMs)}
                />
              )}
            </li>
          );
        })}
      </ol>
      <p className="muted">
        {t('쓴 사람의 이름은 나오지 않아요. 주소나 거친 말이 든 채팅은 빼 두었어요.')}
      </p>
    </>
  );
}
