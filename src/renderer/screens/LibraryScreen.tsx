import { t } from '@/core/language';
import { useCallback, useEffect, useState } from 'react';
import { searchMemes, shelvesOf, type FileMeme, type MemeCard } from '@/core/meme';
import { MEME_ENTRIES, searchEntries } from '@/core/meme-dictionary';
import { Shelf } from '../components/Shelf';
import { noMemeFound, unreadableFiles } from '../problems';

interface Props {
  /** 맨 위에 둘 방송인. 방송을 보거나 편집하다가 열었을 때만 있다 */
  channel?: string;
  onBack: () => void;
}

export function LibraryScreen({ channel, onBack }: Props) {
  const [all, setAll] = useState<{ memes: MemeCard[]; fileMemes: FileMeme[] } | null>(null);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { lorecut } = window;
    const [memes, fileMemes] = await Promise.all([lorecut.memes(), lorecut.fileMemes()]);
    setAll({ memes, fileMemes });
  }, []);
  useEffect(() => void load(), [load]);

  if (!all) return null;
  const { memes, fileMemes } = all;
  const isSearching = query.trim() !== '';
  const shelves = shelvesOf(searchMemes(memes, query), searchMemes(fileMemes, query), channel);
  const filled = new Set(fileMemes.map((meme) => meme.entry));
  const entries = searchEntries(
    MEME_ENTRIES.filter((entry) => !filled.has(entry.name)),
    query,
  );
  const shown = shelves.filter(
    (shelf) =>
      !isSearching || shelf.memes.length > 0 || (shelf.channel === null && entries.length > 0),
  );
  const find = (text: string) => {
    setQuery(text);
    // 아래를 보고 있었어도 찾은 것이 맨 위부터 보이게 한다.
    window.scrollTo(0, 0);
  };
  const put = async (place: Pick<FileMeme, 'channel' | 'entry'>, paths?: string[]) => {
    const result = await window.lorecut.addFileMemes(place, paths);
    if (!result) return;
    setProblem(result.failed.length > 0 ? unreadableFiles(result.failed) : null);
    await load();
  };
  return (
    // 칸 밖에 놓은 파일을 앱이 열어 버리지 않게 막는다.
    <main
      className="library"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <header>
        <button type="button" onClick={onBack}>
          {t('돌아가기')}
        </button>
        <h1>{t('짤 보관함')}</h1>
        <span className="muted">{t('{0}개', memes.length + fileMemes.length)}</span>
        <input
          type="search"
          aria-label={t('짤 찾기')}
          value={query}
          onChange={(event) => find(event.target.value)}
          placeholder={t('이름, 태그, 방송, 한 말, 언제 쓰나로 찾기')}
          autoFocus
        />
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </header>
      {shown.length === 0 && <p className="empty muted">{noMemeFound(memes, query)}</p>}
      {shown.map((shelf) => (
        <Shelf
          key={shelf.channel ?? ''}
          shelf={shelf}
          query={query}
          onTag={find}
          onChanged={load}
          onPut={(place, paths) => void put(place, paths)}
          entries={shelf.channel === null ? entries : []}
        />
      ))}
    </main>
  );
}
