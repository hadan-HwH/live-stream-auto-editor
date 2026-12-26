import { language, LANGUAGES, t, type Language } from '@/core/language';
import { useEffect, useState, type FormEvent } from 'react';
import type { EditSummary } from '@/core/edit';
import type { VideoProblem } from '@/core/api';
import { originName } from '@/core/replay-link';
import { formatDate, formatLength, formatSceneLength } from '@/core/time';
import type { BroadcastSummary } from '@/core/types';
import { FindStatus } from '../components/FindStatus';
import { VIDEO_PROBLEMS } from '../problems';
import { useFind } from '../use-find';

interface Props {
  onOpen: (id: number) => void;
  onOpenEdit: (id: number) => void;
  onOpenLibrary: () => void;
  /** 숏츠를 뽑는 중이라 화면을 새로 고치면 안 되는지 */
  isBusy: boolean;
}

export function HomeScreen({ onOpen, onOpenEdit, onOpenLibrary, isBusy }: Props) {
  const [link, setLink] = useState('');
  const [broadcasts, setBroadcasts] = useState<BroadcastSummary[]>([]);
  const [edits, setEdits] = useState<EditSummary[]>([]);
  const finding = useFind(onOpen);
  const [videoProblem, setVideoProblem] = useState<VideoProblem | null>(null);
  const loadEdits = async () => setEdits(await window.lorecut.edits());
  useEffect(() => {
    void window.lorecut.broadcasts().then(setBroadcasts);
    void loadEdits();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setVideoProblem(null);
    void finding.find(link);
  };
  const startFromVideo = async () => {
    const result = await window.lorecut.startFromVideo();
    if (!result) return;
    if (result.ok) onOpen(result.id);
    else setVideoProblem(result.reason);
  };

  return (
    <main className="home">
      <nav>
        <select
          aria-label="언어 / Language"
          value={language()}
          disabled={isBusy || finding.running}
          onChange={(event) =>
            void window.lorecut
              .setLanguage(event.target.value as Language)
              .then(() => window.location.reload())
          }
        >
          {LANGUAGES.map(([key, name]) => (
            <option key={key} value={key} lang={key}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" onClick={onOpenLibrary}>
          {t('짤 보관함')}
        </button>
      </nav>
      <h1>{t('방송에서 쓸 장면 찾기')}</h1>
      <p className="muted">
        {t('치지직, SOOP, 유튜브 다시보기 링크를 넣으면 채팅 반응이 터진 곳을 찾아 드려요.')}
      </p>
      <form onSubmit={submit}>
        <label htmlFor="link">{t('다시보기 링크')}</label>
        <div className="link">
          <input
            id="link"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://…"
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
          <button type="submit" className="primary" disabled={finding.running}>
            {t('장면 찾기')}
          </button>
        </div>
      </form>
      <FindStatus {...finding} />
      <div className="from-video">
        <button type="button" disabled={finding.running} onClick={() => void startFromVideo()}>
          {t('영상 파일로 시작')}
        </button>
        <p className="muted">
          {t(
            '링크가 없어도 돼요. 방송인이 한 말과 크게 말한 곳으로 장면을 찾아요. 트위치 방송도 영상 파일로 시작해 주세요.',
          )}
        </p>
      </div>
      {videoProblem && (
        <p className="problem" role="alert">
          {VIDEO_PROBLEMS[videoProblem]}
        </p>
      )}

      {edits.length > 0 && (
        <section>
          <h2>{t('편집본')}</h2>
          <ul className="rows" aria-label={t('편집본')}>
            {edits.map((edit) => (
              <EditRow
                key={edit.id}
                edit={edit}
                onOpen={() => onOpenEdit(edit.id)}
                onDelete={() => void window.lorecut.deleteEdit(edit.id).then(loadEdits)}
              />
            ))}
          </ul>
        </section>
      )}

      {broadcasts.length > 0 && (
        <section>
          <h2>{t('찾아본 방송')}</h2>
          <ul className="rows" aria-label={t('찾아본 방송')}>
            {broadcasts.map((broadcast) => (
              <li key={broadcast.id}>
                <button
                  type="button"
                  className="row"
                  disabled={finding.running}
                  onClick={() => onOpen(broadcast.id)}
                >
                  <span className="title">{broadcast.title}</span>
                  <span className="muted">{describe(broadcast)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

interface EditRowProps {
  edit: EditSummary;
  onOpen: () => void;
  onDelete: () => void;
}

function EditRow({ edit, onOpen, onDelete }: EditRowProps) {
  const { name, title, clipCount, lengthMs, shortCount } = edit;
  const [asking, setAsking] = useState(false);
  const facts = [
    name !== title && title,
    t('클립 {0}개', clipCount),
    clipCount > 0 && formatSceneLength(lengthMs),
    shortCount > 0 && t('MP4로 뽑음'),
  ];
  return (
    <li>
      <button type="button" className="row" onClick={onOpen}>
        <span className="title">{name || title}</span>
        <span className="muted">{facts.filter(Boolean).join(' · ')}</span>
      </button>
      {asking ? (
        <div className="row-ask">
          <span className="muted">{t('뽑은 MP4는 남아요.')}</span>
          <button type="button" onClick={onDelete}>
            {t('편집본 지우기')}
          </button>
          <button type="button" onClick={() => setAsking(false)}>
            {t('그대로 두기')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)}>
          {t('지우기')}
        </button>
      )}
    </li>
  );
}

function describe(broadcast: BroadcastSummary) {
  const { platform, title, channel, startedAt, durationMs, pickedCount, chatStatus } = broadcast;
  return [
    originName(platform),
    channel !== title && channel,
    startedAt && formatDate(startedAt),
    formatLength(durationMs),
    pickedCount > 0 && t('{0}개 고름', pickedCount),
    chatStatus === 'partial' && t('채팅을 일부만 받음'),
  ]
    .filter(Boolean)
    .join(' · ');
}
