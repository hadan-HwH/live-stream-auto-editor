import { t } from '@/core/language';
import { useEffect, useState } from 'react';
import type { Broadcast } from '@/core/types';

interface Props {
  broadcast: Broadcast;
  onChange: (name: string) => void;
}

/** 영상 파일로 시작한 방송이 누구의 것인지 적는 칸. 짤이 방송인마다 모이는 데 쓴다. */
export function ChannelField({ broadcast: { title, channel }, onChange }: Props) {
  const saved = channel === title ? '' : channel;
  const [name, setName] = useState(saved);
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => {
    void window.lorecut.broadcasts().then((all) => {
      const named = all.filter((one) => one.channel !== one.title);
      setKnown([...new Set(named.map((one) => one.channel))]);
    });
  }, []);
  return (
    <label className="spoken">
      {t('방송인')}
      <input
        value={name}
        list="known-channels"
        placeholder={t('누구 방송인지')}
        title={t('적어 두면 이 방송의 짤이 그 방송인의 칸에 모여요.')}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          // 한글을 조합하는 중에 누른 Enter는 글자를 끝내는 것이다.
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
        onBlur={() => name.trim() !== saved && onChange(name)}
      />
      <datalist id="known-channels">
        {known.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
    </label>
  );
}
