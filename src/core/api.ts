import type { AiDraft, AiFailure, AiProvider, AiView } from './ai';
import type { Language } from './language';
import type { Analysis } from './analyze';
import type { ChatLine } from './chat-overlay';
import type { Board, EditSummary, Edit, MediaFile, Short } from './edit';
import type { FileMeme, MemeCard, MemeDraft, MemeLabel } from './meme';
import type { Pane } from './panes';
import type { LinkProblem } from './replay-link';
import type { Source } from './source';
import type { Transcript, TranscriptUpdate, Word } from './transcript';
import type { Broadcast, BroadcastSummary, JudgedCandidate, Reason, Span } from './types';

// 화면(renderer)과 프로그램(main)이 주고받는 것

export type ReplayProblem =
  'live' | 'clip' | 'notFound' | 'adult' | 'chatOff' | 'offline' | 'blocked';
export type FindProblem = LinkProblem | ReplayProblem | 'stopped' | 'unexpected';
export type FindResult = { ok: true; id: number } | { ok: false; reason: FindProblem };

/** 영상 파일을 읽거나 자르거나 잇지 못한 이유 */
export type VideoProblem =
  'missing' | 'outside' | 'noTool' | 'unreadable' | 'otherVideo' | 'taken' | 'noSpace' | 'failed';
export type VideoResult<T> = ({ ok: true } & T) | { ok: false; reason: VideoProblem };

export interface FindProgress {
  title: string;
  untilMs: number;
  durationMs: number;
}

/** 찾기 화면 하나를 그리는 데 필요한 것 */
export interface BroadcastView extends Analysis {
  broadcast: Broadcast;
  chatCount: number;
  chatterCount: number;
  /** 방송에 연결한 영상 파일 */
  source?: Source;
  /** 연결한 파일에서 방송인이 한 말 */
  transcript: Transcript;
  /** 이 방송으로 만든 편집본이 있는지 */
  hasEdit: boolean;
}

/** 찾기에서 고른 장면. 시작과 끝을 고쳤으면 고친 구간이다 */
export interface PickedScene extends Span {
  /** 후보의 id */
  id: number;
  reasons: Reason[];
}

/** 편집에 쓸 장면을 고른 방송 */
export interface EditBroadcast extends Pick<Broadcast, 'id' | 'title' | 'channel' | 'durationMs'> {
  source?: Source;
  /** 방송 순서대로 */
  scenes: PickedScene[];
  /** 영상 파일로 시작했는지. 고른 장면이 없어도 영상 전체를 넣을 수 있다 */
  isVideo?: boolean;
  /** 같은 채널에서 게임과 캠을 마지막으로 나눠 놓은 배치 */
  panes?: Pane[];
}

/** 편집 화면 하나를 그리는 데 필요한 것 */
export interface EditView {
  edit: Edit;
  /** 편집본을 시작한 방송이 맨 앞이다 */
  broadcasts: EditBroadcast[];
  memes: MemeCard[];
  /** 파일로 넣은 짤과 공용 밈 */
  fileMemes: FileMeme[];
  /** 컴퓨터에서 가져온 파일. 최근에 넣은 것부터 */
  files: MediaFile[];
  /** 마지막으로 뽑은 숏츠. 파일이 그 자리에 없으면 비어 있다 */
  short?: Short;
}

/** 뽑을 영상의 모양 */
export interface MakeChoice {
  /** 화면의 짧은 쪽 */
  shortSide: 720 | 1080 | 1440 | 2160;
  fps: 30 | 60;
  quality: 'high' | 'normal' | 'small';
}

/** 뽑을 편집본의 모습. 글자를 그린 뒤에 편집본을 고쳐도 섞이지 않게 함께 준다 */
export interface ToMake {
  board: Board;
  letters?: LetterPictures;
}

/** 화면이 글자와 채팅을 그린 그림(PNG). 그림은 모두 크기가 같다 */
export interface LetterPictures {
  left: number;
  top: number;
  blank: Uint8Array;
  pictures: (Span & { png: Uint8Array })[];
}

/** 자막과 대본을 만들 말 */
export interface Speech {
  /** 시각은 방송의 시각이다 */
  words: Word[];
  /** 방송의 어디까지 받아썼는지 */
  untilMs: number;
  isRunning: boolean;
  /** 얼마나 받아썼는지. 100이면 다 했다 */
  percent: number;
}

