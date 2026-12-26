import { t } from '@/core/language';
import { saidParts } from '@/core/meme';

interface Props {
  /** 짤에서 방송인이 한 말. 받아쓴 글이 없으면 비어 있고, 아무것도 보여주지 않는다 */
  text: string | undefined;
  /** 짤을 찾는 말. 여기서 찾았으면 표시한다 */
  query: string;
}

export function Said({ text, query }: Props) {
  if (!text) return null;
  return (
    <p className="said">
      <span className="who">{t('말')}</span>{' '}
      {saidParts(text, query).map((part, i) =>
        part.isMatch ? <mark key={i}>{part.text}</mark> : part.text,
      )}
    </p>
  );
}
