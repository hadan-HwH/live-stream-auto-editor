import { t } from '@/core/language';
import type { AiReason } from '@/core/ai';
import type { FindProblem, VideoProblem } from '@/core/api';
import type { MemeCard } from '@/core/meme';

/** 방송을 찾지 못한 이유를 화면에 쓰는 말 */
export const PROBLEMS: Record<Exclude<FindProblem, 'stopped'>, string> = {
  empty: t('다시보기 링크를 넣어 주세요.'),
  live: t('방송 중인 링크예요. 방송이 끝나고 다시보기가 올라오면 그 링크를 넣어 주세요.'),
  clip: t('클립이나 쇼츠 같은 짧은 영상이에요. 방송 다시보기 링크를 넣어 주세요.'),
  unknown: t('다시보기 링크가 아니에요. 치지직, SOOP, 유튜브의 다시보기 주소를 넣어 주세요.'),
  notFound: t('이 다시보기를 찾을 수 없어요. 지워졌거나, 비공개이거나, 멤버십 전용일 수 있어요.'),
  adult: t('성인 인증이 필요한 방송은 아직 안 돼요.'),
  chatOff: t('채팅 다시보기가 없는 영상이라 반응을 볼 수 없어요.'),
  offline: t('방송 사이트에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'),
  blocked: t('방송 사이트가 채팅을 보내 주지 않았어요. 잠시 뒤에 다시 눌러 주세요.'),
  unexpected: t('생각하지 못한 문제가 생겼어요. 다시 눌러도 안 되면 알려 주세요.'),
};

/** 영상 파일을 읽거나 자르지 못한 이유를 화면에 쓰는 말 */
export const VIDEO_PROBLEMS: Record<VideoProblem, string> = {
  missing: t('연결한 영상 파일이 그 자리에 없어요. 옮겼으면 다시 연결해 주세요.'),
  outside: t('연결한 영상 파일에 없는 장면이 있어요.'),
  noTool: t(
    '영상을 자르는 프로그램(FFmpeg)이 이 컴퓨터에 없어요. 터미널에서 brew install ffmpeg를 실행하고 다시 눌러 주세요.',
  ),
  unreadable: t('영상으로 읽을 수 없는 파일이에요. 다른 파일을 골라 주세요.'),
  otherVideo: t(
    '처음에 넣은 영상과 길이가 달라서 연결하지 않았어요. 다른 영상이면 첫 화면에서 새로 시작해 주세요.',
  ),
  taken: t('이미 다른 짤로 넣은 파일이에요. 다른 파일을 골라 주세요.'),
  noSpace: t('디스크에 남은 공간이 모자라요. 공간을 비우고 다시 눌러 주세요.'),
  failed: t('생각하지 못한 문제가 생겼어요. 다시 눌러도 안 되면 알려 주세요.'),
};

/** AI가 편집본을 고치지 못한 이유를 화면에 쓰는 말 */
export const AI_PROBLEMS: Record<AiReason, string> = {
  noKey: t('API 키를 넣어 주세요.'),
  badKey: t('API 키가 맞지 않아요. 키를 다시 확인해 주세요.'),
  noCredit: t('그 계정에 충전한 돈이나 쓸 수 있는 한도가 남아 있지 않아요.'),
  badModel: t('그 모델을 찾을 수 없어요. AI 설정에서 모델을 다시 골라 주세요.'),
  noTools: t('이 모델은 편집 기능을 쓸 수 없어요. AI 설정에서 다른 모델을 골라 주세요.'),
  tooLong: t('보낼 글이 이 모델이 읽을 수 있는 길이를 넘었어요. 다른 모델을 골라 주세요.'),
  busy: t('AI 쪽이 지금 바빠요. 잠시 뒤에 다시 눌러 주세요.'),
  offline: t('AI에 연결하지 못했어요. 인터넷과 주소를 확인하고 다시 눌러 주세요.'),
  refused: t('AI가 이 부탁은 할 수 없다고 했어요.'),
  endless: t('AI가 끝내지 못하고 계속 고치기만 해서 그만뒀어요. 부탁을 나눠서 해 보세요.'),
  stopped: t('멈췄어요.'),
  failed: t('생각하지 못한 문제가 생겼어요.'),
};

export const unreadableFiles = (names: string[]) =>
  t('{0} 파일은 읽을 수 없어요.', names.join(', '));

/** 찾은 짤이 없을 때 쓰는 말. 그런 말을 하지 않은 것인지, 받아쓴 말이 없는 것인지 알려준다 */
export function noMemeFound(memes: MemeCard[], query: string): string {
  const unheard = memes.filter((meme) => !meme.said).length;
  const text = t('‘{0}’로 찾은 짤이 없어요.', query.trim());
  if (unheard === 0) return text;
  return t('{0} 받아쓴 말이 없는 짤 {1}개는 이름, 태그, 방송으로만 찾았어요.', text, unheard);
}
