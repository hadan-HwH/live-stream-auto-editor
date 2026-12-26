import { useEffect, useRef } from 'react';
import type { Clip } from '@/core/edit';
import type { Material } from '@/core/material';
import type { Span } from '@/core/types';
import { useLoudness } from '../loudness';
import { clipUrl, originOf } from '../video-url';

interface Props {
  clip: Clip;
  material: Material;
  /** 그릴 구간. 원본의 시각이다 */
  seen: Span;
  leftPx: number;
  widthPx: number;
}

/** 소리의 크기를 그린 물결 */
export function Wave({ clip, material, seen, leftPx, widthPx }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fromMs, toMs] = [seen.startMs + material.offsetMs, seen.endMs + material.offsetMs];
  const loudAt = useLoudness(clipUrl(clip, material), ...originOf(clip), fromMs, toMs);
  const width = Math.max(1, Math.round(widthPx));
  const volume = clip.volume ?? 1;
  useEffect(() => {
    const { height } = canvas.current!;
    const ctx = canvas.current!.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgb(255 255 255 / 75%)';
    const each = (toMs - fromMs) / width;
    for (let x = 0; x < width; x += 2) {
      let loud = 0;
      const until = fromMs + (x + 2) * each;
      for (let ms = fromMs + x * each; ms < until; ms += Math.max(10, each / 4)) {
        loud = Math.max(loud, loudAt(ms));
      }
      const tall = Math.max(1, Math.min(1, Math.sqrt(loud / 255) * volume) * height);
      ctx.fillRect(x, height - tall, 1.4, tall);
    }
  });
  return (
    <canvas
      ref={canvas}
      className="wave"
      width={width}
      height={28}
      style={{ left: leftPx, width }}
    />
  );
}
