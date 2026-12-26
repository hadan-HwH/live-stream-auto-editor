import { t } from '@/core/language';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { AiView } from '@/core/ai';
import type { MakeChoice, ToMake } from '@/core/api';
import {
  addClips,
  addEffects,
  addLaid,
  addText,
  boardMs,
  clipOf,
  copyItems,
  cutSide,
  detachSound,
  edgesOf,
  freeze,
  idsOn,
  keepCopied,
  liftClip,
  moveItem,
  OVER_FRAMING,
  pasteItems,
  patchClips,
  patchEffects,
  patchTexts,
  placeOf,
  putClips,
  removeItems,
  retypeText,
  setCanvas,
  settleClip,
  splitItems,
  trackOf,
  trimBy,
  type Copied,
} from '@/core/board';
import { toSrt } from '@/core/captions';
import { styleChat } from '@/core/chat-overlay';
import {
  emptyBoard,
  fileClip,
  gapAfter,
  isSameLayout,
  isSameOrigin,
  isSameVideo,
  layoutLike,
  moveClip,
  sceneClip,
  spreadFraming,
  type Board,
  type Clip,
  type Edge,
  type Framing,
  type Look,
  type MediaFile,
  type NewClip,
} from '@/core/edit';
import { isGradual, type EffectKind } from '@/core/effect';
import {
  blockersIn,
  broadcastOf,
  fitToFiles,
  materialOf,
  pictureSizeOf,
  type Blocker,
} from '@/core/material';
import { replayOf } from '@/core/said';
import { bleepScript, cutScript, firstCutMs } from '@/core/script';
import { isSameLength } from '@/core/source';
import { RATIOS, sizeOf } from '@/core/stage';
import { TEXT_LOOKS, type NewText, type TextBlock, type TextLook } from '@/core/text';
import { formatClock } from '@/core/time';
import { layOut, pixelsPerSecond } from '@/core/timeline';
import type { Span } from '@/core/types';
import { useClock, type Clock } from '../clock';
import { AiDialog } from '../components/AiDialog';
import { AiPanel } from '../components/AiPanel';
import { CaptionPanel } from '../components/CaptionPanel';
import { ChatPanel } from '../components/ChatPanel';
import { EditStage } from '../components/EditStage';
import { EditTimeline, MAX_ZOOM, type Dragged } from '../components/EditTimeline';
import { ExportMenu } from '../components/ExportMenu';
import { Icon, IconButton, type IconName } from '../components/Icon';
import {
  ClipInspector,
  EffectInspector,
  TextInspector,
  type Splitting,
} from '../components/Inspector';
import { KeysHelp } from '../components/KeysHelp';
import {
  EffectPanel,
  FilterPanel,
  MotionPanel,
  TextPanel,
  TransitionPanel,
} from '../components/LookPanels';
import { MaterialPanel, SoundPanel } from '../components/MaterialPanel';
import { ScriptPanel } from '../components/ScriptPanel';
import { paintLetters } from '../letters';
import type { Player } from '../player';
import { unreadableFiles, VIDEO_PROBLEMS } from '../problems';
import { useAi } from '../use-ai';
import { useChats } from '../use-chats';
import { useEdit } from '../use-edit';
import type { Making } from '../use-making';
import { useShortcuts } from '../use-shortcuts';
import { frameUrl } from '../video-url';

/** 유튜브 쇼츠는 이보다 길 수 없다 */
const MAX_SHORT_MS = 180_000;
/** 화살표로 옮기는 한 장면 */
const FRAME_MS = 1_000 / 30;
const TEXT_MS = 3_000;
const FREEZE_MS = 2_000;
const TRANSITION_MS = 500;
const RATES = [1, 1.5, 2, 4];

const PANELS: [name: PanelName, label: string, icon: IconName][] = [
  ['media', t('미디어'), 'media'],
  ['audio', t('오디오'), 'audio'],
  ['text', t('텍스트'), 'text'],
  ['script', t('대본'), 'script'],
  ['caption', t('자막'), 'caption'],
  ['chat', t('채팅'), 'chat'],
  ['effect', t('효과'), 'effect'],
  ['transition', t('전환'), 'transition'],
  ['filter', t('필터'), 'filter'],
];
type PanelName =
  | 'ai'
  | 'media'
  | 'audio'
  | 'text'
  | 'script'
  | 'caption'
  | 'chat'
  | 'effect'
  | 'transition'
  | 'filter';

/** AI가 고치는 동안에도 되는 단축키. 보기만 하고 고치지 않는다 */
const SEEING =
  /^(Space|Key[JKL]|Escape|(Shift\+)?Arrow(Left|Right|Up|Down)|Mod\+(Equal|Minus)|Shift\+KeyZ)$/;

/** 복사해 둔 것. 다른 편집본에도 붙일 수 있게 화면 밖에 둔다 */
let copied: Copied | null = null;

interface Props {
  id: number;
  making: Making | null;
  onMake: (choice: MakeChoice, what: ToMake) => void;
  onStopMaking: () => void;
  onBack: () => void;
  /** 이 방송인의 칸을 맨 위에 두고 보관함을 연다 */
  onOpenLibrary: (channel: string) => void;
  onOpenEdit: (id: number) => void;
}

