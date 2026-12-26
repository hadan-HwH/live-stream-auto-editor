import { t } from '@/core/language';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { EditView } from '@/core/api';
import { clipOf } from '@/core/board';
import { chatBox, type ChatLook, type Chats } from '@/core/chat-overlay';
import type { Board, Clip, Framing } from '@/core/edit';
import { areaBox, movedArea, resizedArea, type Corner, type Effect } from '@/core/effect';
import { materialOf, type ClipProblem } from '@/core/material';
import { paneBox, slidPane, type Pane, type Rect } from '@/core/panes';
import { shownMs } from '@/core/play';
import { boxOf, sizeOf, slid, type Box, type Size } from '@/core/stage';
import type { TextBlock } from '@/core/text';
import type { Span } from '@/core/types';
import type { Clock } from '../clock';
import { textBox } from '../draw-text';
import { Player } from '../player';

const REASONS: Record<ClipProblem, string> = {
  unlinked: t('이 방송의 영상 파일을 연결하면 볼 수 있어요.'),
  moved: t('연결한 영상 파일이 그 자리에 없어요.'),
  outside: t('연결한 영상 파일에 없는 장면이에요.'),
  lost: t('파일이 그 자리에 없어요. 옮겼거나 지웠을 수 있어요.'),
};
const UNPLAYABLE = t('앱에서 재생할 수 없는 영상이라 미리 볼 수 없어요. 뽑는 건 돼요.');
/** 이보다 덜 움직였으면 끈 것이 아니라 누른 것이다 */
const CLICK_PX = 3;
/** 가운데에 이만큼 가까우면 붙는다 */
const NEAR_PX = 7;
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];

interface Props {
  board: Board;
  view: EditView;
  chats: Chats;
  clock: Clock;
  player: RefObject<Player | null>;
  /** 손잡이를 끄는 동안 볼 곳 */
  peek: { clip: Clip; atMs: number } | null;
  selected: number[];
  onSelect: (ids: number[]) => void;
  onPlaying: (isPlaying: boolean) => void;
  onFrame: (id: number, framing: Framing) => void;
  onPanes: (id: number, panes: Pane[]) => void;
  onChat: (patch: Partial<ChatLook>) => void;
  onArea: (id: number, area: Rect) => void;
  onText: (id: number, patch: Partial<Pick<TextBlock, 'x' | 'y' | 'style'>>) => void;
  /** 끌던 것을 놓았을 때 */
  onDone: () => void;
  onBroken: () => void;
}

/** 화면에서 집을 수 있는 것 */
type Target =
  | { kind: 'text'; block: TextBlock; box: Box }
  /** 화면의 일부에만 씌운 효과 */
  | { kind: 'effect'; effect: Effect; area: Rect; box: Box }
  /** 클립 위에 띄운 채팅 */
  | { kind: 'chat'; clip: Clip; look: ChatLook; box: Box }
  /** 나눠 놓은 조각 하나 */
  | { kind: 'pane'; clip: Clip; index: number; box: Box; picture: Size }
  | { kind: 'clip'; clip: Clip; box: Box; picture: Size; isMain: boolean };

interface Grab {
  target: Target;
  mode: 'move' | Corner;
  x: number;
  y: number;
  /** 크기를 바꿀 때 가운데에서 잡은 곳까지의 거리 */
  reach: number;
  isDrag: boolean;
}

