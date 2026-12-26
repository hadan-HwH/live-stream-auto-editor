import { CENTER, emptyBoard, type Board, type Clip } from '@/core/edit';
import type { Effect, EffectKind } from '@/core/effect';
import { DEFAULT_STYLE, type TextBlock } from '@/core/text';
import { SEC } from './chat';

// 편집본을 짧게 적는 도구. 시각은 초로 적는다.

export const scene = (id: number, startS: number, endS: number, more: Partial<Clip> = {}): Clip =>
  ({
    id,
    kind: 'scene',
    broadcastId: 1,
    startMs: startS * SEC,
    endMs: endS * SEC,
    framing: CENTER,
    ...more,
  }) as Clip;

export const meme = (id: number, memeId: number, endS: number, more: Partial<Clip> = {}): Clip =>
  ({
    id,
    kind: 'meme',
    memeId,
    startMs: 0,
    endMs: endS * SEC,
    framing: CENTER,
    ...more,
  }) as Clip;

export const file = (id: number, fileId: number, endS: number, more: Partial<Clip> = {}): Clip =>
  ({
    id,
    kind: 'file',
    fileId,
    startMs: 0,
    endMs: endS * SEC,
    framing: CENTER,
    ...more,
  }) as Clip;

export const at = (clip: Clip, atS: number) => ({ ...clip, atMs: atS * SEC });

export const text = (
  id: number,
  startS: number,
  endS: number,
  more: Partial<TextBlock> = {},
): TextBlock => ({
  id,
  text: `글자 ${id}`,
  startMs: startS * SEC,
  endMs: endS * SEC,
  x: 0.5,
  y: 0.8,
  style: DEFAULT_STYLE,
  ...more,
});

export const effect = (
  id: number,
  kind: EffectKind,
  startS: number,
  endS: number,
  more: Partial<Effect> = {},
): Effect => ({ id, kind, startMs: startS * SEC, endMs: endS * SEC, amount: 1, ...more });

export const board = (more: Partial<Board>): Board => ({ ...emptyBoard(), ...more });
