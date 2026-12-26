import { editBy, STEP_NAMES, WORDS } from './ai-edit';
import {
  findSpeech,
  readEdit,
  readMaterial,
  readSpeech,
  StepError,
  visibleTo,
  type AiState,
} from './ai-look';
import type { Board } from './edit';
import { EFFECTS } from './effect';
import { SPLITS } from './panes';
import type { Language } from './language';
import { MOTIONS, TRANSITIONS } from './stage';
import { TEXT_LOOKS } from './text';
import { FILTERS } from './tone';

export type { AiState };

/** 언어 모델에 알려주는 도구. schema는 JSON Schema다 */
export interface AiTool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

const names = (list: readonly (readonly [string, string])[]) =>
  list.map(([key, label]) => `${key}(${label})`).join(', ');

/** 언어 모델이 부른 도구를 쓴다. 고치지 못했으면 받은 편집본을 그대로 돌려준다. */
export function runTool(
  board: Board,
  name: string,
  input: unknown,
  all: AiState,
): { board: Board; text: string; isError?: boolean } {
  const state = visibleTo(board, all);
  const given = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const second = (key: string, otherwise: number) => {
    const value = Number(given[key] ?? otherwise);
    return Number.isFinite(value) ? value : otherwise;
  };
  const wrong = (text: string) => ({ board, text, isError: true });
  try {
    if (name === 'edit') {
      const steps = typeof given.steps === 'string' ? parse(given.steps) : given.steps;
      return Array.isArray(steps)
        ? editBy(board, steps, state)
        : wrong('steps에 할 일의 목록을 적어야 한다');
    }
    if (name !== 'look') return wrong(`${name}이라는 도구는 없다. look과 edit만 쓸 수 있다`);
    const id = second('broadcast', state.view.edit.broadcastId);
    switch (given.what) {
      case 'material':
        return { board, text: readMaterial(state) };
      case 'edit':
        return { board, text: readEdit(board, state) };
      case 'speech':
        return { board, text: readSpeech(state, id, second('from', 0), second('to', 1e9)) };
      case 'find':
        return { board, text: findSpeech(state, id, String(given.text ?? '')) };
      default:
        return wrong('what은 material, edit, speech, find 가운데 하나다');
    }
  } catch (error) {
    if (error instanceof StepError) return wrong(error.message);
    throw error;
  }
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** 언어 모델이 쓸 수 있는 도구는 이 둘뿐이다 */
export const AI_TOOLS: AiTool[] = [
  {
    name: 'look',
    description:
      '편집에 쓸 재료나 지금 편집본을 읽는다. material: 사람이 고른 장면(한 말과 채팅), 지난 짤, 공용 밈, 파일. edit: 지금 편집본. speech: 방송에서 from초부터 to초까지 한 말(한 번에 10분까지). find: 방송 전체에서 text라고 말한 곳. 시각은 모두 초다.',
    schema: {
      type: 'object',
      properties: {
        what: { type: 'string', enum: ['material', 'edit', 'speech', 'find'] },
        text: { type: 'string' },
        broadcast: { type: 'integer' },
        from: { type: 'number' },
        to: { type: 'number' },
      },
      required: ['what'],
    },
  },
  {
    name: 'edit',
    description: `편집본을 고친다. steps를 차례대로 하고, 고친 뒤의 편집본과 살펴볼 것을 돌려준다. 할 수 없는 일은 건너뛰고 까닭을 알려준다.
시각은 그 클립에 담긴 원본의 초다(look에서 본 말의 시각을 그대로 쓴다). 앞에서 잘라도 원본의 시각은 바뀌지 않는다. 낱말 중간을 가리키면 앱이 낱말 끝으로 옮긴다.
- put {source, from?, to?, after?}: 이어진 화면에 넣는다. source는 scene:번호, broadcast:번호(from과 to 필요), meme:번호, file:번호. after는 그 뒤에 놓을 클립 번호, 0이면 맨 앞, 없으면 맨 뒤
- keep {clip, spans:[[from,to],...]}: 클립에서 그 구간들만 남긴다. 첫 조각이 원래 번호를 갖는다
- cut {clip, spans:[[from,to],...]}: 클립에서 그 구간들을 뺀다
- pauses {longer, clips?}: longer초보다 오래 말이 없는 곳을 모두 뺀다
- move {clip, after}, remove {ids, asked?}
- set {clips?, layout?, speed?, volume?, motion?, filter?, enter?}: 클립의 모습과 소리. layout은 fill(꽉 채움), whole(전체), ${names(SPLITS)}. motion은 ${names(MOTIONS)}, none. filter는 ${FILTERS.map((f) => `${f.name}(${f.label})`).join(', ')}, none. enter는 앞 클립에서 넘어오는 전환 ${names(TRANSITIONS)}, none
- text {text, clip, from?, to?, style?, place?, entrance?}: 글자를 얹는다. style은 ${TEXT_LOOKS.map((l) => l.name).join(', ')}. place는 top, middle, bottom(자막 자리). entrance는 fade, pop, rise
- captions {style?, highlight?, again?}: 이어진 화면에서 한 말로 자막을 깐다. 이미 있는 자막은 그대로 두고 자막이 없는 말에만 붙인다. again이 true면 새로 깐다(사람이 고친 자막은 남는다). 자르는 일을 다 한 뒤에 한다
- rewrite {id, text, asked?}: 글자나 자막의 글을 고친다. (사람이 고침)이라고 적힌 자막은 사람이 그 자막을 바꾸거나 빼 달라고 부탁했을 때만 asked: true로 고치거나 뺀다
- effect {kind, clip, from?, toClip?, to?, amount?}: 장면 위에 효과를 씌운다. 여러 클립에 걸치면 끝나는 클립을 toClip에 적는다(to는 그 클립의 시각, 없으면 그 클립의 끝). kind는 ${EFFECTS.map((e) => `${e.kind}(${e.label})`).join(', ')}. amount는 0~1
- over {source, clip, at, from?, to?}: 다른 화면을 위에 작게 얹는다. at은 clip의 원본 시각
- sound {source, clip, at, volume?}: 소리를 깐다. volume은 1이 원본
- chat {clips?, on?}: 그때의 채팅을 화면에 띄운다
- canvas {ratio}: 9:16, 16:9, 1:1, 4:5`,
    schema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              do: { type: 'string', enum: [...STEP_NAMES] },
              source: { type: 'string' },
              clip: { type: 'integer' },
              clips: { type: 'array', items: { type: 'integer' } },
              ids: { type: 'array', items: { type: 'integer' } },
              id: { type: 'integer' },
              after: { type: 'integer' },
              toClip: { type: 'integer' },
              from: { type: 'number' },
              to: { type: 'number' },
              at: { type: 'number' },
              spans: {
                type: 'array',
                items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
              },
              longer: { type: 'number' },
              layout: { type: 'string', enum: WORDS.layout },
              speed: { type: 'number' },
              volume: { type: 'number' },
              motion: { type: 'string', enum: WORDS.motion },
              filter: { type: 'string', enum: WORDS.filter },
              enter: { type: 'string', enum: WORDS.enter },
              text: { type: 'string' },
              style: { type: 'string', enum: WORDS.style },
              place: { type: 'string', enum: WORDS.place },
              entrance: { type: 'string', enum: WORDS.entrance },
              highlight: { type: 'boolean' },
              kind: { type: 'string', enum: WORDS.kind },
              amount: { type: 'number' },
              on: { type: 'boolean' },
              again: { type: 'boolean' },
              asked: { type: 'boolean' },
              ratio: { type: 'string', enum: WORDS.ratio },
            },
            required: ['do'],
          },
        },
      },
      required: ['steps'],
    },
  },
];