/** 편집본을 뽑힐 모습 그대로 보여준다. 화면과 글자를 끌어 옮기고, 모서리를 끌어 키운다. */
export function EditStage(props: Props) {
  const { board, view, chats, clock, player, peek, selected } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const outline = useRef<HTMLDivElement>(null);
  const grabbed = useRef<Grab>(null);
  const [css, setCss] = useState<Size>({ width: 0, height: 0 });
  const [reason, setReason] = useState<string | null>(null);

  const most = sizeOf(board.canvas, 1_080);
  useLayoutEffect(() => {
    const fit = () => {
      const { clientWidth, clientHeight } = box.current!;
      const scale = Math.min(clientWidth / most.width, clientHeight / most.height);
      setCss({ width: Math.floor(most.width * scale), height: Math.floor(most.height * scale) });
    };
    const observer = new ResizeObserver(fit);
    observer.observe(box.current!);
    fit();
    return () => observer.disconnect();
  }, [most.width, most.height]);
  const density = Math.min(window.devicePixelRatio, most.width / Math.max(css.width, 1));
  const stage = {
    width: Math.max(2, Math.round(css.width * density)),
    height: Math.max(2, Math.round(css.height * density)),
  };

  const targets = (): Target[] => {
    const ctx = canvas.current!.getContext('2d')!;
    const ms = shownMs(board, clock.get());
    const isNow = ({ startMs, endMs }: Span) => startMs <= ms && ms < endMs;
    const seen = player.current?.shown() ?? [];
    const clips = seen.flatMap(({ item, picture }): Target[] => {
      const clip = clipOf(board, item.clip.id);
      if (!clip || !picture || item.layer === 'tail' || item.layer === 'sounds') return [];
      const isMain = item.layer === 'main';
      if (isMain && clip.panes) {
        return clip.panes.map((pane, index) => {
          const box = paneBox(pane, picture, stage).seen;
          return { kind: 'pane', clip, index, picture, box };
        });
      }
      return [{ kind: 'clip', clip, picture, isMain, box: boxOf(clip.framing, picture, stage) }];
    });
    const talk = seen.flatMap(({ item }): Target[] => {
      const clip = item.layer === 'main' && clipOf(board, item.clip.id);
      // 떠 있는 글이 없으면 집을 것도 없다.
      if (!clip || !clip.chat || player.current!.chatOf(item).length === 0) return [];
      return [{ kind: 'chat', clip, look: clip.chat, box: chatBox(clip.chat, stage) }];
    });
    const effects = board.effects
      .filter(isNow)
      .flatMap((effect): Target[] =>
        effect.area
          ? [{ kind: 'effect', effect, area: effect.area, box: areaBox(effect.area, stage) }]
          : [],
      );
    const texts = board.texts
      .filter(isNow)
      .map((block): Target => ({ kind: 'text', block, box: textBox(ctx, block, stage) }));
    return [...clips, ...effects, ...talk, ...texts];
  };

  /** 고른 것에 테두리를 두른다. 재생하면서도 따라가야 해서 직접 옮긴다 */
  const mark = useEffectEvent(() => {
    const line = outline.current!;
    const target = targets().find((t) => selected.includes(idOf(t)) && !isUnder(t));
    line.hidden = !target || peek !== null;
    if (!target) return;
    const { left, top, width, height } = target.box;
    const tilt = target.kind === 'text' ? (target.block.style.tilt ?? 0) : 0;
    Object.assign(line.style, {
      left: `${left / density}px`,
      top: `${top / density}px`,
      width: `${width / density}px`,
      height: `${height / density}px`,
      rotate: `${tilt}deg`,
    });
  });
  const explain = useEffectEvent(() => {
    const now = player.current?.shown().find(({ item }) => item.layer === 'main')?.item;
    const problem = now && materialOf(now.clip, view).problem;
    const isBroken = now !== undefined && player.current!.isBroken(now.key);
    setReason(problem ? REASONS[problem] : isBroken ? UNPLAYABLE : null);
  });
  const tell = useEffectEvent((isPlaying: boolean) => props.onPlaying(isPlaying));
  const fail = useEffectEvent(() => props.onBroken());

  useEffect(() => {
    const made = new Player(canvas.current!, clock, {
      onPlaying: (isPlaying) => tell(isPlaying),
      onDraw: () => {
        mark();
        explain();
      },
      onBroken: () => fail(),
    });
    player.current = made;
    const stop = clock.subscribe(made.refresh);
    return () => {
      stop();
      made.pause();
      made.close();
      player.current = null;
    };
  }, [clock, player]);
  useEffect(
    () => player.current?.show(board, view, chats, peek),
    [board, view, chats, peek, player, selected, stage.width, stage.height],
  );

  const at = ({ clientX, clientY }: PointerEvent) => {
    const { left, top } = canvas.current!.getBoundingClientRect();
    return { x: (clientX - left) * density, y: (clientY - top) * density };
  };
  const grab = (event: PointerEvent, mode: Grab['mode']) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const { x, y } = at(event);
    const all = targets().reverse();
    const isIn = ({ box: b }: Target) =>
      b.left <= x && x <= b.left + b.width && b.top <= y && y <= b.top + b.height;
    // 고른 것이 다른 것에 덮여 있어도 끌 수 있게 고른 것을 먼저 본다.
    const chosen = all.filter((t) => selected.includes(idOf(t)));
    const target =
      mode === 'move' ? (chosen.find((t) => isIn(t) && !isUnder(t)) ?? all.find(isIn)) : chosen[0];
    if (!target) return props.onSelect([]);
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbed.current = { target, mode, x, y, reach: reachOf(target.box, x, y), isDrag: false };
    if (!selected.includes(idOf(target))) props.onSelect([idOf(target)]);
  };
  const drag = (event: PointerEvent) => {
    const from = grabbed.current;
    if (!from) return;
    const { x, y } = at(event);
    const [dx, dy] = [x - from.x, y - from.y];
    from.isDrag ||= Math.hypot(dx, dy) > CLICK_PX * density;
    if (!from.isDrag) return;
    const { target } = from;
    const near = NEAR_PX * density;
    if (target.kind === 'effect') {
      const { effect, area } = target;
      const by = [dx / stage.width, dy / stage.height] as const;
      const next =
        from.mode === 'move' ? movedArea(area, ...by) : resizedArea(area, from.mode, ...by);
      props.onArea(effect.id, next);
    } else if (from.mode !== 'move') {
      const times = reachOf(target.box, x, y) / from.reach;
      if (target.kind === 'text') {
        const { style } = target.block;
        const size = Math.round(Math.min(Math.max(style.size * times, 16), 600));
        props.onText(target.block.id, { style: { ...style, size } });
      } else if (target.kind === 'chat') {
        const size = Math.round(Math.min(Math.max(target.look.size * times, 24), 90));
        props.onChat({ size });
      } else if (target.kind === 'clip') {
        const { framing } = target.clip;
        const zoom = Math.min(Math.max((framing.zoom ?? 1) * times, 0.05), 8);
        props.onFrame(target.clip.id, { ...framing, zoom: Math.round(zoom * 100) / 100 });
      }
    } else if (target.kind === 'text' || target.kind === 'chat') {
      const to = (now: number, by: number, size: number) => {
        const next = Math.min(Math.max(now + by / size, 0), 1);
        return Math.abs(next - 0.5) * size < near ? 0.5 : Math.round(next * 1_000) / 1_000;
      };
      const { x: left, y: top } = target.kind === 'text' ? target.block : target.look;
      const place = { x: to(left, dx, stage.width), y: to(top, dy, stage.height) };
      if (target.kind === 'text') props.onText(target.block.id, place);
      else props.onChat(place);
    } else if (target.kind === 'pane') {
      const { clip, index, picture } = target;
      const panes = clip.panes!;
      props.onPanes(clip.id, panes.with(index, slidPane(panes[index]!, picture, stage, dx, dy)));
    } else {
      const { clip, picture, isMain } = target;
      const framing = slid(clip.framing, picture, stage, dx, dy, isMain ? 0 : near);
      props.onFrame(clip.id, framing);
    }
  };
  const release = () => {
    if (grabbed.current?.isDrag) props.onDone();
    grabbed.current = null;
  };

  return (
    <div className="edit-stage" ref={box}>
      <div
        className="short"
        style={css}
        onPointerDown={(event) => grab(event, 'move')}
        onPointerMove={drag}
        onLostPointerCapture={release}
      >
        <canvas
          ref={canvas}
          width={stage.width}
          height={stage.height}
          aria-label={t('미리보기 화면')}
        />
        <div className="outline" ref={outline} hidden>
          {CORNERS.map((corner) => (
            <i
              key={corner}
              className={corner}
              onPointerDown={(event) => grab(event, corner)}
              onPointerMove={drag}
              onLostPointerCapture={release}
            />
          ))}
        </div>
      </div>
      {reason && <p className="no-picture">{reason}</p>}
    </div>
  );
}

/** 이어진 화면인지. 다른 것 아래에 깔려 있어서 테두리를 두르지 않는다 */
const isUnder = (target: Target) =>
  target.kind === 'pane' || (target.kind === 'clip' && target.isMain);

const idOf = (target: Target) =>
  target.kind === 'text'
    ? target.block.id
    : target.kind === 'effect'
      ? target.effect.id
      : target.clip.id;

const reachOf = ({ left, top, width, height }: Box, x: number, y: number) =>
  Math.max(1, Math.hypot(x - left - width / 2, y - top - height / 2));
