import { t } from '@/core/language';
import { useState, type FormEvent } from 'react';
import { nameFor, parseTags, tagsFor, type MemeKind, type MemeLabel } from '@/core/meme';
import { holds, type Source } from '@/core/source';
import type { Candidate, Span } from '@/core/types';
import { VIDEO_PROBLEMS } from '../problems';
import type { Saving } from '../use-save-meme';
import { KindSelect, whenFor } from './LabelForm';

interface Props {
  title: string;
  candidate: Candidate;
  scene: Span;
  source: Source | undefined;
  saving: Saving;
  onSave: (label: MemeLabel) => void;
  onSaveAgain: () => void;
  onLink: () => void;
  onOpenLibrary: () => void;
}

/** 이름과 태그, 종류와 언제 쓰나를 붙여 짤로 저장한다. 모두 비워도 저장된다. 저장할 수 없거나 막 저장했으면 같은 자리에 그렇게 적는다. */
export function MemeForm(props: Props) {
  const { title, candidate, scene, source, saving, onSave } = props;
  const [name, setName] = useState('');
  const [tags, setTags] = useState(() => tagsFor(candidate.reasons).join(', '));
  // 시청자가 같은 말을 쏟아 낸 장면이면 유행어다.
  const [kind, setKind] = useState<MemeKind | undefined>(() =>
    candidate.reasons.some((r) => r.reaction === 'word') ? 'catchphrase' : undefined,
  );
  const [when, setWhen] = useState('');
  const isSaving = saving.status === 'running';

  if (source?.status !== 'linked') {
    return (
      <p className="meme-form muted">
        {source
          ? t('영상 파일이 없어서 저장할 수 없어요.')
          : t('짤로 저장하려면 이 방송의 영상 파일이 필요해요.')}
        <button type="button" onClick={props.onLink}>
          {source ? t('다시 연결') : t('영상 파일 연결')}
        </button>
      </p>
    );
  }
  if (!holds(source, scene)) {
    return <p className="meme-form muted">{t('연결한 파일에 없는 장면이에요.')}</p>;
  }
  if (saving.status === 'saved' && saving.peakMs === candidate.peakMs) {
    return (
      <p className="meme-form" role="status">
        <span className="saved-name">‘{saving.name}’</span>
        {t(' 저장했어요.')}
        <button type="button" onClick={props.onOpenLibrary}>
          {t('보관함에서 보기')}
        </button>
        <button type="button" onClick={props.onSaveAgain}>
          {t('한 번 더 저장')}
        </button>
      </p>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    onSave({
      ...{ name: name.trim() || nameFor(title, scene.startMs), tags: parseTags(tags) },
      ...{ kind, when: when.trim() },
    });
  };
  return (
    <>
      <form className="meme-form" onSubmit={submit}>
        <input
          aria-label={t('이름')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t('이름 (비우면 방송 제목)')}
        />
        <input
          aria-label={t('태그')}
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          placeholder={t('태그 (쉼표로 나누기)')}
        />
        <KindSelect value={kind} onChange={setKind} none={t('종류')} />
        <input
          className="when"
          aria-label={t('언제 쓰나')}
          value={when}
          onChange={(event) => setWhen(event.target.value)}
          placeholder={t('언제 쓰나 (예: {0})', whenFor(kind))}
        />
        <button type="submit" className="primary" disabled={isSaving}>
          {isSaving ? t('저장하는 중 {0}%', Math.floor(saving.ratio * 100)) : t('짤로 저장')}
        </button>
      </form>
      {saving.problem && (
        <p className="problem" role="alert">
          {t('‘{0}’ 저장하지 못했어요. {1}', saving.name, VIDEO_PROBLEMS[saving.problem])}
        </p>
      )}
    </>
  );
}
