import { t } from '@/core/language';
import type { Source } from '@/core/source';
import { formatTime } from '@/core/time';
import {
  measuredPieces,
  type Transcript,
  type TranscriptProblem,
  type TranscriptProgress,
} from '@/core/transcript';
import { VIDEO_PROBLEMS } from './problems';

/** 안내 옆 버튼이 하는 일: 받아쓰기, 멈추기, 영상 파일 연결하기 */
export type SpeechAction = 'start' | 'stop' | 'link';

export interface SpeechNotice {
  text: string;
  button?: { label: string; action: SpeechAction };
}

const START = { label: t('받아쓰기'), action: 'start' } as const;
const RESUME = { label: t('이어서 하기'), action: 'start' } as const;

const PROBLEMS: Record<TranscriptProblem, SpeechNotice> = {
  missing: {
    text: t('연결한 영상 파일이 그 자리에 없어요.'),
    button: { label: t('다시 연결'), action: 'link' },
  },
  noSound: {
    text: t('소리가 없는 영상이라 받아쓸 수 없어요.'),
    button: { label: t('다른 파일'), action: 'link' },
  },
  noYap: {
    text: t(
      '말을 글로 옮기는 프로그램(yap)이 이 컴퓨터에 없어요. 터미널에서 brew install yap을 실행하고 다시 눌러 주세요.',
    ),
    button: START,
  },
  noVoiceData: {
    text: t(
      '이 언어의 음성 자료를 macOS가 아직 다 받지 못했어요. 처음 한 번만 받아요. 인터넷을 확인하고 다시 눌러 주세요.',
    ),
    button: START,
  },
  oldSystem: { text: t('받아쓰기는 macOS 26부터 돼요.') },
  noTool: { text: VIDEO_PROBLEMS.noTool, button: START },
  noSpace: { text: VIDEO_PROBLEMS.noSpace, button: RESUME },
  failed: {
    text: t('받아쓰다가 문제가 생겼어요. 받아쓴 데까지는 남아 있어요.'),
    button: RESUME,
  },
};

const NOT_MEASURED: SpeechNotice = {
  text: t(
    '목소리가 얼마나 컸는지 재기 전에 받아쓴 방송이에요. 다시 받아쓰면 크게 말한 곳을 찾아 드려요.',
  ),
  button: { label: t('다시 받아쓰기'), action: 'start' },
};

/** 받아쓰기가 지금 어떤지와 할 수 있는 일. 다 받아썼으면 알릴 것이 없다. */
export function noticeOf(
  { pieces, isRunning, problem }: Transcript,
  source: Source | undefined,
  progress: TranscriptProgress | undefined,
  hasLines: boolean,
): SpeechNotice | undefined {
  if (!source || !progress) {
    return {
      text: t(
        '영상 파일을 연결하면 방송에서 한 말을 글로 옮겨요. 인터넷으로 보내지 않고 이 컴퓨터에서 해요.',
      ),
      button: { label: t('영상 파일 연결'), action: 'link' },
    };
  }
  if (isRunning) {
    return { text: t('말을 글로 옮기고 있어요.'), button: { label: t('멈추기'), action: 'stop' } };
  }
  if (source.status === 'missing' || problem === 'missing') {
    return hasLines ? undefined : PROBLEMS.missing;
  }
  if (problem) return PROBLEMS[problem];
  if (progress.isDone) {
    return hasLines ? undefined : { text: t('이 영상에서는 말을 찾지 못했어요.') };
  }
  if (pieces.length === 0)
    return { text: t('방송에서 한 말을 글로 옮길 수 있어요.'), button: START };
  return { text: t('{0}까지 받아썼어요.', formatTime(progress.untilMs)), button: RESUME };
}

/** 목소리 탭에서 알릴 것. 받아쓰면서 크기를 재므로, 지금 어떤지와 할 수 있는 일은 말 탭과 같다. */
export function voiceNoticeOf(
  transcript: Transcript,
  source: Source | undefined,
  progress: TranscriptProgress | undefined,
  hasLines: boolean,
): SpeechNotice | undefined {
  const { pieces, isRunning, problem } = transcript;
  const notice = noticeOf(transcript, source, progress, hasLines);
  const withText = (text: string) => ({ ...notice, text });
  if (!source) {
    return withText(
      t(
        '영상 파일을 연결하면 방송인이 평소보다 크게 말한 곳을 찾아요. 채팅이 조용한 방송에서도 나와요.',
      ),
    );
  }
  if (isRunning) return withText(t('말을 글로 옮기면서 크게 말한 곳을 찾고 있어요.'));
  const isMeasured = measuredPieces(pieces).length === pieces.length;
  if (source.status === 'missing' && !(isMeasured && progress?.isDone)) return PROBLEMS.missing;
  if (!isMeasured && !problem) return NOT_MEASURED;
  if (pieces.length === 0 && !problem && notice?.button === START) {
    return withText(t('말을 글로 옮기면서 크게 말한 곳을 찾을 수 있어요.'));
  }
  return notice;
}

/** 말 탭의 이름. 받아쓰는 중이거나 하다가 멈췄으면 그것도 적는다. */
export function labelOf(
  { pieces, isRunning, problem }: Transcript,
  progress: TranscriptProgress | undefined,
): string {
  if (!progress) return t('말');
  if (isRunning) return t('말 {0}%', progress.percent);
  const isPartial = pieces.length > 0 && !progress.isDone;
  return problem || isPartial ? t('말 · 멈춤') : t('말');
}
