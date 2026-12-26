import { t } from '@/core/language';
import { useState } from 'react';
import {
  isHeard,
  MAX_SPEED,
  MAX_VOLUME,
  MIN_CLIP_MS,
  MIN_SPEED,
  type Clip,
  type Framing,
  type Look,
} from '@/core/edit';
import {
  FIRST_AREA,
  hasArea,
  infoOf,
  isGradual,
  movedArea,
  sizedArea,
  type Effect,
} from '@/core/effect';
import {
  CAM_SIZE,
  camSizeOf,
  resizeCam,
  splitOf,
  splitPanes,
  SPLITS,
  type Pane,
  type Rect,
} from '@/core/panes';
import { MAX_TRANSITION_MS, type Size } from '@/core/stage';
import { TEXT_LOOKS, type TextBlock, type TextStyle } from '@/core/text';
import type { Tone } from '@/core/tone';
import { installedFonts } from '../fonts';
import { TextSample } from './LookPanels';
import { PanePicker } from './PanePicker';
import { Choices, Slider } from './Slider';

const percent = (value: number) => `${value}%`;
const inSeconds = (ms: number) => t('{0}초', ms / 1_000);

export interface Splitting {
  /** 원본의 크기 */
  picture: Size;
  /** 만들 영상의 크기 */
  stage: Size;
  /** 원본의 한 장면 */
  url: string | null;
  /** 이 채널에서 마지막으로 맞춘 배치 */
  last?: Pane[];
}

interface ClipProps {
  clip: Clip;
  place: 'main' | 'over' | 'sounds';
  /** 맨 앞 클립에는 전환이 없다 */
  isFirst: boolean;
  /** 게임과 캠을 나눠 놓는 데 필요한 것. 나눌 수 없는 클립이면 null */
  splitting: Splitting | null;
  /** 같은 방송이나 짤에서 온 클립에 화면을 옮길 수 있는지 */
  spreadName: string | null;
  onSpread: () => void;
  /** 눌러서 바꿨을 때 */
  onChange: (look: Partial<Look>) => void;
  /** 막대를 끄는 동안 */
  onSlide: (look: Partial<Look>) => void;
  onDone: () => void;
  onTurn: () => void;
  onMirror: () => void;
  onDetach: () => void;
  onLift: () => void;
  onSettle: () => void;
}

const TABS = [
  ['look', t('화면')],
  ['sound', t('소리')],
  ['speed', t('속도')],
  ['tone', t('색')],
] as const;
type TabName = (typeof TABS)[number][0];

