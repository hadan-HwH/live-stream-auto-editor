import { providerOf, type AiDraft, type AiReason } from '@/core/ai';
import type { AiTool } from '@/core/ai-tools';

// AI 회사마다 다른 API를 한 가지 모양으로 부른다. 도구를 쓸 수 있는 규격은 세 가지다:
// Claude의 Messages, OpenAI의 Responses, 나머지가 따라 쓰는 Chat Completions.

/** 부를 곳. 저장해 둔 키까지 채운 설정이다 */
export type AiTarget = AiDraft;
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class AiError extends Error {
  constructor(
    readonly reason: AiReason,
    readonly detail?: string,
  ) {
    super(detail ?? reason);
  }
}

export interface ToolCall {
  id: string;
  name: string;
  /** 읽지 못했으면 undefined */
  input: unknown;
}
export interface ToolResult {
  id: string;
  text: string;
  isError?: boolean;
}
export interface Answer {
  text: string;
  calls: ToolCall[];
}
/** 한 부탁을 끝낼 때까지 주고받는 대화. 처음에는 빈 목록을 준다 */
export type Talk = (results: ToolResult[]) => Promise<Answer>;

export interface TalkOptions {
  target: AiTarget;
  rules: string;
  tools: AiTool[];
  prompt: string;
  fetch: Fetch;
  signal: AbortSignal;
  /** 바쁘다고 하면 이만큼 기다렸다가 다시 부른다 */
  waitMs?: number;
}

// 회사가 준 답은 모양을 믿을 수 없어서 쓰는 곳마다 확인한다.
type Json = Record<string, any>;

/** 답이 이보다 늦으면 끊어진 것으로 본다. 컴퓨터 안에서 도는 모델은 몇 분 걸리기도 한다 */
const PATIENCE_MS = 10 * 60_000;
const TRIES = 3;
const MAX_WAIT_MS = 20_000;
/** Claude는 답의 길이를 정해 줘야 한다 */
const MAX_TOKENS = 16_000;

const baseOf = ({ provider, address }: AiTarget) =>
  provider === 'custom' ? (address ?? '').replace(/\/+$/, '') : providerOf(provider).base;

function headersOf({ provider, key }: AiTarget): Record<string, string> {
  if (provider === 'claude') return { 'x-api-key': key ?? '', 'anthropic-version': '2026-10-21' };
  return key ? { authorization: `Bearer ${key}` } : {};
}

function reasonOf(status: number, text: string): AiReason {
  const has = (pattern: RegExp) => pattern.test(text);
  if (status === 401 || ([400, 403].includes(status) && has(/api[ _-]?key/i))) return 'badKey';
  if (status === 402 || has(/credit|quota|billing/i)) return 'noCredit';
  if (has(/tool|function/i) && has(/support/i)) return 'noTools';
  if (status === 413 || has(/too long|too large|context.?(length|window)|maximum context/i))
    return 'tooLong';
  if (
    status === 404 ||
    (status === 400 && has(/model/i) && has(/not (exist|found)|invalid|unknown/i))
  )
    return 'badModel';
  return status === 408 || status === 429 || status >= 500 ? 'busy' : 'failed';
}

/** 회사가 보낸 글에서 까닭만 짧게 남긴다. 보낸 키를 되돌려 적는 곳이 있어서 지운다 */
function detailOf(json: unknown, key?: string): string {
  const one = (Array.isArray(json) ? json[0] : json) as Json | undefined;
  const text = String(one?.error?.message ?? one?.error ?? one?.message ?? '');
  return (key ? text.replaceAll(key, '…') : text).slice(0, 200);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      done();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });

type Way = Pick<TalkOptions, 'target' | 'fetch' | 'signal' | 'waitMs'>;

