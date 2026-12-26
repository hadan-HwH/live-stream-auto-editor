import { t } from './language';
// 편집을 맡길 AI. 어느 회사의 것을 쓸지는 쓰는 사람이 고른다.

export type AiProvider = 'claude' | 'openai' | 'gemini' | 'openrouter' | 'custom';

export interface ProviderInfo {
  provider: AiProvider;
  name: string;
  /** API의 주소. 직접 적는 것은 비어 있다 */
  base: string;
  /** 처음에 적어 두는 모델 */
  model: string;
  /** 키를 만드는 곳 */
  keyPage?: string;
  /** 보낸 글을 그 회사가 어떻게 쓰는지. 회사의 문서에서 확인했다 */
  dataUse: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    provider: 'claude',
    name: 'Claude',
    base: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5-5',
    keyPage: 'https://platform.claude.com/settings/keys',
    dataUse: t('API로 보낸 글은 학습에 쓰지 않는다고 해요.'),
  },
  {
    provider: 'openai',
    name: 'ChatGPT (OpenAI)',
    base: 'https://api.openai.com/v1',
    model: 'gpt-6.2-sol',
    keyPage: 'https://platform.openai.com/api-keys',
    dataUse: t('계정에서 허락하지 않으면 API로 보낸 글을 학습에 쓰지 않는다고 해요.'),
  },
  {
    provider: 'gemini',
    name: 'Gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-4-neon',
    keyPage: 'https://aistudio.google.com/apikey',
    dataUse: t('무료로 쓰면 보낸 글이 구글의 제품을 고치는 데 쓰일 수 있어요.'),
  },
  {
    provider: 'openrouter',
    name: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-5.5',
    keyPage: 'https://openrouter.ai/settings/keys',
    dataUse: t('키 하나로 여러 회사의 모델을 써요. 보낸 글을 어떻게 쓰는지는 모델마다 달라요.'),
  },
  {
    provider: 'custom',
    name: t('직접 입력'),
    base: '',
    model: '',
    dataUse: t('OpenAI의 Chat Completions와 같은 방식이면 돼요. 적은 주소로 글을 보내요.'),
  },
];
export const providerOf = (provider: AiProvider) =>
  PROVIDERS.find((one) => one.provider === provider)!;

/** 설정에 적은 것. 키를 비워 두면 저장해 둔 키를 쓴다 */
export interface AiDraft {
  provider: AiProvider;
  model: string;
  key?: string;
  /** 직접 적은 주소 */
  address?: string;
}

/** 화면에 알려주는 설정. 키는 있는지만 알린다 */
export interface AiView {
  /** 지금 쓰는 AI. 아직 고르지 않았으면 null */
  now: AiProvider | null;
  saved: Partial<Record<AiProvider, { model: string; address?: string; hasKey: boolean }>>;
}

export type AiReason =
  | 'noKey'
  | 'badKey'
  | 'noCredit'
  | 'badModel'
  | 'noTools'
  | 'tooLong'
  | 'busy'
  | 'offline'
  | 'refused'
  | 'endless'
  | 'stopped'
  | 'failed';

/** 실패한 까닭. detail은 AI 회사의 서버가 보낸 글이다 */
export interface AiFailure {
  ok: false;
  reason: AiReason;
  detail?: string;
}

/** 집이나 회사 안에서만 닿는 주소. 이름에 섞인 숫자에 속지 않게 숫자 네 개일 때만 본다 */
const isNear = (host: string) =>
  host === 'localhost' ||
  host === '[::1]' ||
  host.endsWith('.local') ||
  (/^\d+\.\d+\.\d+\.\d+$/.test(host) && /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host));

/** 직접 적은 주소에 잘못된 곳이 있으면 알려준다. 키가 그대로 보이는 http는 가까운 곳에만 쓴다 */
export function addressProblem(address: string): string | null {
  const url = URL.parse(address);
  if (!url || !/^https?:$/.test(url.protocol)) return t('https://로 시작하는 주소를 적어 주세요.');
  if (url.username || url.password) return t('주소에서 아이디와 비밀번호를 빼 주세요.');
  if (url.protocol === 'http:' && !isNear(url.hostname))
    return t('인터넷에 있는 주소는 https://로 시작해야 해요. 키가 밖에 보일 수 있어요.');
  return null;
}
