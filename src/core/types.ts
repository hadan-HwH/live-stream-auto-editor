import type { Language } from './language';
import type { Row } from './people';
import type { Origin } from './replay-link';

/** 구간. 시작은 포함하고 끝은 포함하지 않는다 */
export interface Span {
  startMs: number;
  endMs: number;
}

export type ChatKind = 'chat' | 'donation' | 'subscription' | 'gift' | 'system';

export interface ChatMessage {
  /** 다시보기 시작부터 잰 시각 */
  atMs: number;
  kind: ChatKind;
  text: string;
  /** 이 방송 안에서만 쓰는 시청자 번호 */
  userNo: number;
}

export interface Broadcast {
  id: number;
  platform: Origin;
  /** 다시보기 번호. 영상 파일로 시작한 방송은 앱이 정한 값이다 */
  videoNo: string;
  title: string;
  /** 누구의 방송인지. 영상 파일로 시작하고 아직 적지 않았으면 제목과 같다 */
  channel: string;
  /** 방송을 시작한 시각(ISO 8601). 모르면 null */
  startedAt: string | null;
  durationMs: number;
  /** 방송에서 쓰는 말. 받아쓰기와 반응 세기가 이것을 따른다 */
  language: Language;
  /** 채팅을 끝까지 받았으면 ready, 중간에 막혔으면 partial */
  chatStatus: 'partial' | 'ready';
  /** 채팅을 어디까지 받았는지 */
  chatUntilMs: number;
}

export interface BroadcastSummary extends Broadcast {
  pickedCount: number;
}

/** 채팅이 튀어서 뽑힌 이유 하나: "채팅 84명, 평소 31명", "ㅋㅋ 56명, 평소 3명" */
export interface ChatReason {
  /** all은 채팅을 친 사람 모두, word는 유행어다 */
  reaction: Row | 'word';
  /** 유행어. word일 때만 있다 */
  word?: string;
  people: number;
  usual: number;
  /** 이 반응이 튄 시각 */
  atMs: number;
}

/** 방송인이 크게 말해서 뽑힌 이유: "목소리 9dB 크게" */
export interface VoiceReason {
  reaction: 'voice';
  /** 앞뒤 10분에 한 말보다 몇 dB 큰지 */
  louderDb: number;
  /** 가장 크게 말하기 시작한 시각 */
  atMs: number;
}

/** 후보로 뽑힌 이유 하나 */
export type Reason = ChatReason | VoiceReason;

export interface Candidate extends Span {
  /** 가장 세게 튄 시각 */
  peakMs: number;
  /** 센 순서. 말로 찾은 장면은 비어 있고, 목소리로 찾은 장면은 목소리 하나뿐이다 */
  reasons: Reason[];
}

/** 사람의 판단: 아직 안 봄, 고름, 버림 */
export type Verdict = 'unseen' | 'picked' | 'dropped';

export interface JudgedCandidate extends Candidate {
  /** 고르거나 버려서 저장한 후보에만 있다 */
  id?: number;
  verdict: Verdict;
  /** 사람이 고친 시작과 끝. 고친 적이 없으면 비어 있다 */
  scene?: Span;
  /** 이 후보에서 저장한 짤의 수 */
  memeCount?: number;
}

/** 목록에 보여주는 후보 */
export interface ListedCandidate extends JudgedCandidate {
  samples: string[];
}