/** 고른 클립의 모습과 소리를 고친다. */
export function ClipInspector(props: ClipProps) {
  const { clip, place } = props;
  const [chosen, setTab] = useState<TabName>('look');
  const isStill = clip.still !== undefined;
  const tabs = TABS.filter(([name]) =>
    place === 'sounds'
      ? name === 'sound' || name === 'speed'
      : !isStill || name === 'look' || name === 'tone',
  );
  const tab = tabs.some(([name]) => name === chosen) ? chosen : tabs[0]![0];
  return (
    <>
      <div className="chips inspector-tabs" role="group" aria-label={t('고칠 것')}>
        {tabs.map(([name, label]) => (
          <button
            key={name}
            type="button"
            className="chip"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'look' && <LookTab {...props} />}
      {tab === 'sound' && <SoundTab {...props} />}
      {tab === 'speed' && <SpeedTab {...props} />}
      {tab === 'tone' && <ToneTab {...props} />}
    </>
  );
}

function LookTab(props: ClipProps) {
  const { clip, place, isFirst, splitting, spreadName, onChange, onSlide, onDone } = props;
  const { panes, transition } = clip;
  return (
    <div className="fields">
      {splitting && (
        <>
          <span className="muted">{t('게임과 캠 나눠 놓기')}</span>
          <Choices
            label={t('게임과 캠 나눠 놓기')}
            options={[[undefined, t('안 함')], ...SPLITS]}
            value={splitOf(panes)}
            onChoose={(split) => {
              const { picture, stage, last } = splitting;
              onChange({ panes: split && splitPanes(split, picture, stage, panes ?? last) });
            }}
          />
        </>
      )}
      {splitting && panes ? (
        <SplitFields {...props} splitting={splitting} panes={panes} />
      ) : (
        <FramingFields {...props} />
      )}
      {spreadName && (
        <button type="button" className="wide" onClick={props.onSpread}>
          {spreadName}
        </button>
      )}
      {transition && !isFirst && place === 'main' && (
        <Slider
          label={t('전환 길이')}
          value={transition.ms}
          {...{ min: 100, max: MAX_TRANSITION_MS, step: 100, show: inSeconds, onDone }}
          onSlide={(ms) => onSlide({ transition: { ...transition, ms } })}
        />
      )}
      {place === 'main' ? (
        <button type="button" className="wide" onClick={props.onLift}>
          {t('다른 화면 위에 얹기')}
        </button>
      ) : (
        <button type="button" className="wide" onClick={props.onSettle}>
          {t('이어진 화면으로 내리기')}
        </button>
      )}
    </div>
  );
}

function SplitFields(props: ClipProps & { splitting: Splitting; panes: Pane[] }) {
  const { panes, splitting, onSlide, onDone } = props;
  const { picture, stage, url } = splitting;
  return (
    <>
      <PanePicker
        {...{ panes, picture, stage, url, onDone }}
        onSlide={(next) => onSlide({ panes: next })}
      />
      <p className="muted">
        {t('네모를 끌어 캠과 게임을 맞춰 주세요. 이 채널은 다음에도 이대로 시작해요.')}
      </p>
      <Slider
        label={t('캠 크기')}
        value={Math.round(camSizeOf(panes) * 100)}
        {...{ min: CAM_SIZE.min * 100, max: CAM_SIZE.max * 100, show: percent, onDone }}
        onSlide={(value) => onSlide({ panes: resizeCam(panes, value / 100, picture, stage) })}
      />
    </>
  );
}

const FADES = [
  ['appearMs', t('서서히 나타나기')],
  ['vanishMs', t('서서히 사라지기')],
] as const;

function FramingFields({ clip, place, onChange, onSlide, onDone, ...on }: ClipProps) {
  const { framing } = clip;
  const { fit, x, y = 0.5, zoom = 1 } = framing;
  const slide = (patch: Partial<Framing>) => onSlide({ framing: { ...framing, ...patch } });
  return (
    <>
      <Choices
        label={t('화면 채우기')}
        options={[
          ['fill', t('꽉 채우기')],
          ['whole', t('전체 보이기')],
        ]}
        value={fit}
        onChoose={(next) => onChange({ framing: { ...framing, fit: next } })}
      />
      <Slider
        label={t('크기')}
        value={Math.round(zoom * 100)}
        {...{ min: 10, max: 400, reset: 100, show: percent, onDone }}
        onSlide={(value) => slide({ zoom: value / 100 })}
      />
      <Slider
        label={t('남길 곳')}
        value={Math.round(x * 100)}
        {...{ min: 0, max: 100, reset: 50, onDone }}
        onSlide={(value) => slide({ x: value / 100 })}
      />
      <Slider
        label={t('위아래')}
        value={Math.round(y * 100)}
        {...{ min: 0, max: 100, reset: 50, onDone }}
        onSlide={(value) => slide({ y: value / 100 })}
      />
      {place === 'over' && (
        <Slider
          label={t('불투명도')}
          value={Math.round((clip.opacity ?? 1) * 100)}
          {...{ min: 0, max: 100, reset: 100, show: percent, onDone }}
          onSlide={(value) => onSlide({ opacity: value / 100 })}
        />
      )}
      {place === 'over' &&
        FADES.map(([key, label]) => (
          <Slider
            key={key}
            label={label}
            value={clip[key] ?? 0}
            {...{ min: 0, max: 3_000, step: 100, reset: 0, show: inSeconds, onDone }}
            onSlide={(ms) => onSlide({ [key]: ms })}
          />
        ))}
      <div className="chips">
        <button type="button" className="chip" onClick={on.onTurn}>
          {t('90° 회전')}
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={framing.mirror ?? false}
          onClick={on.onMirror}
        >
          {t('좌우 반전')}
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => onChange({ framing: { fit: 'fill', x: 0.5 } })}
        >
          {t('처음대로')}
        </button>
      </div>
    </>
  );
}

function SoundTab({ clip, place, onChange, onSlide, onDone, onDetach }: ClipProps) {
  const { volume = 1, fadeInMs = 0, fadeOutMs = 0, speed = 1 } = clip;
  const fade = { min: 0, max: 5_000, step: 100, reset: 0, show: inSeconds, onDone };
  return (
    <div className="fields">
      <Slider
        label={t('소리 크기')}
        value={Math.round(volume * 100)}
        {...{ min: 0, max: MAX_VOLUME * 100, reset: 100, show: percent, onDone }}
        onSlide={(value) => onSlide({ volume: value / 100 })}
      />
      <Slider
        label={t('점점 크게')}
        value={fadeInMs}
        {...fade}
        onSlide={(ms) => onSlide({ fadeInMs: ms })}
      />
      <Slider
        label={t('점점 작게')}
        value={fadeOutMs}
        {...fade}
        onSlide={(ms) => onSlide({ fadeOutMs: ms })}
      />
      <button
        type="button"
        className="wide"
        aria-pressed={volume === 0}
        onClick={() => onChange({ volume: volume === 0 ? 1 : 0 })}
      >
        {volume === 0 ? t('소리 켜기') : t('소리 끄기')}
      </button>
      {place !== 'sounds' && (
        <button type="button" className="wide" disabled={volume === 0} onClick={onDetach}>
          {t('소리 떼어 내기')}
        </button>
      )}
      {!isHeard(speed) && (
        <p className="muted">{t('0.5배보다 느리거나 4배보다 빠르면 소리가 꺼져요.')}</p>
      )}
    </div>
  );
}

function SpeedTab({ clip, onChange, onSlide, onDone }: ClipProps) {
  const { speed = 1 } = clip;
  const rounded = (value: number) => Math.round(value * 100) / 100;
  return (
    <div className="fields">
      <Choices
        label={t('자주 쓰는 속도')}
        options={[0.5, 1, 1.25, 1.5, 2, 4].map((value) => [value, t('{0}배', value)] as const)}
        value={speed}
        onChoose={(value) => onChange({ speed: value })}
      />
      <Slider
        label={t('속도')}
        // 0.5배와 2배가 1배에서 똑같이 떨어져 있게 한다.
        value={Math.log2(speed)}
        {...{ min: Math.log2(MIN_SPEED), max: Math.log2(MAX_SPEED), step: 0.01, reset: 0, onDone }}
        show={(value) => t('{0}배', rounded(2 ** value))}
        onSlide={(value) => {
          const next = Math.min(Math.max(rounded(2 ** value), MIN_SPEED), MAX_SPEED);
          onSlide({ speed: next });
        }}
      />
      {!isHeard(speed) && (
        <p className="muted">{t('0.5배보다 느리거나 4배보다 빠르면 소리가 꺼져요.')}</p>
      )}
    </div>
  );
}

const TONES: [keyof Omit<Tone, 'filter' | 'amount'>, string][] = [
  ['brightness', t('밝기')],
  ['contrast', t('대비')],
  ['saturation', t('채도')],
  ['warmth', t('색온도')],
];

function ToneTab({ clip, onChange, onSlide, onDone }: ClipProps) {
  const tone = clip.tone ?? {};
  return (
    <div className="fields">
      {tone.filter && (
        <Slider
          label={t('필터 세기')}
          value={Math.round((tone.amount ?? 1) * 100)}
          {...{ min: 0, max: 100, reset: 100, show: percent, onDone }}
          onSlide={(value) => onSlide({ tone: { ...tone, amount: value / 100 } })}
        />
      )}
      {TONES.map(([key, label]) => (
        <Slider
          key={key}
          label={label}
          value={Math.round((tone[key] ?? 0) * 100)}
          {...{ min: -100, max: 100, reset: 0, onDone }}
          onSlide={(value) => onSlide({ tone: { ...tone, [key]: value / 100 } })}
        />
      ))}
      <button
        type="button"
        className="wide"
        disabled={!clip.tone}
        onClick={() => onChange({ tone: undefined })}
      >
        {t('색 처음대로')}
      </button>
    </div>
  );
}

type EffectPatch = (effect: Effect) => Partial<Omit<Effect, 'id' | 'kind'>>;

interface EffectProps {
  effect: Effect;
  /** 편집본에 얹은 화면이 있는지 */
  hasOver: boolean;
  onChange: (to: EffectPatch) => void;
  onSlide: (to: EffectPatch) => void;
  onDone: () => void;
}

/** 고른 효과의 정도와 씌울 곳을 고친다. */
export function EffectInspector({ effect, hasOver, onChange, onSlide, onDone }: EffectProps) {
  const { kind, amount, area, sparesOver, startMs, endMs } = effect;
  const { label, amountName, amount: first } = infoOf(kind);
  return (
    <div className="fields">
      <h3>{label}</h3>
      <Slider
        label={amountName}
        value={Math.round(amount * 100)}
        {...{ min: 1, max: 100, reset: first * 100, show: percent, onDone }}
        onSlide={(value) => onSlide(() => ({ amount: value / 100 }))}
      />
      {isGradual(kind) && (
        <Slider
          label={t('길이')}
          value={endMs - startMs}
          {...{ min: MIN_CLIP_MS, max: 5_000, step: 100, show: inSeconds, onDone }}
          onSlide={(ms) =>
            onSlide((one) =>
              // 끝에서 어두워지는 것은 끝을 그대로 둔다.
              kind === 'fadeOut'
                ? { startMs: Math.max(0, one.endMs - ms) }
                : { endMs: one.startMs + ms },
            )
          }
        />
      )}
      {hasOver && (
        <label className="check">
          <input
            type="checkbox"
            checked={!sparesOver}
            onChange={(event) => {
              const isSpared = !event.target.checked || undefined;
              onChange(() => ({ sparesOver: isSpared }));
            }}
          />
          {t('얹은 화면에도 씌우기')}
        </label>
      )}
      {hasArea(kind) && (
        <>
          <span className="muted">{t('씌울 곳')}</span>
          <Choices
            label={t('씌울 곳')}
            options={[
              ['all', t('화면 전체')],
              ['part', t('일부만')],
            ]}
            value={area ? 'part' : 'all'}
            onChoose={(where) =>
              onChange((one) => ({ area: where === 'part' ? (one.area ?? FIRST_AREA) : undefined }))
            }
          />
        </>
      )}
      {area && (
        <AreaFields
          area={area}
          onSlide={(next) => onSlide(() => ({ area: next }))}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function AreaFields({
  area,
  onSlide,
  onDone,
}: {
  area: Rect;
  onSlide: (area: Rect) => void;
  onDone: () => void;
}) {
  const { x, y, width, height } = area;
  /** 가운데가 있는 곳 */
  const place = (label: string, from: number, size: number, to: (by: number) => Rect) => (
    <Slider
      label={label}
      value={Math.round((from + size / 2) * 100)}
      {...{ min: Math.round(size * 50), max: Math.round(100 - size * 50), show: percent, onDone }}
      onSlide={(value) => onSlide(to(value / 100 - from - size / 2))}
    />
  );
  const size = (label: string, now: number, key: 'width' | 'height') => (
    <Slider
      label={label}
      value={Math.round(now * 100)}
      {...{ min: 4, max: 100, show: percent, onDone }}
      onSlide={(value) => onSlide(sizedArea(area, { [key]: value / 100 }))}
    />
  );
  return (
    <>
      <p className="muted">{t('화면에서 네모를 끌어 옮기고, 모서리를 끌어 크기를 바꿔도 돼요.')}</p>
      {place(t('가로 자리'), x, width, (by) => movedArea(area, by, 0))}
      {place(t('세로 자리'), y, height, (by) => movedArea(area, 0, by))}
      {size(t('너비'), width, 'width')}
      {size(t('높이'), height, 'height')}
    </>
  );
}

type Patch = Partial<Omit<TextBlock, 'id'>>;

interface TextProps {
  block: TextBlock;
  /** 자막이면 모양을 함께 바꿀지 */
  isTogether: boolean;
  onTogether: (isTogether: boolean) => void;
  onChange: (patch: Patch) => void;
  onSlide: (patch: Patch) => void;
  onDone: () => void;
}

const ENTRANCES = [
  [undefined, t('없음')],
  ['fade', t('서서히')],
  ['pop', t('톡 튀기')],
  ['rise', t('올라오기')],
] as const;
const ALIGNS = [
  ['left', t('왼쪽')],
  [undefined, t('가운데')],
  ['right', t('오른쪽')],
] as const;

/** 고른 글자의 내용과 모양을 고친다. */
export function TextInspector(props: TextProps) {
  const { block, isTogether, onTogether, onChange, onSlide, onDone } = props;
  const { style } = block;
  const change = (patch: Partial<TextStyle>) => onChange({ style: { ...style, ...patch } });
  const slide = (patch: Partial<TextStyle>) => onSlide({ style: { ...style, ...patch } });
  const color = (
    label: string,
    key: 'color' | 'stroke' | 'box' | 'highlight',
    first: string,
    tail = '',
  ) => {
    const value = style[key];
    return (
      <div className="color">
        {key === 'color' ? (
          <span>{label}</span>
        ) : (
          <label>
            <input
              type="checkbox"
              checked={value !== undefined}
              onChange={(event) =>
                change({
                  [key]: event.target.checked ? first + tail : undefined,
                  ...(key === 'stroke' && { strokeWidth: style.strokeWidth ?? 0.14 }),
                })
              }
            />
            {label}
          </label>
        )}
        {value && (
          <input
            type="color"
            aria-label={t('{0} 색', label)}
            value={value.slice(0, 7)}
            onChange={(event) => slide({ [key]: event.target.value + (value.slice(7) || tail) })}
            onBlur={onDone}
          />
        )}
      </div>
    );
  };
  return (
    <div className="fields">
      <textarea
        aria-label={t('글자 내용')}
        rows={3}
        value={block.text}
        onChange={(event) => onSlide({ text: event.target.value })}
        onBlur={onDone}
        spellCheck={false}
      />
      {block.isCaption && (
        <label className="check">
          <input
            type="checkbox"
            checked={isTogether}
            onChange={(event) => onTogether(event.target.checked)}
          />
          {t('모든 자막의 모양과 자리를 함께 바꾸기')}
        </label>
      )}
      <div className="looks" role="group" aria-label={t('글자 모양')}>
        {TEXT_LOOKS.map((look) => (
          <button
            key={look.name}
            type="button"
            title={look.name}
            aria-label={t('{0} 모양', look.name)}
            onClick={() => change({ stroke: undefined, box: undefined, ...look.style })}
          >
            <TextSample {...look} sample={t('가')} />
          </button>
        ))}
      </div>
      <label className="field-row">
        {t('글꼴')}
        <select value={style.font} onChange={(event) => change({ font: event.target.value })}>
          {[...new Set([style.font, ...installedFonts()])].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <Slider
        label={t('글자 크기')}
        value={style.size}
        {...{ min: 20, max: 300, onDone }}
        onSlide={(size) => slide({ size })}
      />
      <div className="colors">
        {color(t('글자'), 'color', '#ffffff')}
        {color(t('외곽선'), 'stroke', '#000000')}
        {color(t('바탕'), 'box', '#000000', 'cc')}
        {color(t('말하는 낱말'), 'highlight', '#ffe14d')}
      </div>
      {style.stroke && (
        <Slider
          label={t('외곽선 굵기')}
          value={Math.round((style.strokeWidth ?? 0) * 100)}
          {...{ min: 2, max: 40, onDone }}
          onSlide={(value) => slide({ strokeWidth: value / 100 })}
        />
      )}
      <div className="chips">
        <button
          type="button"
          className="chip"
          aria-pressed={style.isBold}
          onClick={() => change({ isBold: !style.isBold })}
        >
          {t('굵게')}
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={style.hasShadow ?? false}
          onClick={() => change({ hasShadow: !style.hasShadow })}
        >
          {t('그림자')}
        </button>
      </div>
      <Choices
        label={t('정렬')}
        options={ALIGNS}
        value={style.align}
        onChoose={(align) => change({ align })}
      />
      <span className="muted">{t('나타나는 모습')}</span>
      <Choices
        label={t('나타나는 모습')}
        options={ENTRANCES}
        value={style.entrance}
        onChoose={(entrance) => change({ entrance })}
      />
      <Slider
        label={t('기울기')}
        value={style.tilt ?? 0}
        {...{ min: -45, max: 45, reset: 0, show: (v: number) => `${v}°`, onDone }}
        onSlide={(tilt) => slide({ tilt })}
      />
      <Slider
        label={t('가로 자리')}
        value={Math.round(block.x * 100)}
        {...{ min: 0, max: 100, reset: 50, onDone }}
        onSlide={(value) => onSlide({ x: value / 100 })}
      />
      <Slider
        label={t('세로 자리')}
        value={Math.round(block.y * 100)}
        {...{ min: 0, max: 100, reset: 50, onDone }}
        onSlide={(value) => onSlide({ y: value / 100 })}
      />
    </div>
  );
}
