import { t } from '@/core/language';
interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** 값을 읽는 말. 적지 않으면 숫자 그대로다 */
  show?: (value: number) => string;
  /** 두 번 누르면 돌아갈 값 */
  reset?: number;
  /** 끄는 동안 */
  onSlide: (value: number) => void;
  /** 놓았을 때 */
  onDone: () => void;
}

export function Slider({ label, value, min, max, step = 1, show = String, ...on }: Props) {
  const { reset, onSlide, onDone } = on;
  return (
    <label
      className="slider"
      title={reset === undefined ? undefined : t('두 번 누르면 처음 값으로')}
    >
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={show(value)}
        {...{ min, max, step, value }}
        onChange={(event) => onSlide(Number(event.target.value))}
        onPointerUp={onDone}
        onKeyUp={onDone}
        onBlur={onDone}
        onDoubleClick={() => {
          if (reset === undefined) return;
          onSlide(reset);
          onDone();
        }}
      />
      <output className="number">{show(value)}</output>
    </label>
  );
}

interface ChoicesProps<T> {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChoose: (value: T) => void;
}

/** 몇 개 가운데 하나를 고르는 버튼들 */
export const Choices = <T extends string | number | undefined>(props: ChoicesProps<T>) => (
  <div className="chips" role="group" aria-label={props.label}>
    {props.options.map(([value, name]) => (
      <button
        key={name}
        type="button"
        className="chip"
        aria-pressed={value === props.value}
        onClick={() => props.onChoose(value)}
      >
        {name}
      </button>
    ))}
  </div>
);
