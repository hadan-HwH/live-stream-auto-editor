import type { Size } from '@/core/stage';

export type Ctx = CanvasRenderingContext2D;

const layers: Ctx[] = [];
/** 잠깐 쓰는 캔버스. 부를 때마다 비워서 준다. 같은 번호를 동시에 두 곳에서 쓰면 안 된다 */
export function layer(index: number, { width, height }: Size): Ctx {
  const ctx = (layers[index] ??= document.createElement('canvas').getContext('2d')!);
  if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
    ctx.canvas.width = width;
    ctx.canvas.height = height;
  }
  ctx.reset();
  return ctx;
}
