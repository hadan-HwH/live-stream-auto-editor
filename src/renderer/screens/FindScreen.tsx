import { t, type Language } from '@/core/language';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BroadcastView, VideoProblem } from '@/core/api';
import { isFromVoice } from '@/core/candidates';
import type { MemeLabel } from '@/core/meme';
import { isReplay, originName, replayUrl } from '@/core/replay-link';
import { isSameLength, reachOf, toFileMs } from '@/core/source';
import { formatDate, formatLength, formatTime } from '@/core/time';
import {
  applyUpdate,
  candidateAt,
  progressOf,
  sceneFrom,
  toLines,
  wordsInReplay,
} from '@/core/transcript';
import type { ChatReason, ListedCandidate, Span, Verdict } from '@/core/types';
import { findLoud, listPlaces } from '@/core/voice';
import { AlignForm } from '../components/AlignForm';
import { CandidateList } from '../components/CandidateList';
import { ChannelField } from '../components/ChannelField';
import { FilePlayer } from '../components/FilePlayer';
import { FindStatus } from '../components/FindStatus';
import { MemeForm } from '../components/MemeForm';
import { ReactionTimeline } from '../components/ReactionTimeline';
import { ReplayPanel } from '../components/ReplayPanel';
import { SceneEditor } from '../components/SceneEditor';
import { SpeechPanel } from '../components/SpeechPanel';
import { Tabs } from '../components/Tabs';
import { VoicePanel } from '../components/VoicePanel';
import { VIDEO_PROBLEMS } from '../problems';
import { labelOf, noticeOf, voiceNoticeOf, type SpeechNotice } from '../speech-notice';
import { useFind } from '../use-find';
import { usePlayer } from '../use-player';
import { useSaveMeme } from '../use-save-meme';
import { useShortcuts } from '../use-shortcuts';
import { sourceUrl } from '../video-url';

/** 센 순서로 번호를 붙인 후보 */
export type RankedCandidate = ListedCandidate & { rank: number };
export type Order = 'strong' | 'time';

type TabName = 'candidates' | 'voice' | 'speech';

interface Props {
  id: number;
  onBack: () => void;
  onOpenEdit: (id: number) => void;
  /** 이 방송인의 칸을 맨 위에 두고 보관함을 연다 */
  onOpenLibrary: (channel: string) => void;
}

