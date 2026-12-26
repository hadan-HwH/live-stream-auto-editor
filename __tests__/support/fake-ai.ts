import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';

// AI 회사의 서버를 흉내 낸다. 진짜 서버가 거절하는 요청은 여기서도 거절한다.

export const KEY = 'sk-test-1234567890';

/** AI가 할 차례 하나. 함수면 앞의 도구가 돌려준 글을 보고 정한다 */
export interface Turn {
  text?: string;
  calls?: { name: string; input: unknown }[];
}
type Script = (Turn | ((results: string[]) => Turn))[];
type Json = Record<string, any>;

export interface FakeAi {
  url: string;
  /** 받은 요청. 최근 것이 마지막이다 */
  requests: { path: string; body: Json; headers: Json }[];
  /** 앞으로 할 말 */
  script: Script;
  /** 다음 요청에 차례로 이렇게 답한다 */
  failures: { status: number; json: unknown; headers?: Record<string, string> }[];
  /** 답을 하지 않고 붙들고 있는다 */
  isStuck: boolean;
  close: () => Promise<void>;
}

const bad = (message: string) => ({ status: 400, json: { error: { message } } });
/** 부른 도구마다 답이 하나씩 있는지 */
const isAnswered = (asked: string[], answered: string[]) =>
  JSON.stringify(asked) === JSON.stringify(answered);

function claude(body: Json, answer: (results: string[]) => Turn, n: number) {
  if (!body.max_tokens) return bad('max_tokens: Field required');
  const [before, last] = body.messages.slice(-2) as Json[];
  let results: string[] = [];
  if (body.messages.length > 1) {
    const uses = before!.content.filter((b: Json) => b.type === 'tool_use');
    const found = last!.content.filter((b: Json) => b.type === 'tool_result');
    if (before!.content[0].signature !== `서명 ${n - 1}`) return bad('thinking block was modified');
    const ids = (list: Json[], key: string) => list.map((b) => b[key]);
    if (!isAnswered(ids(uses, 'id'), ids(found, 'tool_use_id'))) return bad('missing tool_result');
    results = found.map((b: Json) => b.content);
  }
  const { text, calls = [] } = answer(results);
  return {
    status: 200,
    json: {
      stop_reason: calls.length > 0 ? 'tool_use' : 'end_turn',
      content: [
        { type: 'thinking', thinking: '', signature: `서명 ${n}` },
        ...(text ? [{ type: 'text', text }] : []),
        ...calls.map((c, i) => ({ type: 'tool_use', id: `toolu_${n}_${i}`, ...c })),
      ],
    },
  };
}

function responses(body: Json, answer: (results: string[]) => Turn, n: number) {
  if (body.store !== false) return bad('기록을 남기지 말라고 해야 한다');
  const items = body.input as Json[];
  const of = (type: string) => items.filter((i) => i.type === type);
  if (of('reasoning').length !== n) return bad('reasoning item is missing');
  const ids = (type: string) => of(type).map((i) => i.call_id);
  if (!isAnswered(ids('function_call'), ids('function_call_output')))
    return bad('No tool output found');
  const { text, calls = [] } = answer(of('function_call_output').map((i) => i.output));
  return {
    status: 200,
    json: {
      status: 'completed',
      output: [
        { type: 'reasoning', id: `rs_${n}`, summary: [], encrypted_content: 'x' },
        ...calls.map((c, i) => ({
          type: 'function_call',
          id: `fc_${n}_${i}`,
          call_id: `call_${n}_${i}`,
          name: c.name,
          arguments: JSON.stringify(c.input),
        })),
        ...(text
          ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }]
          : []),
      ],
    },
  };
}

function chat(body: Json, answer: (results: string[]) => Turn, n: number) {
  const messages = body.messages as Json[];
  const asked = messages.flatMap((m) => (m.tool_calls ?? []) as Json[]);
  if (asked.some((c) => c.extra_content?.google?.thought_signature !== '서명'))
    return bad('Function call is missing a thought_signature');
  const answers = messages.filter((m) => m.role === 'tool');
  if (
    !isAnswered(
      asked.map((c) => c.id),
      answers.map((m) => m.tool_call_id),
    )
  )
    return bad('tool_call_ids did not have response messages');
  const { text, calls = [] } = answer(answers.map((m) => m.content));
  const made = calls.map((c, i) => ({
    id: `call_${n}_${i}`,
    type: 'function',
    function: { name: c.name, arguments: JSON.stringify(c.input) },
    extra_content: { google: { thought_signature: '서명' } },
  }));
  return {
    status: 200,
    json: {
      choices: [
        {
          finish_reason: made.length > 0 ? 'tool_calls' : 'stop',
          message: {
            role: 'assistant',
            content: text ?? null,
            ...(made.length > 0 && { tool_calls: made }),
          },
        },
      ],
    },
  };
}

export async function startFakeAi(): Promise<FakeAi> {
  const ai: FakeAi = {
    url: '',
    requests: [],
    script: [],
    failures: [],
    isStuck: false,
    close: async () => {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
  let turn = 0;
  const server = createServer(async (req, res) => {
    const path = req.url!.split('?')[0]!;
    const body = req.method === 'POST' ? ((await json(req)) as Json) : {};
    ai.requests.push({ path, body, headers: req.headers });
    if (ai.isStuck) return;
    const send = (status: number, value: unknown, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(value));
    };
    const failure = ai.failures.shift();
    if (failure) return send(failure.status, failure.json, failure.headers);
    const given = req.headers['x-api-key'] ?? req.headers.authorization?.replace('Bearer ', '');
    if (path.endsWith('/models')) {
      if (given !== KEY && !path.startsWith('/api/')) {
        return send(401, { error: { message: `Incorrect API key provided: ${given}` } });
      }
      return send(200, { data: [{ id: 'models/b-모델' }, { id: 'a-모델' }] });
    }
    if (given !== KEY) return send(401, { error: { message: `Incorrect API key: ${given}` } });
    if (path.endsWith('/key')) return send(200, { data: {} });
    // 새 부탁이면 처음부터 센다.
    const told = (body.messages ?? body.input) as Json[];
    if (!told.some((m) => m.role === 'assistant' || m.type === 'function_call')) turn = 0;
    const answer = (results: string[]) => {
      const next = ai.script.shift() ?? { text: '다 했어요.' };
      return typeof next === 'function' ? next(results) : next;
    };
    const speak = path.endsWith('/messages')
      ? claude
      : path.endsWith('/responses')
        ? responses
        : path.endsWith('/chat/completions')
          ? chat
          : null;
    if (!speak) return send(404, { error: { message: 'not found' } });
    const made = speak(body, answer, turn++);
    send(made.status, made.json);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  ai.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return ai;
}