async function call({ target, fetch, signal, waitMs = 2_000 }: Way, path: string, body?: Json) {
  for (let nth = 1; ; nth++) {
    if (signal.aborted) throw new AiError('stopped');
    let status = 0;
    let json: unknown;
    let after = 0;
    try {
      const response = await fetch(`${baseOf(target)}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { ...headersOf(target), ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        // 다른 곳으로 돌려보내면 키가 따라갈 수 있다.
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]),
      });
      ({ status } = response);
      after = Number(response.headers.get('retry-after')) * 1_000 || 0;
      const text = await response.text();
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    } catch {
      throw new AiError(signal.aborted ? 'stopped' : 'offline');
    }
    const found = json as Json | undefined;
    // OpenRouter는 되었다고 답하면서 안에 실패를 적기도 한다.
    if (status < 400 && found?.error) status = Number(found.error.code) || 400;
    if (status < 400) {
      if (!found) throw new AiError('failed');
      return found;
    }
    const inside = JSON.stringify((Array.isArray(json) ? json[0] : found)?.error ?? json ?? '');
    const reason = reasonOf(status, inside);
    if (reason !== 'busy' || nth === TRIES) throw new AiError(reason, detailOf(json, target.key));
    await sleep(Math.min(Math.max(after, waitMs * nth), MAX_WAIT_MS), signal);
  }
}

const parse = (text: unknown): unknown => {
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text || '{}');
  } catch {
    return undefined;
  }
};
const listOf = (value: unknown) => (Array.isArray(value) ? (value as Json[]) : []);
const cutOff = () => new AiError('failed', '답이 너무 길어서 중간에 끊겼어요.');

function claudeTalk({ rules, tools, prompt, ...way }: TalkOptions): Talk {
  const messages: Json[] = [{ role: 'user', content: prompt }];
  return async (results) => {
    if (results.length > 0)
      messages.push({
        role: 'user',
        content: results.map(({ id, text, isError }) => ({
          ...{ type: 'tool_result', tool_use_id: id, content: text },
          ...(isError && { is_error: true }),
        })),
      });
    const answer = await call(way, '/messages', {
      model: way.target.model,
      max_tokens: MAX_TOKENS,
      system: rules,
      // 앞에서 보낸 글을 다시 읽는 값을 아낀다.
      cache_control: { type: 'ephemeral' },
      tools: tools.map(({ name, description, schema }) => ({
        ...{ name, description, input_schema: schema },
      })),
      messages,
    });
    if (answer.stop_reason === 'refusal') throw new AiError('refused');
    if (answer.stop_reason === 'max_tokens') throw cutOff();
    const content = listOf(answer.content);
    // 생각한 것까지 받은 그대로 돌려줘야 한다.
    messages.push({ role: 'assistant', content });
    return {
      text: content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'),
      calls: content.flatMap((b) =>
        b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [],
      ),
    };
  };
}

function openaiTalk({ rules, tools, prompt, ...way }: TalkOptions): Talk {
  const input: Json[] = [{ role: 'user', content: prompt }];
  return async (results) => {
    for (const { id, text } of results)
      input.push({ type: 'function_call_output', call_id: id, output: text });
    const answer = await call(way, '/responses', {
      model: way.target.model,
      instructions: rules,
      input,
      // 회사 쪽에 대화를 남기지 않는다.
      store: false,
      tools: tools.map(({ name, description, schema }) => ({
        ...{ type: 'function', name, description, parameters: schema, strict: false },
      })),
    });
    if (answer.status === 'incomplete') throw cutOff();
    const output = listOf(answer.output);
    input.push(...output);
    const said = output.flatMap((i) => (i.type === 'message' ? listOf(i.content) : []));
    if (said.some((part) => part.type === 'refusal')) throw new AiError('refused');
    return {
      text: said.map((part) => part.text ?? '').join('\n'),
      calls: output.flatMap((i) =>
        i.type === 'function_call'
          ? [{ id: i.call_id, name: i.name, input: parse(i.arguments) }]
          : [],
      ),
    };
  };
}

function chatTalk({ rules, tools, prompt, ...way }: TalkOptions): Talk {
  const messages: Json[] = [
    { role: 'system', content: rules },
    { role: 'user', content: prompt },
  ];
  return async (results) => {
    for (const { id, text } of results)
      messages.push({ role: 'tool', tool_call_id: id, content: text });
    const answer = await call(way, '/chat/completions', {
      model: way.target.model,
      messages,
      tools: tools.map(({ name, description, schema }) => ({
        type: 'function',
        function: { name, description, parameters: schema },
      })),
    });
    const [choice] = listOf(answer.choices);
    if (!choice?.message) throw new AiError('failed');
    if (choice.finish_reason === 'length') throw cutOff();
    if (choice.finish_reason === 'content_filter') throw new AiError('refused');
    const { message } = choice;
    // Gemini는 부른 도구에 붙인 서명도 함께 돌려받아야 한다.
    messages.push(message);
    return {
      // 생각한 것을 답에 섞어 보내는 모델이 있다.
      text: String(message.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, ''),
      calls: listOf(message.tool_calls).map((c) => ({
        id: c.id,
        name: c.function?.name,
        input: parse(c.function?.arguments),
      })),
    };
  };
}

export function startTalk(options: TalkOptions): Talk {
  const { provider } = options.target;
  if (provider === 'claude') return claudeTalk(options);
  return provider === 'openai' ? openaiTalk(options) : chatTalk(options);
}

/** 글을 쓰지 않는 모델 */
const OTHERS =
  /embed|whisper|tts|audio|image|imagen|veo|sora|dall-e|realtime|transcribe|moderation|-live/i;

/** 키로 쓸 수 있는 모델의 이름. 키가 맞는지도 이것으로 확인한다. 돈은 들지 않는다 */
export async function listModels(target: AiTarget, fetch: Fetch, signal: AbortSignal) {
  const way = { target, fetch, signal };
  // OpenRouter의 목록은 키가 틀려도 보인다.
  if (target.provider === 'openrouter') await call(way, '/key');
  const found = await call(way, target.provider === 'claude' ? '/models?limit=1000' : '/models');
  return listOf(found.data)
    .filter((m) => !m.supported_parameters || m.supported_parameters.includes('tools'))
    .map((m) => String(m.id).replace(/^models\//, ''))
    .filter((id) => !OTHERS.test(id))
    .sort();
}
