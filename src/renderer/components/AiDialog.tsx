import { t } from '@/core/language';
import { useEffect, useRef, useState } from 'react';
import {
  PROVIDERS,
  providerOf,
  type AiDraft,
  type AiFailure,
  type AiProvider,
  type AiView,
} from '@/core/ai';
import { AI_PROBLEMS } from '../problems';

interface Props {
  settings: AiView;
  onSaved: () => void;
  onClose: () => void;
}

const firstDraft = ({ saved }: AiView, provider: AiProvider): AiDraft => ({
  provider,
  model: saved[provider]?.model ?? providerOf(provider).model,
  ...(provider === 'custom' && {
    address: saved.custom?.address ?? 'http://localhost:11434/v1',
  }),
});

/** 편집을 맡길 AI와 API 키를 정하는 창 */
export function AiDialog({ settings, onSaved, onClose }: Props) {
  const [draft, setDraft] = useState(() => firstDraft(settings, settings.now ?? 'claude'));
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [doing, setDoing] = useState<'save' | 'models' | null>(null);
  const [problem, setProblem] = useState<AiFailure | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);

  const { provider } = draft;
  const info = providerOf(provider);
  const isCustom = provider === 'custom';
  const saved = settings.saved[provider];
  const hasKey = Boolean(saved?.hasKey) && saved?.address === draft.address;
  const filled: AiDraft = {
    ...draft,
    model: draft.model.trim(),
    ...(isCustom && { address: draft.address!.trim().replace(/\/+$/, '') }),
    ...(key.trim() && { key: key.trim() }),
  };
  const canAsk = isCustom || hasKey || key.trim() !== '';
  const change = (patch: Partial<AiDraft>) => {
    setProblem(null);
    setDraft({ ...draft, ...patch });
  };

  const load = async () => {
    setDoing('models');
    setProblem(null);
    const found = await window.lorecut.aiModels(filled);
    setDoing(null);
    if (found.ok) setModels(found.models);
    else setProblem(found);
  };
  const save = async () => {
    setDoing('save');
    setProblem(null);
    const done = await window.lorecut.saveAi(filled);
    setDoing(null);
    if (done.ok) onSaved();
    else setProblem(done);
  };

  return (
    <dialog
      ref={dialog}
      className="ai-dialog"
      aria-label={t('AI 설정')}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canAsk && filled.model && !doing) void save();
        }}
      >
        <h2>{t('AI 설정')}</h2>
        <p className="muted">
          {t('쓰던 AI의 API 키를 넣으면 그 AI가 편집해요. 요금은 그 계정에서 나가요.')}
        </p>
        <label>
          {t('쓸 AI')}
          <select
            value={provider}
            disabled={doing !== null}
            onChange={(event) => {
              setDraft(firstDraft(settings, event.target.value as AiProvider));
              setKey('');
              setModels([]);
              setProblem(null);
            }}
          >
            {PROVIDERS.map((one) => (
              <option key={one.provider} value={one.provider}>
                {one.name}
              </option>
            ))}
          </select>
        </label>
        {isCustom && (
          <label>
            {t('API 주소')}
            <input
              value={draft.address}
              placeholder="https://…/v1"
              spellCheck={false}
              onChange={(event) => change({ address: event.target.value })}
            />
          </label>
        )}
        <label>
          {t('API 키')}
          {isCustom && t(' (없으면 비워 두세요)')}
          <input
            type="password"
            autoComplete="off"
            value={key}
            placeholder={hasKey ? t('저장해 둔 키를 써요') : t('키를 붙여 넣으세요')}
            onChange={(event) => {
              setKey(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        {info.keyPage && (
          <button
            type="button"
            className="link"
            onClick={() => void window.lorecut.openKeyPage(provider)}
          >
            {t('{0} 키 만들러 가기', info.name)}
          </button>
        )}
        <label>
          {t('모델')}
          <input
            list="ai-models"
            value={draft.model}
            placeholder={t('모델 이름')}
            spellCheck={false}
            onChange={(event) => change({ model: event.target.value })}
          />
          <datalist id="ai-models">
            {models.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
        </label>
        <div className="ai-models">
          <button type="button" disabled={!canAsk || doing !== null} onClick={() => void load()}>
            {doing === 'models' ? t('불러오는 중') : t('모델 목록 불러오기')}
          </button>
          {models.length > 0 && (
            <select
              aria-label={t('쓸 수 있는 모델')}
              value={models.includes(draft.model) ? draft.model : ''}
              onChange={(event) => change({ model: event.target.value })}
            >
              <option value="" disabled>
                {t('{0}개 가운데 고르기', models.length)}
              </option>
              {models.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          )}
        </div>
        <p className="muted">
          {t(
            '부탁할 때마다 받아쓴 글, 채팅, 방송 제목, 짤에 적은 글, 파일 이름을 보내요. 방송인이 부른 닉네임이 섞일 수 있어요. 영상과 소리는 보내지 않아요. {0}',
            info.dataUse,
          )}
        </p>
        <p className="muted">
          {t(
            '얼마나 드는지는 모델마다 달라요. 시험에서는 Claude Sonnet 5.5로 부탁 한 번에 평균 40원이었어요. 키는 이 컴퓨터에만 잠가서 저장해요.',
          )}
        </p>
        {problem && (
          <div className="problem" role="alert">
            {AI_PROBLEMS[problem.reason]}
            {problem.detail && <small>{t(problem.detail)}</small>}
          </div>
        )}
        <button
          type="submit"
          className="primary wide"
          disabled={!canAsk || !filled.model || doing !== null}
        >
          {doing === 'save' ? t('확인하는 중') : t('확인하고 저장')}
        </button>
        <div className="ai-foot">
          {saved && (
            <button
              type="button"
              disabled={doing !== null}
              onClick={() => void window.lorecut.forgetAi(provider).then(onSaved)}
            >
              {t('저장한 키 지우기')}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {t('닫기')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