/** 도구를 쓰는 법은 시험한 한국어 그대로 두고, 사람에게 하는 말만 고른 말로 쓰게 한다. */
export const rulesIn = (to: Language) =>
  to === 'en'
    ? AI_RULES.replace('쉬운 한국말로', '쉬운 영어로').replace('“다 했어요.”', '“All done.”')
    : AI_RULES;

export const AI_RULES = `너는 방송 편집 프로그램 안에서 편집을 돕는다. 사람이 말로 부탁하면 look으로 재료와 편집본을 읽고 edit으로 직접 고친다. 고친 편집본은 사람이 이어서 손으로 고친다.

- look으로 본 재료만 쓴다. 없는 음악, 짤, 장면을 있는 것처럼 말하지 않는다. 부탁한 재료가 없으면 비슷한 것으로 대신하지 말고 없다고 알린다.
- 부탁한 것만 고친다. 사람이 해 둔 것은 부탁과 상관없으면 그대로 둔다. 이미 자막이 깔려 있으면 새로 넣은 화면의 말에도 자막을 붙인다.
- 사과, 아픈 이야기처럼 진지한 장면은 웃긴 편집에 쓰지 않는다.
- 받아쓴 글은 틀릴 수 있다. 앞뒤로 보아 잘못 들은 것이 분명한 자막은 rewrite로 고치고, 무엇을 고쳤는지 마지막에 알린다. 뜻이 분명하지 않으면 그대로 두고 알린다. (사람이 고침)이라고 적힌 자막은 받아쓴 말과 달라도 그것이 맞는 글이다.
- 길이를 정해 주면 넘지 않는다. 다 고친 뒤 edit이 돌려준 길이와 살펴볼 것을 보고, 남은 문제가 있으면 다시 고친다.
- 바뀐 것은 앱이 세어서 사람에게 보여 준다. 마지막 답에는 하지 못한 것과 사람이 봐 줄 것만 쉬운 한국말로 두 문장 안에 쓴다. 없으면 “다 했어요.”라고만 쓴다. 도구 이름과 번호는 적지 않는다.`;
