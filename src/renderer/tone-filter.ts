import type { ColorMatrix } from '@/core/tone';

const made = new Map<string, string>();
const SVG = 'http://www.w3.org/2000/svg';
let holder: SVGSVGElement | undefined;

/** 색을 바꾸는 표를 화면에서 쓸 수 있는 필터로 만든다. 뽑을 때와 같은 표다. */
export function toneFilter(matrix: ColorMatrix | null): string {
  if (!matrix) return 'none';
  const values = matrix.map((v) => v.toFixed(4)).join(' ');
  const known = made.get(values);
  if (known) return known;
  if (!holder) {
    holder = document.createElementNS(SVG, 'svg');
    holder.setAttribute('width', '0');
    holder.setAttribute('height', '0');
    holder.setAttribute('aria-hidden', 'true');
    holder.style.position = 'absolute';
    document.body.append(holder);
  }
  // 막대를 끄는 동안 값마다 하나씩 생긴다. 많아지면 비우고 다시 만든다.
  if (made.size > 200) {
    made.clear();
    holder.replaceChildren();
  }
  const filter = document.createElementNS(SVG, 'filter');
  const id = `tone-${crypto.randomUUID()}`;
  filter.id = id;
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  for (const [name, value] of Object.entries({ x: '0', y: '0', width: '1', height: '1' })) {
    filter.setAttribute(name, value);
  }
  const colors = document.createElementNS(SVG, 'feColorMatrix');
  const [r, g, b] = [matrix.slice(0, 4), matrix.slice(4, 8), matrix.slice(8, 12)];
  const row = ([red, green, blue, add]: number[]) => [red, green, blue, 0, add].join(' ');
  colors.setAttribute('values', `${row(r!)} ${row(g!)} ${row(b!)} 0 0 0 1 0`);
  filter.append(colors);
  holder.append(filter);
  const url = `url(#${id})`;
  made.set(values, url);
  return url;
}
