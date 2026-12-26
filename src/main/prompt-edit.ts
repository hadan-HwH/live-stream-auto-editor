import type { Language } from '@/core/language';
import { AI_TOOLS, rulesIn, runTool, type AiState } from '@/core/ai-tools';
import type { Board } from '@/core/edit';
import { AiError, startTalk, type AiTarget, type Fetch, type ToolResult } from './ai-client';

/** 이보다 오래 주고받으면 끝내지 못하는 것으로 본다. 시험에서는 많아야 열 번 안팎이었다 */
const MAX_TURNS = 30;

interface Options {
  target: AiTarget;
  prompt: string;
  board: Board;
  state: AiState;
  fetch: Fetch;
  signal: AbortSignal;
  waitMs?: number;
  /** 사람에게 어느 말로 답할지 */
  language?: Language;
}

/**
 * 부탁 하나를 끝까지 한다. 고친 편집본은 다 끝난 뒤에만 돌려준다.
 * 멈추거나 실패하면 던지므로 하다 만 편집본이 남지 않는다.
 */
export async function editByPrompt(options: Options): Promise<{ board?: Board; reply: string }> {
  const { board: first, state, language = 'ko', ...way } = options;
  const talk = startTalk({ ...way, rules: rulesIn(language), tools: AI_TOOLS });
  let board = first;
  let results: ToolResult[] = [];
  for (let nth = 0; nth < MAX_TURNS; nth++) {
    const { text, calls } = await talk(results);
    if (calls.length === 0) {
      const isChanged = JSON.stringify(board) !== JSON.stringify(first);
      return { ...(isChanged && { board }), reply: text.trim() };
    }
    results = calls.map(({ id, name, input }) => {
      const { board: next, ...result } = runTool(board, name, input, state);
      board = next;
      return { id, ...result };
    });
  }
  throw new AiError('endless');
}
