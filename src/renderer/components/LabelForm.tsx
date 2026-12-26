import { t } from '@/core/language';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  isFileMeme,
  MEME_KINDS,
  nameFor,
  nameFromFile,
  parseTags,
  type MemeKind,
  type MemeLabel,
  type ShelvedMeme,
} from '@/core/meme';

interface Props {
  meme: ShelvedMeme;
  onSave: (label: MemeLabel) => Promise<void>;
  onClose: () => void;
}

/** 짤에 적은 것을 고친다. 저장하지 못하면 적던 것을 그대로 두고 알려준다. */
export function LabelForm({ meme, onSave, onClose }: Props) {
  const [name, setName] = useState(meme.name);
  const [tags, setTags] = useState(() => meme.tags.join(', '));
  const [kind, setKind] = useState(meme.kind);
  const [line, setLine] = useState(meme.line ?? '');
  const [when, setWhen] = useState(meme.when ?? '');
  const [isFailed, setFailed] = useState(false);
  const isCommon = meme.channel === null;
  const unnamed = isFileMeme(meme)
    ? nameFromFile(meme.media.name)
    : nameFor(meme.title, meme.startMs);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFailed(false);
    try {
      await onSave({
        ...{ name: name.trim() || unnamed, tags: parseTags(tags), kind },
        ...{ line: line.trim(), when: when.trim() },
      });
    } catch (error) {
      console.error(error);
      setFailed(true);
      return;
    }
    onClose();
  };
  const cancelOnEscape = ({ key, nativeEvent }: KeyboardEvent) => {
    // 한글을 치는 중에 누른 Esc는 글자를 끝내는 것이다.
    if (key === 'Escape' && !nativeEvent.isComposing) onClose();
  };
  return (
    <form className="label-form" onSubmit={(e) => void submit(e)} onKeyDown={cancelOnEscape}>
      <label>
        {t('이름')}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={isFileMeme(meme) ? t('비우면 파일 이름') : t('비우면 방송 제목')}
          autoFocus
        />
      </label>
      <label>
        {t('태그')}
        <input
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          placeholder={t('쉼표로 나누기')}
        />
      </label>
      {!isCommon && (
        <label>
          {t('종류')}
          <KindSelect value={kind} onChange={setKind} none={t('안 정함')} />
        </label>
      )}
      <label>
        {t('한 줄')}
        <input
          value={line}
          onChange={(event) => setLine(event.target.value)}
          placeholder={isCommon ? t('무슨 밈인지') : t('무슨 일이었는지')}
        />
      </label>
      <label>
        {t('언제 쓰나')}
        <input
          value={when}
          onChange={(event) => setWhen(event.target.value)}
          placeholder={t('예: {0}', isCommon ? t('크게 망했을 때') : whenFor(kind))}
        />
      </label>
      {isFailed && (
        <p className="problem" role="alert">
          {t('고치지 못했어요. 짤 폴더에 파일을 쓸 수 있는지 확인하고 다시 눌러 주세요.')}
        </p>
      )}
      <div className="card-foot">
        <button type="submit" className="primary">
          {t('저장')}
        </button>
        <button type="button" onClick={onClose}>
          {t('그만두기')}
        </button>
      </div>
    </form>
  );
}

/** 언제 쓰나에 보여 줄 예. 종류마다 다시 꺼낼 때가 다르다. */
export const whenFor = (kind: MemeKind | undefined) =>
  (MEME_KINDS.find((one) => one.kind === kind) ?? MEME_KINDS[0]!).when;

interface SelectProps {
  value: MemeKind | undefined;
  onChange: (kind: MemeKind | undefined) => void;
  /** 고르지 않았을 때 보이는 말 */
  none: string;
}

export const KindSelect = ({ value, onChange, none }: SelectProps) => (
  <select
    aria-label={t('종류')}
    value={value ?? ''}
    onChange={(event) => onChange((event.target.value || undefined) as MemeKind | undefined)}
  >
    <option value="">{none}</option>
    {MEME_KINDS.map(({ kind, label }) => (
      <option key={kind} value={kind}>
        {label}
      </option>
    ))}
  </select>
);
