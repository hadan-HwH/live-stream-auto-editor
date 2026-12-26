import { DEFAULT_FONT } from '@/core/text';

/** 자막에 자주 쓰는 글꼴. 이 컴퓨터에 있는 것만 보여준다 */
const CANDIDATES = [
  DEFAULT_FONT,
  'Black Han Sans',
  'Do Hyeon',
  'Jua',
  'BM JUA',
  'BM DOHYEON',
  'BM HANNA Pro',
  'BM YEONSUNG',
  'Gmarket Sans',
  'Pretendard',
  'Noto Sans KR',
  'NanumGothic',
  'Nanum Gothic',
  'NanumSquare',
  'NanumMyeongjo',
  'Nanum Pen Script',
  'Cafe24 Ssurround',
  'AppleMyungjo',
  'AppleGothic',
  'Impact',
  'Arial Black',
  'Marker Felt',
];

let found: string[] | undefined;
/** 없는 글꼴은 대신 쓰는 글꼴과 너비가 똑같다. 그래서 두 가지로 재 본다. */
export function installedFonts(): string[] {
  if (found) return found;
  const ctx = document.createElement('canvas').getContext('2d')!;
  const widthOf = (font: string) => {
    ctx.font = `40px ${font}`;
    return ctx.measureText('가나다 ABC iii').width;
  };
  found = CANDIDATES.filter((name) =>
    ['monospace', 'serif'].some((base) => widthOf(`"${name}", ${base}`) !== widthOf(base)),
  );
  if (!found.includes(DEFAULT_FONT)) found.unshift(DEFAULT_FONT);
  return found;
}