export function EditScreen(props: Props) {
  const { id, making, onMake, onStopMaking, onBack, onOpenLibrary, onOpenEdit } = props;
  const { view, name, board, shown, clock, change, drag, load, ...edit } = useEdit(id);
  const player = useRef<Player>(null);
  const rate = useRef(0);
  const [isPlaying, setPlaying] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  /** 끝을 끌고 있는 것 */
  const [trim, setTrim] = useState<{ id: number; edge: Edge } | null>(null);
  const [panel, setPanel] = useState<PanelName>('media');
  const [zoom, setZoom] = useState<number | null>(null);
  const [isSnapping, setSnapping] = useState(true);
  const [isLinked, setLinked] = useState(true);
  const [isTogether, setTogether] = useState(true);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [opened, setOpened] = useState<'export' | 'keys' | 'ai' | null>(null);
  const [isPreparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [isLengthOff, setLengthOff] = useState(false);

  // 재생하는 동안에는 보고 있는 클립이 바뀔 때만 이 화면을 다시 그린다.
  const underAt = (on: Board, ms: number) =>
    (layOut(on.clips).find(({ toMs }) => ms < toMs) ?? layOut(on.clips).at(-1))?.clip.id ?? null;
  const under = useClock(clock, (ms) => underAt(shown, ms));

  // 채팅은 띄웠거나 채팅 칸을 열었을 때만 읽는다.
  const talking = shown.clips.filter((c) => c.chat || panel === 'chat');
  const { chats, read: readChats } = useChats(
    talking.flatMap((c) => (view && replayOf(c, view.memes)?.broadcastId) ?? []),
  );

  const selected = picked.filter((one) => trackOf(shown, one));
  const targets = selected.length > 0 ? selected : under === null ? [] : [under];
  const target = targets.at(-1);
  const clip = target === undefined ? undefined : clipOf(shown, target);
  const block = shown.texts.find((t) => t.id === target);
  const effect = shown.effects.find((e) => e.id === target);
  const place = target === undefined ? undefined : trackOf(shown, target);
  const clipIds = targets.filter((one) => clipOf(board, one));

  const [aiSettings, setAiSettings] = useState<AiView | null>(null);
  const readAi = () => void window.lorecut.ai().then(setAiSettings);
  useEffect(readAi, []);
  const ai = useAi({
    ...{ editId: id, view },
    change: (to) => {
      settle();
      const next = put(to);
      setPicked((ids) => ids.filter((one) => trackOf(next, one)));
      return next;
    },
  });
  /** 고치는 동안에는 편집본을 잠근다 */
  const { isAsking } = ai;

  const pause = () => player.current?.pause();
  const seek = (ms: number) => {
    pause();
    player.current?.seek(Math.min(Math.max(ms, 0), boardMs(board)));
  };
  /** 고친 것을 적는다. 고치면 재생을 멈춘다 */
  const put = (to: (on: Board) => Board, atMs?: number) => {
    pause();
    setTrim(null);
    return change(to, atMs);
  };
  /** 끄는 동안의 모습을 보여준다. 놓으면 settle이 적는다 */
  const slide = (to: (on: Board) => Board) => {
    pause();
    drag(to);
  };
  const settle = () => {
    const edge = trim && placeOf(shown, trim.id);
    setTrim(null);
    edit.settle(edge ? (trim.edge === 'start' ? edge.startMs : edge.endMs) : undefined);
  };

  const toggle = () => {
    if (isPlaying) return pause();
    rate.current = 0;
    player.current?.play();
  };
  const faster = () => {
    rate.current = isPlaying ? Math.min(rate.current + 1, RATES.length - 1) : 0;
    player.current?.play(RATES[rate.current]);
  };
  const jump = (direction: 1 | -1) => {
    const ms = clock.get();
    const edges = edgesOf(emptyBoard(board.clips)).sort((a, b) => a - b);
    const to = direction > 0 ? edges.find((e) => e > ms + 1) : edges.findLast((e) => e < ms - 1);
    if (to !== undefined) seek(to);
  };

  const limitsOf = (one: Clip): Span => materialOf(one, view!).limits;
  /** 재생 위치에서 자를 것. 고른 것이 그곳에 없으면 보고 있는 클립이다 */
  const cutting = () => {
    const ms = clock.get();
    const on = selected.filter((one) => {
      const span = placeOf(board, one)!;
      return span.startMs <= ms && ms <= span.endMs;
    });
    const seen = underAt(board, ms);
    return on.length > 0 ? on : seen === null ? [] : [seen];
  };
  const split = () => {
    const ids = cutting();
    // 나눈 앞쪽을 고른 채로 둔다. 바로 빼거나 이어서 나눌 수 있다.
    if (put((on) => splitItems(on, ids, clock.get()), clock.get()) !== board) setPicked(ids);
  };
  const splitAll = () => put((on) => splitItems(on, idsOn(on), clock.get()), clock.get());
  const cut = (side: Edge) => put((on) => cutSide(on, cutting(), side, clock.get(), isLinked));
  const remove = () => {
    put((on) => removeItems(on, targets, isLinked));
    setPicked([]);
  };
  const nudge = (ms: number) =>
    put((on) =>
      selected.reduce((now, one) => moveItem(now, one, placeOf(now, one)!.startMs + ms), on),
    );
  const copy = () => {
    if (targets.length > 0) copied = copyItems(board, targets);
  };
  const paste = (what: Copied | null, atMs: number) => {
    if (!what) return;
    let added: number[] = [];
    const next = put((on) => {
      const made = pasteItems(on, keepCopied(what, view!), atMs, isLinked);
      ({ added } = made);
      return made.board;
    });
    setPicked(added);
    const first = added[0] !== undefined && placeOf(next, added[0]);
    if (first) player.current?.seek(first.startMs);
  };
  const duplicate = () => {
    const span = target !== undefined && placeOf(board, target);
    if (!span) return;
    paste(copyItems(board, targets), place === 'main' ? span.startMs : span.endMs);
  };

  const restyle = (look: (one: Clip) => Partial<Look>, ids = clipIds) =>
    put((on) => patchClips(on, ids, look, isLinked));
  /** 통째로 놓은 것만 돌리고 뒤집는다. 나눠 놓은 화면은 조각마다 따로 본다 */
  const wholeIds = clipIds.filter((one) => !clipOf(board, one)!.panes);
  const reframe = (to: (one: Clip) => Partial<Look>) => restyle(to, wholeIds);
  const turn = () =>
    reframe(({ framing }) => {
      const next = ((framing.turn ?? 0) + 90) % 360;
      const { turn: _, ...rest } = framing;
      return { framing: next === 0 ? rest : { ...rest, turn: next as 90 } };
    });
  const mirror = () =>
    reframe(({ framing: { turn: angle, mirror: isMirrored, ...rest } }) => ({
      framing: {
        ...rest,
        ...(angle && { turn: (360 - angle) as 90 }),
        ...(!isMirrored && { mirror: true }),
      },
    }));
  const mute = () => restyle((one) => ({ volume: one.volume === 0 ? 1 : 0 }));
  const detach = () => put((on) => clipIds.reduce(detachSound, on));
  const hold = () => {
    const seen = underAt(board, clock.get());
    if (seen !== null) put((on) => freeze(on, seen, clock.get(), FREEZE_MS), clock.get());
  };

  const add = (added: NewClip[], gap?: number) => {
    let firstId: number | undefined;
    const next = put((on) => {
      const at = gap ?? gapAfter(on.clips, underAt(on, clock.get()) ?? undefined);
      const framed = added.map((one) => ({ ...one, ...layoutLike(on.clips, one) }));
      const made = addClips(on, at, framed, isLinked);
      firstId = made.clips[at]?.id;
      return made;
    });
    if (firstId === undefined) return;
    setPicked([firstId]);
    player.current?.seek(placeOf(next, firstId)!.startMs);
  };
  const lay = (added: NewClip, isSound: boolean, atMs = clock.get()) => {
    // 비어 있으면 얹을 데가 없다.
    if (!isSound && board.clips.length === 0) return add([added]);
    const laid = isSound ? added : { ...added, framing: OVER_FRAMING };
    const next = put((on) => addLaid(on, isSound ? 'sounds' : 'over', laid, atMs));
    setPicked([(isSound ? next.sounds : next.over).at(-1)!.id]);
  };
  const write = (texts: NewText[], base: (on: Board) => Board = (on) => on) => {
    const next = put((on) => addText(base(on), texts));
    setPicked([next.texts.at(-texts.length)!.id]);
  };
  const writeText = ({ style }: TextLook = TEXT_LOOKS[0]!, text = t('글자를 써 주세요')) => {
    const startMs = Math.round(clock.get());
    write([{ text, style, x: 0.5, y: 0.5, startMs, endMs: startMs + TEXT_MS }]);
  };

  /** 방금 씌운 효과의 자리와, 씌울 때 골라 두었던 것 */
  const covered = useRef<{ places: string; picked: number[] }>(undefined);
  /** 고른 것에 효과를 씌우고, 씌운 것이 보이는 곳에 선다 */
  const cover = (kind: EffectKind) => {
    const placesOf = (on: Board, ids: number[]) =>
      JSON.stringify(ids.map((one) => [one, placeOf(on, one)]));
    // 이어서 누르면 방금 씌운 효과가 아니라 처음에 고른 것에 씌운다. 그 사이에 옮기거나 줄였으면 그 자리에 씌운다.
    const isNext = covered.current?.places === placesOf(board, selected);
    const from = isNext ? covered.current!.picked : selected;
    let ids: number[] = [];
    const next = put((on) => {
      const made = addEffects(on, kind, from, clock.get());
      ({ ids } = made);
      return made.board;
    });
    setPicked(ids);
    covered.current = { places: placesOf(next, ids), picked: from };
    const spans = ids.map((one) => placeOf(next, one)!);
    const ms = clock.get();
    const [first] = spans;
    if (!first || spans.some(({ startMs, endMs }) => startMs <= ms && ms < endMs)) return;
    // 서서히 바뀌는 것은 한가운데에서 보아야 티가 난다.
    player.current?.seek(isGradual(kind) ? (first.startMs + first.endMs) / 2 : first.startMs);
  };
  /** 고른 효과 가운데 같은 종류는 함께 고친다 */
  const sameEffects = targets.filter((one) =>
    shown.effects.some((e) => e.id === one && e.kind === effect?.kind),
  );

  /** 자막이면 모양과 자리를 모든 자막에, 내용과 시각은 고른 것에만 */
  const retext = (on: Board, one: number, patch: Partial<Omit<TextBlock, 'id'>>) => {
    const isCaption = on.texts.find((t) => t.id === one)?.isCaption;
    const { style, x, y, text: typed, ...own } = patch;
    const shared = {
      ...(style && { style }),
      ...(x !== undefined && { x }),
      ...(y !== undefined && { y }),
    };
    const all =
      isCaption && isTogether ? on.texts.filter((t) => t.isCaption).map((t) => t.id) : [one];
    const next = patchTexts(
      patchTexts(on, all, () => shared),
      [one],
      () => own,
    );
    return typed === undefined ? next : retypeText(next, one, typed);
  };

  const goBack = (isRedo = false) => {
    pause();
    setTrim(null);
    if (isRedo) edit.redo();
    else edit.undo();
  };
  const zoomBy = (times: number) => {
    const width = document.querySelector('.rail')?.clientWidth ?? 1_000;
    const now = zoom ?? pixelsPerSecond(boardMs(board), width - 32);
    setZoom(Math.min(Math.max(now * times, 2), MAX_ZOOM));
  };

  const run = (what: () => unknown) => () => {
    if (view) what();
  };
  const step = (ms: number) => run(() => seek(clock.get() + ms));
  const keys = {
    Space: run(toggle),
    KeyK: run(pause),
    KeyL: run(faster),
    KeyJ: step(-5_000),
    ArrowLeft: step(-FRAME_MS),
    ArrowRight: step(FRAME_MS),
    'Shift+ArrowLeft': step(-1_000),
    'Shift+ArrowRight': step(1_000),
    ArrowUp: run(() => jump(-1)),
    ArrowDown: run(() => jump(1)),
    'Mod+KeyB': run(split),
    KeyS: run(split),
    'Mod+Shift+KeyB': run(splitAll),
    KeyQ: run(() => cut('start')),
    KeyI: run(() => cut('start')),
    KeyW: run(() => cut('end')),
    KeyO: run(() => cut('end')),
    Delete: run(remove),
    Backspace: run(remove),
    'Mod+KeyZ': run(() => goBack()),
    'Mod+Shift+KeyZ': run(() => goBack(true)),
    'Mod+KeyC': run(copy),
    'Mod+KeyX': run(() => {
      copy();
      remove();
    }),
    'Mod+KeyV': run(() => paste(copied, clock.get())),
    'Mod+KeyD': run(duplicate),
    'Mod+KeyA': run(() => setPicked(idsOn(board))),
    'Alt+ArrowLeft': run(() => nudge(-FRAME_MS)),
    'Alt+ArrowRight': run(() => nudge(FRAME_MS)),
    'Mod+KeyT': run(() => writeText()),
    KeyR: run(turn),
    KeyM: run(mute),
    'Mod+Shift+KeyS': run(detach),
    KeyN: run(() => setSnapping(!isSnapping)),
    Backquote: run(() => setLinked(!isLinked)),
    'Mod+Equal': run(() => zoomBy(1.4)),
    'Mod+Minus': run(() => zoomBy(1 / 1.4)),
    'Shift+KeyZ': run(() => setZoom(null)),
    Escape: run(() => setPicked([])),
    'Mod+KeyE': run(() => canMake && !isMaking && !isPreparing && setOpened('export')),
  };
  // 창이 떠 있으면 Esc와 스페이스는 창의 것이다.
  const usable = isAsking
    ? Object.fromEntries(Object.entries(keys).filter(([key]) => SEEING.test(key)))
    : keys;
  useShortcuts(opened === null ? usable : {});

  const own = view?.broadcasts[0];
  const everyClip = [...board.clips, ...board.over, ...board.sounds];
  const blockers = view ? blockersIn(everyClip, view) : [];
  const canMake = board.clips.length > 0 && blockers.length === 0;
  const isMaking = making?.status === 'running';
  if (!view || !own) return null;

  const lengthMs = boardMs(shown);
  const made = making?.editId === id ? making : null;
  const short = made?.short ?? view.short;
  /** 지금 모습 그대로 뽑아 둔 파일이 있는지. 뽑은 뒤에 고쳤으면 없는 것이다 */
  const isUpToDate = short !== undefined && isSameVideo(short.board, board);

  const link = async (broadcastId: number) => {
    const result = await window.lorecut.linkSource(broadcastId);
    if (!result) return;
    setProblem(result.ok ? null : VIDEO_PROBLEMS[result.reason]);
    if (result.ok) {
      const { durationMs } = view.broadcasts.find((b) => b.id === broadcastId)!;
      setLengthOff(result.source.offsetMs === 0 && !isSameLength(result.source, durationMs));
    }
    await load();
  };
  const bringIn = async (paths?: string[]): Promise<MediaFile[]> => {
    const result = await window.lorecut.addFiles(paths);
    if (!result) return [];
    setProblem(result.failed.length > 0 ? unreadableFiles(result.failed) : null);
    await load();
    return result.added;
  };
  const pathsOf = (files: FileList) => [...files].map((file) => window.lorecut.pathOf(file));
  const dropFiles = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    void bringIn(pathsOf(event.dataTransfer.files));
  };
  const drop = async (what: Dragged | FileList, to: { gap: number } | { atMs: number }) => {
    setDragged(null);
    if (!(what instanceof FileList)) {
      if ('gap' in to) add([what.added], to.gap);
      else lay(what.added, what.isSound ?? false, to.atMs);
      return;
    }
    const files = await bringIn(pathsOf(what));
    const seen = files.filter((f) => f.kind !== 'sound').map(fileClip);
    const atMs = 'atMs' in to ? to.atMs : clock.get();
    if ('gap' in to && seen.length > 0) add(seen, to.gap);
    else for (const one of seen) lay(one, false, atMs);
    for (const f of files) if (f.kind === 'sound') lay(fileClip(f), true, atMs);
  };

  const make = async (choice: MakeChoice) => {
    setOpened(null);
    pause();
    // 파일이 조금 일찍 끝나면 타임라인도 뽑을 모습에 맞춘다.
    const toMake = put((on) => fitToFiles(on, view));
    setPreparing(true);
    try {
      const from = { memes: view.memes, chats: await readChats() };
      onMake(choice, {
        board: toMake,
        letters: await paintLetters(toMake, choice.shortSide, from),
      });
      setProblem(null);
    } catch (error) {
      console.error(error);
      setProblem(t('글자를 그리지 못해서 뽑지 못했어요.'));
    } finally {
      setPreparing(false);
    }
  };
  const saveCaptions = async () => {
    const captions = board.texts.filter((t) => t.isCaption);
    const srt = toSrt(captions.length > 0 ? captions : board.texts);
    await window.lorecut.saveBeside(name, 'srt', new TextEncoder().encode(srt));
  };
  const savePicture = async () => {
    const canvas = player.current!.take(sizeOf(board.canvas, 1_080));
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    if (!blob) return;
    const png = new Uint8Array(await blob.arrayBuffer());
    await window.lorecut.saveBeside(name, 'png', png);
  };
  const openLibrary = () => {
    pause();
    onOpenLibrary(own.channel);
  };

  const isOnMain = place === 'main';
  const index = board.clips.findIndex((c) => c.id === target);
  const canMove = (by: -1 | 1) => isOnMain && board.clips[index + by] !== undefined;
  const reorder = (one: number, gap: number) => {
    const next = put((on) => putClips(on, moveClip(on.clips, one, gap), isLinked));
    setPicked([one]);
    player.current?.seek(placeOf(next, one)!.startMs);
  };
  const others =
    clip && isOnMain
      ? board.clips.filter(
          (c) => c.id !== clip.id && isSameOrigin(c, clip) && !isSameLayout(c, clip),
        )
      : [];
  const spreadName =
    others.length === 0
      ? null
      : clip!.kind === 'scene'
        ? t('같은 방송 장면에 모두 적용')
        : clip!.kind === 'meme'
          ? t('같은 짤에 모두 적용')
          : t('같은 파일에 모두 적용');

  const trimmed = trim && clipOf(shown, trim.id);
  const peek =
    trimmed && trackOf(shown, trim.id) === 'main'
      ? {
          clip: trimmed,
          atMs: trim.edge === 'start' ? trimmed.startMs : trimmed.endMs - 1,
        }
      : null;
  const pick = (one: number) => {
    setPicked([one]);
    seek(placeOf(board, one)!.startMs);
  };
  const materials = {
    ...{ view, board, onDrag: setDragged },
    onAdd: (one: NewClip) => add([one]),
    onLay: lay,
    onImport: () => void bringIn(),
    onRemoveFile: (one: number) => void window.lorecut.removeFile(one).then(load),
  };
  const seenIds = clipIds.filter((one) => trackOf(board, one) !== 'sounds');
  /** 채팅을 띄울 클립. 이어진 화면에서 고른 것이 없으면 보고 있는 것이다 */
  const mainIds = clipIds.filter((one) => trackOf(board, one) === 'main');
  const chatIds = mainIds.length > 0 ? mainIds : under === null ? [] : [under];
  const joinIds = clipIds.filter((one) => board.clips.findIndex((c) => c.id === one) > 0);
  /** 게임과 캠을 나눠 놓을 수 있는 클립: 이어진 화면에 놓은 영상 */
  const canSplit = (one: number) => {
    const found = trackOf(shown, one) === 'main' && clipOf(shown, one);
    return found && pictureSizeOf(found, view) !== null;
  };
  const splitting: Splitting | null =
    clip && canSplit(clip.id)
      ? {
          picture: pictureSizeOf(clip, view)!,
          stage: sizeOf(shown.canvas, 1_080),
          url: frameUrl(clip, materialOf(clip, view), true),
          last: broadcastOf(clip, view)?.panes,
        }
      : null;
  /** 나누기는 나눌 수 있는 클립에만, 나머지는 고른 것 모두에 입힌다 */
  const idsFor = (look: Partial<Look>) => ('panes' in look ? clipIds.filter(canSplit) : clipIds);
  const recolor = (look: (one: Clip) => Partial<Look>, ids = seenIds) =>
    put((on) => patchClips(on, ids, look, isLinked));

  return (
    <main
      className="edit"
      onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
      onDrop={dropFiles}
    >
      <header>
        <button type="button" className="with-icon" onClick={onBack}>
          <Icon name="back" />
          {t('돌아가기')}
        </button>
        <input
          className="edit-name"
          aria-label={t('편집본 이름')}
          value={name}
          onChange={(event) => edit.rename(event.target.value)}
          onBlur={() => !name.trim() && edit.rename(own.title)}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          spellCheck={false}
        />
        <IconButton icon="keys" label={t('단축키')} onClick={() => setOpened('keys')} />
        <button type="button" onClick={openLibrary}>
          {t('짤 보관함')}
        </button>
        <button
          type="button"
          onClick={() => void window.lorecut.startNewEdit(own.id).then(onOpenEdit)}
        >
          {t('새 편집본')}
        </button>
        {isMaking || isPreparing ? (
          <>
            <button type="button" className="primary" disabled>
              {t(
                made || isPreparing ? '뽑는 중 {0}%' : '다른 편집본을 뽑는 중 {0}%',
                Math.floor((isMaking ? making.ratio : 0) * 100),
              )}
            </button>
            {isMaking && (
              <button type="button" onClick={onStopMaking}>
                {t('그만두기')}
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="primary with-icon"
            disabled={!canMake || isAsking}
            title={t('단축키 ⌘E')}
            onClick={() => {
              pause();
              setOpened('export');
            }}
          >
            <Icon name="export" />
            {t('내보내기')}
          </button>
        )}
        {blockers.map((blocker) => (
          <BlockerNotice key={JSON.stringify(blocker)} {...blocker} onLink={link} />
        ))}
        {edit.isUnsaved && (
          <p className="problem" role="alert">
            {t('방금 고친 것을 저장하지 못했어요. 무엇이든 한 번 더 고치면 다시 저장해요.')}
          </p>
        )}
        {isLengthOff && (
          <p className="notice" role="status">
            {t(
              '영상 파일의 길이가 방송과 달라요. 장면이 안 맞으면 방송 화면에서 ‘시작 맞추기’를 눌러 주세요.',
            )}
          </p>
        )}
        {isUpToDate && !isMaking && made?.status !== 'failed' && (
          <p className="notice" role="status" title={short.file}>
            {t('뽑았어요.')}
            <button type="button" onClick={() => void window.lorecut.showShort(short.id)}>
              {t('Finder에서 보기')}
            </button>
          </p>
        )}
        {(problem ?? made?.problem) && (
          <p className="problem" role="alert">
            {problem ?? t('뽑지 못했어요. {0}', VIDEO_PROBLEMS[made!.problem!])}
          </p>
        )}
      </header>

      <aside className="side">
        <button
          type="button"
          className="ai-open with-icon"
          aria-pressed={panel === 'ai'}
          onClick={() => setPanel('ai')}
        >
          <Icon name="magic" />
          {t('AI 편집')}
        </button>
        <nav className="panel-tabs" aria-label={t('넣을 것과 꾸미기')}>
          {PANELS.map(([one, label, icon]) => (
            <button
              key={one}
              type="button"
              aria-pressed={panel === one}
              onClick={() => setPanel(one)}
            >
              <Icon name={icon} />
              {label}
            </button>
          ))}
        </nav>
        <div className="panel-body" inert={isAsking && panel !== 'ai'}>
          {panel === 'ai' && aiSettings && (
            <AiPanel
              {...{ view, board }}
              settings={aiSettings}
              turns={ai.turns}
              isAsking={isAsking}
              onAsk={(prompt) => void ai.ask(prompt)}
              onStop={ai.stop}
              onUndo={() => goBack()}
              onSeek={seek}
              onSettings={() => setOpened('ai')}
            />
          )}
          {panel === 'media' && (
            <MaterialPanel
              {...materials}
              picking={{
                ...{ underId: under, onSeek: seek },
                ...{ onChanged: load, onOpenLibrary: openLibrary },
              }}
            />
          )}
          {panel === 'audio' && <SoundPanel {...materials} />}
          {panel === 'text' && <TextPanel onAdd={writeText} />}
          {panel === 'script' && (
            <ScriptPanel
              view={view}
              board={board}
              clock={clock}
              isPlaying={isPlaying}
              onSeek={seek}
              onCut={(parts, chosen) => {
                put((on) => cutScript(on, parts, chosen, isLinked), firstCutMs(parts, chosen));
                setPicked([]);
              }}
              onBleep={(parts, chosen, isOn) => put((on) => bleepScript(on, parts, chosen, isOn))}
            />
          )}
          {panel === 'caption' && (
            <CaptionPanel
              view={view}
              board={shown}
              clock={clock}
              onMake={(made) =>
                write(made, (on) =>
                  removeItems(
                    on,
                    on.texts.filter((t) => t.isCaption).map((t) => t.id),
                  ),
                )
              }
              onEdit={(one, text) => slide((on) => retypeText(on, one, text))}
              onEdited={settle}
              onPick={pick}
            />
          )}
          {panel === 'chat' && (
            <ChatPanel
              {...{ view, chats, clock }}
              board={shown}
              ids={chatIds}
              placed={layOut(shown.clips).find((one) => one.clip.id === chatIds.at(-1))}
              onChange={put}
              onSlide={slide}
              onDone={settle}
              onSeek={seek}
              onWrite={(text, atMs) => {
                seek(atMs);
                writeText(undefined, text);
              }}
            />
          )}
          {panel === 'effect' && (
            <>
              <EffectPanel value={effect?.kind} disabled={board.clips.length === 0} onAdd={cover} />
              <MotionPanel
                value={clip?.motion}
                disabled={seenIds.length === 0}
                onChoose={(motion) => recolor(() => ({ motion }))}
              />
            </>
          )}
          {panel === 'transition' && (
            <TransitionPanel
              value={clip?.transition?.kind}
              disabled={joinIds.length === 0}
              onChoose={(kind) =>
                recolor(
                  (one) => ({
                    transition: kind && { kind, ms: one.transition?.ms ?? TRANSITION_MS },
                  }),
                  joinIds,
                )
              }
              onSpread={() =>
                recolor(
                  () => ({ transition: clip?.transition ?? { kind: 'fade', ms: TRANSITION_MS } }),
                  board.clips.slice(1).map((c) => c.id),
                )
              }
            />
          )}
          {panel === 'filter' && (
            <FilterPanel
              value={clip?.tone?.filter}
              disabled={seenIds.length === 0}
              picture={clip ? frameUrl(clip, materialOf(clip, view)) : null}
              onChoose={(filter) =>
                recolor((one) => {
                  const { filter: _, amount: __, ...rest } = one.tone ?? {};
                  const tone = filter ? { ...rest, filter } : rest;
                  return { tone: Object.keys(tone).length > 0 ? tone : undefined };
                })
              }
            />
          )}
        </div>
      </aside>

      <section className="watch" aria-label={t('미리보기')}>
        <div className="locked" inert={isAsking}>
          <EditStage
            board={shown}
            view={view}
            chats={chats}
            clock={clock}
            player={player}
            peek={peek}
            selected={selected}
            onSelect={setPicked}
            onPlaying={setPlaying}
            onFrame={(one, framing: Framing) =>
              slide((on) => patchClips(on, [one], () => ({ framing }), isLinked))
            }
            onPanes={(one, panes) =>
              slide((on) => patchClips(on, [one], () => ({ panes }), isLinked))
            }
            onArea={(one, area) => slide((on) => patchEffects(on, [one], () => ({ area })))}
            onChat={(patch) => slide((on) => styleChat(on, patch))}
            onText={(one, patch) => slide((on) => retext(on, one, patch))}
            onDone={settle}
            onBroken={() => void load()}
          />
        </div>
        <div className="watch-foot">
          <Timecode clock={clock} lengthMs={lengthMs} />
          <button
            type="button"
            className="icon-button toggle"
            aria-label={isPlaying ? t('멈춤') : t('재생')}
            title={t('단축키 스페이스')}
            disabled={board.clips.length === 0}
            onClick={toggle}
          >
            <Icon name={isPlaying ? 'pause' : 'play'} />
          </button>
          <div className="canvas-choice" inert={isAsking}>
            <select
              aria-label={t('화면 비율')}
              value={shown.canvas.ratio}
              onChange={(event) =>
                put((on) => setCanvas(on, { ratio: event.target.value as '9:16' }))
              }
            >
              {RATIOS.map(([ratio, label]) => (
                <option key={ratio} value={ratio}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={t('빈 곳의 배경')}
              value={shown.canvas.background === 'blur' ? 'blur' : 'color'}
              onChange={({ target: { value } }) =>
                put((on) => setCanvas(on, { background: value === 'blur' ? 'blur' : '#000000' }))
              }
            >
              <option value="color">{t('배경 색')}</option>
              <option value="blur">{t('배경 흐리게')}</option>
            </select>
            {shown.canvas.background !== 'blur' && (
              <input
                type="color"
                aria-label={t('배경 색 고르기')}
                value={shown.canvas.background}
                onChange={(event) =>
                  slide((on) => setCanvas(on, { background: event.target.value }))
                }
                onBlur={settle}
              />
            )}
          </div>
        </div>
        {lengthMs > MAX_SHORT_MS && shown.canvas.ratio !== '16:9' && (
          <p className="problem too-long">{t('유튜브 쇼츠는 3분까지만 올릴 수 있어요')}</p>
        )}
      </section>

      <aside className="inspector" aria-label={t('고치기')} inert={isAsking}>
        {block && (
          <TextInspector
            key={block.id}
            block={block}
            isTogether={isTogether}
            onTogether={setTogether}
            onChange={(patch) => put((on) => retext(on, block.id, patch))}
            onSlide={(patch) => slide((on) => retext(on, block.id, patch))}
            onDone={settle}
          />
        )}
        {effect && (
          <EffectInspector
            effect={effect}
            hasOver={board.over.length > 0}
            onChange={(to) => put((on) => patchEffects(on, sameEffects, to))}
            onSlide={(to) => slide((on) => patchEffects(on, sameEffects, to))}
            onDone={settle}
          />
        )}
        {clip && place && place !== 'texts' && place !== 'effects' && (
          <ClipInspector
            clip={clip}
            place={place}
            isFirst={index === 0}
            splitting={splitting}
            spreadName={spreadName}
            onSpread={() => put((on) => putClips(on, spreadFraming(on.clips, clip.id), isLinked))}
            onChange={(look) => restyle(() => look, idsFor(look))}
            onSlide={(look) => slide((on) => patchClips(on, idsFor(look), () => look, isLinked))}
            onDone={settle}
            onTurn={turn}
            onMirror={mirror}
            onDetach={detach}
            onLift={() =>
              put((on) => liftClip(on, clip.id, placeOf(on, clip.id)!.startMs, isLinked))
            }
            onSettle={() =>
              put((on) => {
                const gap = gapAfter(on.clips, underAt(on, clock.get()) ?? undefined);
                return settleClip(on, clip.id, gap, isLinked);
              })
            }
          />
        )}
        {!block && !effect && !clip && (
          <p className="empty muted">
            {t('클립이나 글자, 효과를 고르면 여기에서 고칠 수 있어요.')}
          </p>
        )}
      </aside>

      <section className="editing" aria-label={t('편집')} inert={isAsking}>
        <div className="tools">
          <IconButton
            icon="undo"
            label={t('되돌리기')}
            keys="⌘Z"
            disabled={!edit.canUndo}
            onClick={() => goBack()}
          />
          <IconButton
            icon="redo"
            label={t('다시 하기')}
            keys="⇧⌘Z"
            disabled={!edit.canRedo}
            onClick={() => goBack(true)}
          />
          <i className="between" />
          <IconButton
            icon="split"
            label={t('나누기')}
            keys="⌘B"
            disabled={!target}
            onClick={split}
          />
          <IconButton
            icon="cutLeft"
            label={t('왼쪽 삭제')}
            keys="Q"
            disabled={!target}
            onClick={() => cut('start')}
          />
          <IconButton
            icon="cutRight"
            label={t('오른쪽 삭제')}
            keys="W"
            disabled={!target}
            onClick={() => cut('end')}
          />
          <IconButton
            icon="trash"
            label={t('빼기')}
            keys="Delete"
            disabled={!target}
            onClick={remove}
          />
          <i className="between" />
          <IconButton
            icon="copy"
            label={t('복제')}
            keys="⌘D"
            disabled={!target}
            onClick={duplicate}
          />
          <IconButton icon="freeze" label={t('멈춘 화면 넣기')} disabled={!under} onClick={hold} />
          <IconButton
            icon="mirror"
            label={t('뒤집기')}
            disabled={seenIds.length === 0 || wholeIds.length === 0}
            onClick={mirror}
          />
          <IconButton
            icon="turn"
            label={t('돌리기')}
            keys="R"
            disabled={seenIds.length === 0 || wholeIds.length === 0}
            onClick={turn}
          />
          <IconButton
            icon={clip?.volume === 0 ? 'mute' : 'sound'}
            label={clip?.volume === 0 ? t('소리 켜기') : t('소리 끄기')}
            keys="M"
            disabled={!clip}
            onClick={mute}
          />
          <i className="between" />
          <IconButton
            icon="left"
            label={t('앞으로')}
            disabled={!canMove(-1)}
            onClick={() => reorder(target!, index - 1)}
          />
          <IconButton
            icon="right"
            label={t('뒤로')}
            disabled={!canMove(1)}
            onClick={() => reorder(target!, index + 2)}
          />
          <span className="spread" />
          <IconButton
            icon="snap"
            label={t('자석')}
            keys="N"
            isOn={isSnapping}
            onClick={() => setSnapping(!isSnapping)}
          />
          <IconButton
            icon="link"
            label={t('얹은 것이 장면을 따라가기')}
            keys="`"
            isOn={isLinked}
            onClick={() => setLinked(!isLinked)}
          />
          <i className="between" />
          <IconButton
            icon="minus"
            label={t('타임라인 작게')}
            keys="⌘−"
            onClick={() => zoomBy(1 / 1.4)}
          />
          <IconButton
            icon="plus"
            label={t('타임라인 크게')}
            keys="⌘+"
            onClick={() => zoomBy(1.4)}
          />
          <IconButton icon="fit" label={t('다 보이기')} keys="⇧Z" onClick={() => setZoom(null)} />
        </div>
        <EditTimeline
          board={board}
          shown={shown}
          trimming={peek && { clip: peek.clip, edge: trim!.edge }}
          view={view}
          clock={clock}
          isPlaying={isPlaying}
          targets={targets}
          selected={selected}
          zoom={zoom}
          onZoom={(next) => setZoom(Math.min(Math.max(next, 2), MAX_ZOOM))}
          isSnapping={isSnapping}
          dragged={dragged}
          onSelect={setPicked}
          onSeek={seek}
          onReorder={reorder}
          onLift={(one, atMs) => {
            put((on) => liftClip(on, one, atMs, isLinked));
            setPicked([one]);
          }}
          onSettle={(one, gap) => {
            put((on) => settleClip(on, one, gap, isLinked));
            setPicked([one]);
          }}
          onMoving={(one, toMs) => slide((on) => moveItem(on, one, toMs))}
          onTrimming={(one, edge, byMs) => {
            setTrim({ id: one, edge });
            if (!targets.includes(one) || targets.length > 1 || selected.length === 0)
              setPicked([one]);
            slide((on) => trimBy(on, one, edge, byMs, limitsOf, isLinked));
          }}
          onDone={settle}
          onDrop={(what, to) => void drop(what, to)}
        >
          <p className="muted">
            {t('왼쪽에서 장면이나 짤을 눌러 넣거나, 여기로 끌어다 놓으세요.')}
          </p>
          {own.scenes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                add(
                  own.scenes.map((s) => sceneClip(own.id, s)),
                  0,
                )
              }
            >
              {t('고른 장면 {0}개 모두 넣기', own.scenes.length)}
            </button>
          )}
        </EditTimeline>
      </section>

      {opened === 'export' && (
        <ExportMenu
          canvas={board.canvas}
          lengthMs={boardMs(board)}
          hasTexts={board.texts.length > 0}
          onMake={(choice) => void make(choice)}
          onSaveCaptions={() => void saveCaptions()}
          onSavePicture={() => void savePicture()}
          onClose={() => setOpened(null)}
        />
      )}
      {opened === 'ai' && aiSettings && (
        <AiDialog
          settings={aiSettings}
          onSaved={() => {
            readAi();
            setOpened(null);
          }}
          onClose={() => setOpened(null)}
        />
      )}
      {opened === 'keys' && <KeysHelp onClose={() => setOpened(null)} />}
    </main>
  );
}

const Timecode = ({ clock, lengthMs }: { clock: Clock; lengthMs: number }) => {
  const now = useClock(clock, (ms) => formatClock(Math.min(ms, lengthMs), true));
  return (
    <span className="number timecode">
      <b>{now}</b> <span className="muted">/ {formatClock(lengthMs, true)}</span>
    </span>
  );
};

interface BlockerProps extends Blocker {
  onLink: (broadcastId: number) => Promise<void>;
}

/** 뽑지 못하게 막는 것과 푸는 법 */
function BlockerNotice({ problem, name, broadcastId, onLink }: BlockerProps) {
  const text = {
    unlinked: t('‘{0}’의 영상 파일을 연결하면 보고 뽑을 수 있어요.', name),
    moved: t('‘{0}’에 연결한 영상 파일이 그 자리에 없어요.', name),
    outside: t('‘{0}’에 연결한 영상 파일에 없는 장면이 있어요.', name),
    lost: t('‘{0}’ 파일이 그 자리에 없어요. 편집본에서 빼면 뽑을 수 있어요.', name),
  }[problem];
  return (
    <p className="notice" role="status">
      {text}
      {broadcastId !== undefined && (
        <button type="button" onClick={() => void onLink(broadcastId)}>
          {problem === 'unlinked' ? t('영상 파일 연결') : t('다시 연결')}
        </button>
      )}
    </p>
  );
}
