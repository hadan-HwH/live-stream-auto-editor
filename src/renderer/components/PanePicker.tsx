import { t } from '@/core/language';
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { aim, PANE_NAMES, seenFrom, type Pane } from '@/core/panes';
import type { Size } from '@/core/stage';

interface Props {
  panes: Pane[];
  /** 원본의 크기 */
  picture: Size;
  /** 만들 영상의 크기 */
  stage: Size;
  /** 원본의 한 장면 */
  url: string | null;
  /** 끄는 동안 */
  onSlide: (panes: Pane[]) => void;
  /** 놓았을 때 */
  onDone: () => void;
}

interface Grab {
  index: number;
  mode: 'move' | 'resize';
  x: number;
  y: number;
  panes: Pane[];
}

const ARROWS: Record<string, [dx: number, dy: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const STEP = 0.01;

/** 방송 화면에서 게임으로 쓸 곳과 캠으로 쓸 곳을 네모로 고른다. */
export function PanePicker({ panes, picture, stage, url, onSlide, onDone }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const grabbed = useRef<Grab>(null);
  /** 빈 곳을 누르면 옮길 네모. 마지막으로 만진 것이고, 처음에는 캠이다 */
  const last = useRef(PANE_NAMES.length - 1);

  const at = ({ clientX, clientY }: PointerEvent) => {
    const { left, top, width, height } = area.current!.getBoundingClientRect();
    return { x: (clientX - left) / width, y: (clientY - top) / height };
  };
  const look = (from: Pane[], index: number, to: { x: number; y: number; width: number }) =>
    onSlide(from.with(index, aim(from[index]!, picture, stage, to)));

  const grab = (event: PointerEvent, index: number, mode: Grab['mode']) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    area.current!.setPointerCapture(event.pointerId);
    last.current = index;
    grabbed.current = { index, mode, panes, ...at(event) };
  };
  const jump = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const index = last.current;
    const { width } = seenFrom(panes[index]!, picture, stage);
    const to = { ...at(event), width };
    look(panes, index, to);
    area.current!.setPointerCapture(event.pointerId);
    const moved = panes.with(index, aim(panes[index]!, picture, stage, to));
    grabbed.current = { index, mode: 'move', panes: moved, ...at(event) };
  };
  const drag = (event: PointerEvent) => {
    const from = grabbed.current;
    if (!from) return;
    const { x, y } = at(event);
    const seen = seenFrom(from.panes[from.index]!, picture, stage);
    if (from.mode === 'move') {
      const [dx, dy] = [x - from.x, y - from.y];
      const middle = { x: seen.x + seen.width / 2 + dx, y: seen.y + seen.height / 2 + dy };
      return look(from.panes, from.index, { ...middle, width: seen.width });
    }
    // 왼쪽 위 모서리는 그대로 두고 키운다.
    const tall = seen.height / seen.width;
    const width = Math.min(Math.max(x - seen.x, 0.04), 1 - seen.x, (1 - seen.y) / tall);
    look(from.panes, from.index, {
      x: seen.x + width / 2,
      y: seen.y + (width * tall) / 2,
      width,
    });
  };
  const release = () => {
    if (!grabbed.current) return;
    grabbed.current = null;
    onDone();
  };
  /** 화살표로 옮기고, Shift와 함께 누르면 키우고 줄인다. */
  const step = (event: KeyboardEvent, index: number) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const [dx, dy] = arrow;
    const { x, y, width, height } = seenFrom(panes[index]!, picture, stage);
    const middle = { x: x + width / 2, y: y + height / 2 };
    if (event.shiftKey) look(panes, index, { ...middle, width: width + 2 * STEP * (dx - dy) });
    else look(panes, index, { x: middle.x + dx * STEP, y: middle.y + dy * STEP, width });
  };

  return (
    <div
      className="pane-picker"
      ref={area}
      style={{ aspectRatio: `${picture.width} / ${picture.height}` }}
      onPointerDown={jump}
      onPointerMove={drag}
      onLostPointerCapture={release}
    >
      {url && <img src={url} alt="" draggable={false} />}
      {panes.map((pane, index) => {
        const { x, y, width, height } = seenFrom(pane, picture, stage);
        const name = PANE_NAMES[index]!;
        return (
          <button
            key={name}
            type="button"
            className={`pane p${index}`}
            aria-label={t('{0}으로 쓸 곳', name)}
            aria-description={t('화살표로 옮기고, Shift와 화살표로 크기를 바꿔요')}
            style={{
              ...{ left: `${x * 100}%`, top: `${y * 100}%` },
              ...{ width: `${width * 100}%`, height: `${height * 100}%` },
            }}
            onPointerDown={(event) => grab(event, index, 'move')}
            onKeyDown={(event) => step(event, index)}
            onKeyUp={onDone}
          >
            <b>{name}</b>
            <i onPointerDown={(event) => grab(event, index, 'resize')} />
          </button>
        );
      })}
    </div>
  );
}