export function FindScreen({ id, onBack, onOpenEdit, onOpenLibrary }: Props) {
  const [view, setView] = useState<BroadcastView | null>(null);
  const [tab, setTab] = useState<TabName | null>(null);
  const [reaction, setReaction] = useState<ChatReason['reaction'] | null>(null);
  const [order, setOrder] = useState<Order>('strong');
  const [selected, setSelected] = useState<number | null>(null);
  const [linkProblem, setLinkProblem] = useState<VideoProblem | null>(null);
  /** 앱이 재생하지 못한 파일. 자르는 것은 된다 */
  const [unplayable, setUnplayable] = useState<string | null>(null);
  const [isLengthOff, setLengthOff] = useState(false);
  /** 시작을 맞추는 중이면, 맞추기 시작할 때 보이던 장면의 시각 */
  const [aligningMs, setAligningMs] = useState<number | null>(null);

  const load = useCallback(async () => {
    const opened = await window.lorecut.open(id);
    if (opened) setView(opened);
  }, [id]);
  useEffect(() => void load(), [load]);
  useEffect(
    () =>
      window.lorecut.onTranscriptUpdate((update) => {
        if (update.broadcastId !== id) return;
        setView((now) => now && { ...now, transcript: applyUpdate(now.transcript, update) });
        if (update.problem === 'missing') void load(); // 연결한 파일이 그사이에 없어졌다
      }),
    [id, load],
  );
  const finding = useFind(() => void load());
  const { saving, save, clear } = useSaveMeme(id);

  const source = view?.source;
  const file = source?.status === 'linked' && source.path !== unplayable ? source : undefined;
  const player = usePlayer(id, file);
  useShortcuts({ Space: player.toggle });

  const saved = view?.candidates;
  const ranked = useMemo(() => numbered((saved ?? []).filter((c) => !isFromVoice(c))), [saved]);
  const shown = useMemo(() => {
    const kept = ranked.filter((c) => !reaction || c.reasons.some((r) => r.reaction === reaction));
    return inOrder(kept, order);
  }, [ranked, reaction, order]);

  const pieces = view?.transcript.pieces;
  const durationMs = view?.broadcast.durationMs;
  /** 방송인이 한 말. 시각은 방송의 시각이다 */
  const words = useMemo(
    () => (pieces && source && durationMs ? wordsInReplay(pieces, source, durationMs) : []),
    [pieces, source, durationMs],
  );
  const lines = useMemo(() => toLines(words), [words]);
  /** 방송인이 평소보다 크게 말한 곳 */
  const loud = useMemo(
    () => (source && durationMs ? findLoud(words, reachOf(durationMs, source)) : []),
    [words, source, durationMs],
  );
  const { places, coveredCount } = useMemo(() => {
    const listed = listPlaces(loud, saved ?? []);
    return { places: numbered(listed.shown), coveredCount: listed.coveredCount };
  }, [loud, saved]);

  if (!view) return null;
  const { broadcast, chatCount, chatterCount, transcript } = view;
  /** 영상 파일로 시작한 방송이면 채팅도 다시보기 페이지도 없다 */
  const hasReplay = isReplay(broadcast);
  const editing = [...ranked, ...places].find((c) => c.peakMs === selected);

  /** 후보를 고친다. 크게 말한 곳과 말로 만든 장면은 처음 고칠 때 후보에 넣는다. */
  const change = (
    candidate: ListedCandidate,
    to: (candidate: ListedCandidate) => Partial<ListedCandidate>,
  ) =>
    setView((now) => {
      if (!now) return now;
      const isSame = ({ peakMs }: ListedCandidate) => peakMs === candidate.peakMs;
      const { candidates } = now;
      const all = candidates.some(isSame) ? candidates : [...candidates, candidate];
      return { ...now, candidates: all.map((c) => (isSame(c) ? { ...c, ...to(c) } : c)) };
    });

  const playFrom = (atMs: number, candidate?: Pick<ListedCandidate, 'peakMs'>) => {
    if (candidate?.peakMs !== selected) clear();
    setSelected(candidate?.peakMs ?? null);
    player.play(atMs);
  };
  const play = (candidate: ListedCandidate) =>
    playFrom((candidate.scene ?? candidate).startMs, candidate);

  const judge = async (candidate: RankedCandidate, pressed: Verdict) => {
    const verdict = candidate.verdict === pressed ? 'unseen' : pressed;
    const savedId = await window.lorecut.judge(id, { ...unranked(candidate), verdict });
    change(candidate, () => ({ verdict, id: savedId }));
  };
  const trim = async (candidate: RankedCandidate, scene: Span) => {
    clear();
    change(candidate, () => ({ verdict: 'picked', scene }));
    const savedId = await window.lorecut.trim(id, unranked(candidate), scene);
    change(candidate, () => ({ id: savedId }));
  };
  /** 그 시각에 한 말로 장면을 만들어 고른다. 이미 후보가 있는 곳이면 그 후보를 연다. */
  const makeScene = async (atMs: number) => {
    const existing = candidateAt(view.candidates, atMs);
    if (existing) return play(existing);
    const made = { ...sceneFrom(atMs, reachOf(broadcast.durationMs, source)), samples: [] };
    const scene = { startMs: made.startMs, endMs: made.endMs };
    change(made, () => ({ scene }));
    playFrom(made.startMs, made);
    const savedId = await window.lorecut.trim(id, made, scene);
    change(made, () => ({ id: savedId }));
  };
  const saveMeme = async (candidate: RankedCandidate, label: MemeLabel) => {
    const { startMs, endMs } = candidate.scene ?? candidate;
    change(candidate, () => ({ verdict: 'picked', scene: { startMs, endMs } }));
    const result = await save(unranked(candidate), { ...label, startMs, endMs });
    if (result.ok) {
      change(candidate, ({ memeCount = 0 }) => ({
        id: result.candidateId,
        memeCount: memeCount + 1,
      }));
    } else if (result.reason === 'missing') {
      clear();
      void load();
    }
  };

  const link = async () => {
    const result = await window.lorecut.linkSource(id);
    if (!result) return;
    setLinkProblem(result.ok ? null : result.reason);
    if (!result.ok) return;
    clear();
    setUnplayable(null);
    setAligningMs(null);
    setLengthOff(
      result.source.offsetMs === 0 && !isSameLength(result.source, broadcast.durationMs),
    );
    setView((now) => now && { ...now, source: result.source });
  };
  const startAligning = () => {
    player.pause();
    setAligningMs(player.now());
  };
  const align = (replayMs: number) => {
    // 시각을 알아볼 수 있는 장면을 찾아 영상을 옮겼을 수도 있어서, 지금 보이는 장면으로 맞춘다.
    const offsetMs = toFileMs(source!, player.now()!) - replayMs;
    setView((now) => now && { ...now, source: { ...source!, offsetMs } });
    setAligningMs(null);
    setLengthOff(false);
    void window.lorecut.moveSource(id, offsetMs);
  };
  const failFile = () => {
    setUnplayable(source?.path ?? null);
    void load(); // 재생하다가 파일이 없어졌을 수도 있다
  };

  const progress = source && progressOf(transcript.pieces, source, broadcast.durationMs);
  const notice = noticeOf(transcript, source, progress, lines.length > 0);
  const voiceNotice = voiceNoticeOf(transcript, source, progress, lines.length > 0);
  const offered = (one: SpeechNotice | undefined) => {
    // 영상 파일로 시작했으면 그 파일이 있는 동안은 다른 파일로 바꿀 수 없다.
    const isStuck = !hasReplay && source?.status === 'linked' && one?.button?.action === 'link';
    return isStuck ? { text: one.text } : one;
  };
  const actions = {
    start: () => window.lorecut.startTranscript(id),
    stop: () => window.lorecut.stopTranscript(),
    link,
  };

  const openLibrary = () => onOpenLibrary(broadcast.channel);
  // 영상 파일로 시작했으면 고른 장면이 없어도 영상 전체로 편집을 시작한다.
  const canEdit = !hasReplay || view.hasEdit || view.candidates.some((c) => c.verdict === 'picked');
  const facts = [
    originName(broadcast.platform),
    hasReplay && broadcast.channel,
    broadcast.startedAt && formatDate(broadcast.startedAt),
    formatLength(broadcast.durationMs),
    hasReplay &&
      t(
        '채팅 {0}개({1}명)',
        chatCount.toLocaleString('ko-KR'),
        chatterCount.toLocaleString('ko-KR'),
      ),
  ];
  const chatTab = {
    name: 'candidates' as const,
    label: hasReplay ? t('후보') : t('말로 찾은 장면 {0}', ranked.length),
    panel: (
      <CandidateList
        all={ranked}
        shown={shown}
        hasChat={hasReplay}
        words={words}
        loud={loud}
        reaction={reaction}
        onReaction={setReaction}
        order={order}
        onOrder={setOrder}
        selected={selected}
        onPlay={play}
        onJudge={(candidate, verdict) => void judge(candidate, verdict)}
      />
    ),
  };
  const shownTab = tab ?? (hasReplay ? 'candidates' : 'voice');
  return (
    <main className="find">
      <header>
        <button type="button" onClick={onBack}>
          {t('방송 목록')}
        </button>
        <div className="heading">
          <h1>{broadcast.title}</h1>
          <p className="muted">
            {facts.filter(Boolean).join(' · ')}
            {!hasReplay && (
              <ChannelField
                key={broadcast.channel}
                broadcast={broadcast}
                onChange={(name) => void window.lorecut.setChannel(id, name).then(load)}
              />
            )}
            <label className="spoken">
              {t('방송 언어')}
              <select
                value={broadcast.language}
                title={
                  hasReplay
                    ? t('받아쓰기와 채팅 반응 찾기가 이 언어에 맞춰져요.')
                    : t('받아쓰기가 이 언어에 맞춰져요.')
                }
                onChange={(event) =>
                  void window.lorecut.setSpoken(id, event.target.value as Language).then(load)
                }
              >
                <option value="ko">{t('한국어')}</option>
                <option value="en">{t('영어')}</option>
              </select>
            </label>
          </p>
        </div>
        {hasReplay && broadcast.chatStatus === 'partial' && !finding.running && (
          <p className="notice" role="status">
            {t(
              '채팅을 {0}까지만 받았어요. 그 뒤는 후보에 없어요.',
              formatTime(broadcast.chatUntilMs),
            )}
            <button type="button" onClick={() => void finding.find(replayUrl(broadcast))}>
              {t('다시 받기')}
            </button>
          </p>
        )}
        {source?.status === 'missing' && (
          <p className="notice" role="status">
            <span>{t('연결한 영상 파일({0})이 그 자리에 없어요.', nameOf(source.path)!)}</span>
            <button type="button" onClick={() => void link()}>
              {t('다시 연결')}
            </button>
          </p>
        )}
        {source?.status === 'linked' && !file && (
          <p className="notice" role="status">
            {hasReplay
              ? t(
                  '앱에서 재생할 수 없는 영상이라 인터넷 다시보기로 보여 드려요. 짤로 저장하는 건 돼요.',
                )
              : t(
                  '앱에서 재생할 수 없는 영상이에요. 장면을 찾고 짤로 저장하는 건 돼요. MP4로 바꿔 넣으면 보면서 고를 수 있어요.',
                )}
          </p>
        )}
        {file && isLengthOff && aligningMs === null && (
          <p className="notice" role="status">
            {t('영상 파일의 길이가 방송과 달라요. 장면이 안 맞으면 시작을 맞춰 주세요.')}
            <button type="button" onClick={startAligning}>
              {t('시작 맞추기')}
            </button>
          </p>
        )}
        <button type="button" onClick={openLibrary}>
          {t('짤 보관함')}
        </button>
        <button
          type="button"
          className="primary"
          disabled={!canEdit}
          title={canEdit ? undefined : t('먼저 장면을 하나 이상 골라 주세요')}
          onClick={() => void window.lorecut.startEdit(id).then(onOpenEdit)}
        >
          {t('편집하기')}
        </button>
        <FindStatus {...finding} />
        {linkProblem && (
          <p className="problem" role="alert">
            {VIDEO_PROBLEMS[linkProblem]}
          </p>
        )}
      </header>
      <section className="finds">
        <Tabs
          label={t('장면을 찾는 방법')}
          shown={shownTab}
          onShow={setTab}
          tabs={[
            ...(hasReplay ? [chatTab] : []),
            {
              name: 'voice',
              label: places.length > 0 ? t('목소리 {0}', places.length) : t('목소리'),
              panel: (
                <VoicePanel
                  all={places}
                  shown={inOrder(places, order)}
                  coveredCount={coveredCount}
                  words={words}
                  notice={offered(voiceNotice)}
                  progress={progress}
                  isRunning={transcript.isRunning}
                  onAction={(action) => void actions[action]()}
                  order={order}
                  onOrder={setOrder}
                  selected={selected}
                  onPlay={play}
                  onJudge={(candidate, verdict) => void judge(candidate, verdict)}
                />
              ),
            },
            {
              name: 'speech',
              label: labelOf(transcript, progress),
              panel: (
                <SpeechPanel
                  lines={lines}
                  notice={offered(notice)}
                  progress={progress}
                  isRunning={transcript.isRunning}
                  onAction={(action) => void actions[action]()}
                  onPlay={playFrom}
                  onMakeScene={(atMs) => void makeScene(atMs)}
                />
              ),
            },
            ...(!hasReplay && ranked.length > 0 ? [chatTab] : []),
          ]}
        />
        {/* 후보 탭을 보고 있어도 받아쓰기가 시작되고 끝난 것을 읽어 준다. */}
        <p className="only-read" role="status">
          {notice?.text ?? (progress?.isDone && t('말을 모두 글로 옮겼어요.'))}
        </p>
      </section>
      <ReplayPanel
        state={player.state}
        hasReplay={hasReplay}
        video={
          file && (
            <FilePlayer
              key={file.path}
              ref={player.video}
              url={sourceUrl(id, file.path)}
              firstMs={file.firstMs}
              startMs={toFileMs(file, player.resumeMs)}
              hidden={!player.onFile}
              onState={player.setFileState}
              onFail={failFile}
            />
          )
        }
        align={
          player.onFile &&
          aligningMs !== null && (
            <AlignForm shownMs={aligningMs} onAlign={align} onClose={() => setAligningMs(null)} />
          )
        }
      >
        {source?.status === 'linked' && (
          <span className="file-name muted" title={source.path}>
            {nameOf(source.path)}
          </span>
        )}
        {hasReplay && player.onFile && (
          <button type="button" onClick={startAligning}>
            {t('시작 맞추기')}
          </button>
        )}
        {(hasReplay || !file) && (
          <button type="button" onClick={() => void link()}>
            {source?.status === 'linked' ? t('다른 파일') : t('영상 파일 연결')}
          </button>
        )}
        {hasReplay && (
          <button
            type="button"
            onClick={() =>
              void window.lorecut.openInBrowser(id, player.state.atMs ?? player.askedMs)
            }
          >
            {t('브라우저로 열기')}
          </button>
        )}
      </ReplayPanel>
      {editing ? (
        <SceneEditor
          key={editing.peakMs}
          candidate={editing}
          scene={editing.scene ?? editing}
          durationMs={broadcast.durationMs}
          player={player}
          onTrim={(scene) => void trim(editing, scene)}
        >
          <MemeForm
            title={broadcast.title}
            candidate={editing}
            scene={editing.scene ?? editing}
            source={source}
            saving={saving}
            onSave={(label) => void saveMeme(editing, label)}
            onSaveAgain={clear}
            onLink={() => void link()}
            onOpenLibrary={openLibrary}
          />
        </SceneEditor>
      ) : (
        <p className="editor muted">
          {shownTab === 'speech' && lines.length > 0
            ? t('‘장면 만들기’를 누르면 여기서 시작과 끝을 고치고 짤로 저장할 수 있어요.')
            : t('장면을 누르면 여기서 시작과 끝을 고치고 짤로 저장할 수 있어요.')}
        </p>
      )}
      {hasReplay && (
        <ReactionTimeline
          view={view}
          candidates={shown}
          selected={selected}
          atMs={player.state.atMs}
          onPlay={play}
          onPlayFrom={playFrom}
        />
      )}
    </main>
  );
}

const numbered = (candidates: ListedCandidate[]) =>
  candidates.map((c, i): RankedCandidate => ({ ...c, rank: i + 1 }));
const inOrder = (candidates: RankedCandidate[], order: Order) =>
  order === 'time' ? candidates.toSorted((a, b) => a.startMs - b.startMs) : candidates;
const nameOf = (path: string) => path.split(/[/\\]/).at(-1);
const unranked = ({ rank: _, ...candidate }: RankedCandidate) => candidate;
