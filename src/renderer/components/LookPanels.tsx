import { t } from '@/core/language';
import type { CSSProperties } from 'react';
import { EFFECTS, type EffectKind } from '@/core/effect';
import { MOTIONS, TRANSITIONS, type Motion, type TransitionKind } from '@/core/stage';
import { TEXT_LOOKS, type TextLook } from '@/core/text';
import { FILTERS, type FilterName } from '@/core/tone';
import { toneFilter } from '../tone-filter';

// 골라서 바로 입히는 것들. 고른 클립에, 고르지 않았으면 재생 위치의 클립에 입힌다.

interface TileProps<T> {
  label: string;
  value: T | undefined;
  options: readonly (readonly [T, string])[];
  /** 견본에 붙일 이름 */
  kind: string;
  disabled: boolean;
  onChoose: (value: T) => void;
}

function Tiles<T extends string | undefined>(props: TileProps<T>) {
  return (
    <div className="tiles" role="group" aria-label={props.label}>
      {props.options.map(([value, name]) => (
        <button
          key={name}
          type="button"
          aria-pressed={props.value === value}
          disabled={props.disabled}
          onClick={() => props.onChoose(value)}
        >
          <span className={`sample ${props.kind} ${value ?? 'none'}`}>
            <i />
            <i />
          </span>
          {name}
        </button>
      ))}
    </div>
  );
}

interface ChooseProps<T> {
  value: T | undefined;
  /** 입힐 클립이 없는지 */
  disabled: boolean;
  onChoose: (value: T | undefined) => void;
}

export const MotionPanel = (props: ChooseProps<Motion>) => (
  <>
    <h3>{t('움직임')}</h3>
    <Tiles
      {...props}
      label={t('움직임')}
      kind="motion"
      options={[[undefined, t('없음')], ...MOTIONS]}
    />
  </>
);

interface EffectProps {
  /** 고른 효과. 견본에 테두리를 두른다 */
  value: EffectKind | undefined;
  disabled: boolean;
  onAdd: (kind: EffectKind) => void;
}

/** 장면 위에 씌우는 효과. 누를 때마다 하나씩 더 씌운다 */
export const EffectPanel = ({ value, disabled, onAdd }: EffectProps) => (
  <>
    <h3>{t('장면 위에 씌우기')}</h3>
    <p className="muted">
      {t(
        '고른 장면에 씌워요. 고르지 않았으면 지금 위치부터 3초예요. 타임라인에서 끌어 길이를 바꿔요.',
      )}
    </p>
    <Tiles
      label={t('장면 위에 씌우기')}
      kind="effect"
      options={EFFECTS.map((effect) => [effect.kind, effect.label] as const)}
      value={value}
      disabled={disabled}
      onChoose={onAdd}
    />
  </>
);

export const TransitionPanel = ({
  onSpread,
  ...props
}: ChooseProps<TransitionKind> & { onSpread: () => void }) => (
  <>
    <p className="muted">{t('앞 클립에서 넘어오는 모습이에요. 맨 앞 클립에는 넣을 수 없어요.')}</p>
    <Tiles
      {...props}
      label={t('전환')}
      kind="transition"
      options={[[undefined, t('없음')], ...TRANSITIONS]}
    />
    <button type="button" className="wide" disabled={props.disabled} onClick={onSpread}>
      {t('모든 클립 사이에 넣기')}
    </button>
  </>
);

interface FilterProps extends ChooseProps<FilterName> {
  /** 견본으로 쓸 그림 */
  picture: string | null;
}

export const FilterPanel = ({ value, disabled, picture, onChoose }: FilterProps) => (
  <div className="tiles" role="group" aria-label={t('필터')}>
    {[{ name: undefined, label: t('없음'), matrix: null }, ...FILTERS].map((filter) => (
      <button
        key={filter.label}
        type="button"
        aria-pressed={value === filter.name}
        disabled={disabled}
        onClick={() => onChoose(filter.name)}
      >
        <span className="sample" style={{ filter: toneFilter(filter.matrix) }}>
          {picture ? <img src={picture} alt="" /> : <span className="swatch" />}
        </span>
        {filter.label}
      </button>
    ))}
  </div>
);

export const TextPanel = ({ onAdd }: { onAdd: (look: TextLook) => void }) => (
  <>
    <button type="button" className="primary wide" onClick={() => onAdd(TEXT_LOOKS[0]!)}>
      {t('글자 넣기')}
    </button>
    <div className="tiles wide-tiles" role="group" aria-label={t('글자 모양')}>
      {TEXT_LOOKS.map((look) => (
        <button key={look.name} type="button" title={look.name} onClick={() => onAdd(look)}>
          <TextSample {...look} />
          {look.name}
        </button>
      ))}
    </div>
  </>
);

/** 글자 모양의 견본 */
export function TextSample({ sample, style }: TextLook) {
  const look: CSSProperties = {
    color: style.color,
    fontWeight: style.isBold ? 700 : 400,
    background: style.box,
    WebkitTextStroke: style.stroke && `3px ${style.stroke}`,
    textShadow: style.hasShadow ? '0 1px 4px #000' : undefined,
    rotate: `${style.tilt ?? 0}deg`,
  };
  return (
    <span className="sample text">
      <b style={look}>{sample}</b>
    </span>
  );
}