/** AI가 부탁을 끝낸 결과. 바꾼 것이 없으면 board가 비어 있다 */
export type AiAnswer = { ok: true; board?: Board; reply: string } | AiFailure;
export type AiModels = { ok: true; models: string[] } | AiFailure;

export type ClipKind = 'source' | 'meme' | 'file';

export interface ReplayState {
  status: 'closed' | 'loading' | 'ad' | 'playing' | 'paused' | 'failed';
  /** 재생 중인 시각. 광고 중이면 광고가 끝나고 재생할 시각 */
  atMs: number | null;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LoreCutApi {
  broadcasts(): Promise<BroadcastSummary[]>;
  /** 링크의 방송에서 채팅을 받아 후보를 뽑는다 */
  find(link: string): Promise<FindResult>;
  stopFinding(): Promise<void>;
  onFindProgress(listener: (progress: FindProgress) => void): () => void;
  /** 영상 파일을 고르는 창을 열어 방송을 만들고, 받아쓰기를 시작한다. 고르지 않고 닫으면 undefined */
  startFromVideo(): Promise<VideoResult<{ id: number }> | undefined>;
  /** 영상 파일로 시작한 방송이 누구의 것인지 적는다. 비우면 적지 않은 것이 된다 */
  setChannel(broadcastId: number, channel: string): Promise<void>;
  open(id: number): Promise<BroadcastView | undefined>;
  /** 후보를 고르거나 버린다. 저장한 후보의 id를 돌려준다 */
  judge(broadcastId: number, candidate: JudgedCandidate): Promise<number | undefined>;
  /** 후보의 시작과 끝을 고친다. 고친 후보는 고른 것이 된다. 저장한 후보의 id를 돌려준다 */
  trim(broadcastId: number, candidate: JudgedCandidate, scene: Span): Promise<number>;

  /** 영상 파일을 고르는 창을 열어 방송에 연결하고, 받아쓰기를 시작한다. 고르지 않고 닫으면 undefined */
  linkSource(broadcastId: number): Promise<VideoResult<{ source: Source }> | undefined>;
  /** 다시보기가 시작하는 순간이 파일의 어디인지 고친다 */
  moveSource(broadcastId: number, offsetMs: number): Promise<void>;

  /** 방송인의 말을 글로 옮긴다. 하다가 멈췄으면 이어서 하고, 다른 방송을 하고 있었으면 그것을 멈춘다 */
  startTranscript(broadcastId: number): Promise<void>;
  /** 방송에서 쓰는 말을 바꾼다. 받아쓰는 중이면 멈춘다 */
  setSpoken(broadcastId: number, language: Language): Promise<void>;
  stopTranscript(): Promise<void>;
  /** 시작하거나, 조각 하나가 끝나거나, 멈추거나, 실패할 때마다 알려준다 */
  onTranscriptUpdate(listener: (update: TranscriptUpdate) => void): () => void;
  /** 클립보드에 글을 넣는다 */
  copyText(text: string): Promise<void>;

  /** 연결한 영상 파일에서 구간을 잘라 보관함에 넣는다 */
  saveMeme(
    broadcastId: number,
    candidate: JudgedCandidate,
    draft: MemeDraft,
  ): Promise<VideoResult<{ id: number; candidateId: number }>>;
  /** 얼마나 저장했는지 0에서 1까지 알려준다 */
  onSaveProgress(listener: (ratio: number) => void): () => void;
  memes(): Promise<MemeCard[]>;
  showMeme(id: number): Promise<void>;
  /** 짤에 적은 것을 고친다. 이름을 고치면 파일 이름도 바꾼다. 바꾸지 못하면 아무것도 고치지 않고 실패한다 */
  changeMeme(id: number, label: MemeLabel): Promise<void>;
  /** 추천에서 빼거나 다시 넣는다 */
  muteMeme(id: number, isMuted: boolean): Promise<void>;
  /** 짤 파일을 휴지통으로 보내고 보관함에서 뺀다 */
  deleteMeme(id: number): Promise<void>;

  /** 파일로 넣은 짤과 공용 밈 */
  fileMemes(): Promise<FileMeme[]>;
  /** 파일을 짤로 넣는다. paths가 없으면 고르는 창을 연다. 닫으면 undefined */
  addFileMemes(
    place: Pick<FileMeme, 'channel' | 'entry'>,
    paths?: string[],
  ): Promise<{ added: number[]; failed: string[] } | undefined>;
  changeFileMeme(id: number, label: MemeLabel): Promise<void>;
  muteFileMeme(id: number, isMuted: boolean): Promise<void>;
  /** 옮긴 파일을 고르는 창을 열어 다시 잇는다. 닫으면 undefined */
  findFileMeme(id: number): Promise<VideoResult<object> | undefined>;
  /** 보관함에서 뺀다. 파일은 지우지 않는다 */
  removeFileMeme(id: number): Promise<void>;
  showFileMeme(id: number): Promise<void>;

  /** 편집본. 최근에 고친 것부터 */
  edits(): Promise<EditSummary[]>;
  /** 그 방송으로 하던 편집본의 id. 없으면 고른 장면을 깔아 새로 만든다 */
  startEdit(broadcastId: number): Promise<number>;
  /** 그 방송으로 빈 편집본을 하나 더 만든다 */
  startNewEdit(broadcastId: number): Promise<number>;
  openEdit(id: number): Promise<EditView | undefined>;
  saveEdit(id: number, edit: Pick<Edit, 'name'> & Board): Promise<void>;
  deleteEdit(id: number): Promise<void>;
  /** 컴퓨터의 파일을 편집에 쓸 수 있게 넣는다. paths가 없으면 고르는 창을 연다. 닫으면 undefined */
  addFiles(paths?: string[]): Promise<{ added: MediaFile[]; failed: string[] } | undefined>;
  /** 끌어다 놓은 파일의 위치 */
  pathOf(file: File): string;
  /** 목록에서 뺀다. 파일은 지우지 않는다 */
  removeFile(id: number): Promise<void>;
  speech(broadcastId: number): Promise<Speech>;
  /** 화면에 띄울 만한 채팅. 누가 썼는지는 넘기지 않는다 */
  chat(broadcastId: number): Promise<ChatLine[]>;
  /** 원본의 block번째 10초의 소리 크기. 1초에 100개씩, 0에서 255까지 */
  loudness(kind: ClipKind, id: number, block: number): Promise<Uint8Array>;
  /** 숏츠 폴더에 그림이나 자막 파일을 저장하고 Finder에서 보여준다 */
  saveBeside(name: string, kind: 'png' | 'srt', content: Uint8Array): Promise<void>;
  /** 편집본을 MP4로 뽑는다. 그만두면 undefined */
  makeShort(
    editId: number,
    choice: MakeChoice,
    what: ToMake,
  ): Promise<VideoResult<{ short: Short }> | undefined>;
  stopShort(): Promise<void>;
  /** 얼마나 뽑았는지 0에서 1까지 알려준다 */
  onShortProgress(listener: (ratio: number) => void): () => void;
  showShort(id: number): Promise<void>;

  /** 화면에 쓰는 말. 바꾸면 화면을 새로 고쳐야 보인다 */
  language: Language;
  setLanguage(language: Language): Promise<void>;

  /** 편집을 맡길 AI. 키는 넘기지 않고 있는지만 알린다 */
  ai(): Promise<AiView>;
  /** 적은 키로 쓸 수 있는 모델. 부탁은 보내지 않는다 */
  aiModels(draft: AiDraft): Promise<AiModels>;
  /** 키가 맞는지 확인하고 저장한다. 맞지 않으면 저장하지 않는다 */
  saveAi(draft: AiDraft): Promise<{ ok: true } | AiFailure>;
  /** 저장해 둔 키와 설정을 지운다 */
  forgetAi(provider: AiProvider): Promise<void>;
  /** 키를 만드는 곳을 브라우저로 연다 */
  openKeyPage(provider: AiProvider): Promise<void>;
  /** 고른 AI에 부탁을 보내 편집본을 고치게 한다. 편집본은 화면이 저장한다 */
  askAi(editId: number, prompt: string, board: Board): Promise<AiAnswer>;
  stopAi(): Promise<void>;

  /** 다시보기를 앱 안에서 그 시각부터 재생한다. untilMs가 있으면 거기서 멈춘다 */
  play(broadcastId: number, atMs: number, untilMs?: number): Promise<void>;
  pauseReplay(): void;
  /** 다시보기가 놓일 자리를 알려준다 */
  placeReplay(bounds: Bounds): void;
  closeReplay(): void;
  onReplayState(listener: (state: ReplayState) => void): () => void;
  openInBrowser(broadcastId: number, atMs: number): Promise<void>;
}
