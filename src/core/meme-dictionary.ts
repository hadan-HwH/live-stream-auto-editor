import { t } from './language';
import { nameFromFile, wordsOf } from './meme';
import { lettersOf } from './transcript';

/** 널리 알려진 밈 하나. 파일은 들어 있지 않고 글만 있다 */
export interface MemeEntry {
  name: string;
  /** 다르게 부르는 이름. 파일 이름을 알아볼 때 쓴다 */
  also?: string[];
  /** 무슨 밈인지 */
  line: string;
  when: string;
}

export const MEME_ENTRIES: readonly MemeEntry[] = [
  {
    name: '무야호',
    also: ['무야~호~', '무~야~호~'],
    line: '예능에서 한 어르신이 구호 대신 신나게 외친 말',
    when: '생각보다 훨씬 잘 풀려서 신이 났을 때',
  },
  {
    name: '사딸라',
    also: ['4딸라'],
    line: '드라마 임금 협상에서 4달러만 되풀이하는 대사',
    when: '흥정하면서 같은 조건만 끝까지 고집할 때',
  },
  {
    name: '묻고 더블로 가',
    also: ['묻고 따블로 가', '묻고 떠블로 가'],
    line: '영화 도박판에서 판이 무효가 되자 두 배로 올리는 대사',
    when: '물러설 만한데 오히려 판을 더 키울 때',
  },
  {
    name: '누가 기침 소리를 내었는가',
    also: ['누가 지금 기침 소리를 내었어', '누구인가 누가 지금 기침 소리를 내었어'],
    line: '사극에서 왕이 기침한 신하를 찾으며 다그치는 대사',
    when: '조용한 순간에 누가 소리를 낸 직후',
  },
  {
    name: '어이가 없네',
    also: ['내가 지금 그래 어이가 없네', '조태오 어이가 없네'],
    line: '영화 속 재벌 3세가 맷돌 손잡이 얘기 끝에 하는 대사',
    when: '황당한 일을 당해 말문이 막혔을 때',
  },
  {
    name: 'To Be Continued',
    also: ['죠죠 To Be Continued', 'Roundabout'],
    line: '화면이 멈추고 노래와 함께 화살표가 뜨는 만화영화 끝 장면',
    when: '크게 넘어지거나 실수하기 직전',
  },
  {
    name: '관짝춤',
    also: ['관짝밈', '관짝소년단', 'Coffin Dance'],
    line: '가나 장례식에서 관을 메고 춤추는 사람들 영상',
    when: '무모하게 덤비다가 게임에서 죽은 직후',
  },
  {
    name: '슬픈 바이올린',
    also: ['Sad Violin', 'Sad Romance'],
    line: '드라마 음악에서 나온 구슬픈 바이올린 연주',
    when: '별일 아닌데 세상 다 잃은 척할 때',
  },
  {
    name: '띠로리',
    also: ['토카타와 푸가'],
    line: '바흐 오르간 곡 첫 소절을 딴 효과음',
    when: '황당하거나 충격적인 일이 벌어진 직후',
  },
  {
    name: '까마귀 소리',
    also: ['까악까악'],
    line: '만화에서 썰렁할 때 까마귀가 울며 지나가는 소리',
    when: '썰렁한 농담이나 바보 같은 말을 한 직후',
  },
  {
    name: '그런데 말입니다',
    line: '시사 프로그램 진행자가 이야기를 이어 가며 하는 말',
    when: '알고 보니 딴판이었다는 얘기를 꺼내기 직전',
  },
  {
    name: '드루와 드루와',
    also: ['드루와'],
    line: '영화에서 혼자 포위된 조폭이 덤비라고 하는 대사',
    when: '불리한데도 덤비라고 큰소리칠 때',
  },
  {
    name: '살려는 드릴게',
    also: ['살려는 드릴께'],
    line: '영화에서 조폭이 대가를 묻는 원로들에게 하는 협박',
    when: '이기고 있는 쪽이 봐주는 척 겁줄 때',
  },
  {
    name: '고마해라 마이 묵었다 아이가',
    also: [
      '고마해라',
      '마이 묵었다 아이가',
      '마이 무따 아이가',
      '마이 뭇따 아이가',
      '고마해라 많이 묵었다 아이가',
    ],
    line: '영화에서 여러 번 찔린 인물이 그만하라고 하는 사투리 대사',
    when: '같은 일이 지겹게 이어져 말리고 싶을 때',
  },
  {
    name: '너는 계획이 다 있구나',
    also: ['아들아 역시 너는 계획이 다 있구나'],
    line: '영화에서 아버지가 준비해 온 아들에게 감탄하는 대사',
    when: '별생각 없어 보이던 사람의 작전이 드러났을 때',
  },
  {
    name: '진실의 방으로',
    also: ['가자 진실의 방으로', '진실의 방'],
    line: '영화에서 형사가 입을 안 여는 용의자를 끌고 갈 때 하는 대사',
    when: '시치미 떼는 사람을 제대로 캐묻기 직전',
  },
  {
    name: '관심법',
    also: ['궁예의 관심법'],
    line: '사극에서 왕이 남의 마음을 읽는다며 겁주는 장면',
    when: '상대 속마음을 다 안다는 듯이 말할 때',
  },
  {
    name: 'Directed by Robert B. Weide',
    also: ['Curb Your Enthusiasm', '커브 유어 엔수지애즘', 'Frolic'],
    line: '미국 시트콤 끝에 음악과 함께 뜨는 감독 이름 화면',
    when: '일이 민망하게 꼬여 버린 직후',
  },
  {
    name: 'GTA Wasted',
    also: ['Wasted'],
    line: '게임에서 죽으면 화면이 회색이 되며 뜨는 빨간 글자',
    when: '부딪히거나 넘어져 크게 실패한 직후',
  },
  {
    name: '다크 소울 YOU DIED',
    also: ['YOU DIED', '유다희', '당신은 죽었습니다'],
    line: '게임에서 죽으면 어두운 화면에 뜨는 빨간 글자',
    when: '어려운 상대에게 허무하게 진 직후',
  },
  {
    name: 'Emotional Damage',
    line: '콩트에서 심한 말을 듣자 영어로 외치는 대사',
    when: '심한 말을 듣거나 딱 잘라 거절당한 직후',
  },
  {
    name: 'Thug Life',
    also: ['떠그라이프', '떠그 라이프'],
    line: '얼굴에 선글라스를 씌우고 힙합을 까는 영상 편집',
    when: '당당하게 받아치거나 거침없이 행동한 직후',
  },
  {
    name: '참 쉽죠?',
    also: ['어때요 참 쉽죠', '밥 로스'],
    line: '그림 방송에서 어려운 그림을 뚝딱 그리고 하는 말',
    when: '남들은 못 할 일을 쉽게 해낸 직후',
  },
  {
    name: '전국노래자랑 땡',
    also: ['땡'],
    line: '노래 대회에서 떨어졌다고 알리는 실로폰 소리',
    when: '틀린 답을 말하거나 도전에 실패한 직후',
  },
  {
    name: 'This is fine',
    also: ['This is fine dog'],
    line: '불난 방에 앉은 개가 괜찮다고 말하는 만화',
    when: '일이 다 꼬였는데 괜찮은 척할 때',
  },
  {
    name: '영광의 시대',
    also: ['영감님의 영광의 시대는 언제였죠', '난 지금입니다'],
    line: '농구 만화에서 다친 선수가 지금이 전성기라고 하는 대사',
    when: '불리해도 끝까지 해보겠다고 나설 때',
  },
  {
    name: '나만 아니면 돼',
    line: '예능 벌칙 게임에서 걸리지 않은 사람이 외치는 말',
    when: '남이 벌칙에 걸리고 나는 빠져나간 직후',
  },
  {
    name: '늦었다고 생각할 때가 진짜 늦었다',
    also: ['늦었다고 생각할 때가 진짜 너무 늦었다', '늦었다고 생각할 땐 진짜 늦은거다'],
    line: '예능 출연자가 흔한 격언을 뒤집어 한 말',
    when: '이미 늦었는데 이제야 서두르기 시작할 때',
  },
  {
    name: '형이 왜 거기서 나와',
    also: ['형이 거기서 왜 나와', '니가 왜 거기서 나와'],
    line: '예능 몰래카메라에서 놀란 출연자 얼굴에 붙은 자막',
    when: '생각도 못 한 사람이 갑자기 나타난 직후',
  },
  {
    name: '드럼롤 두구두구',
    also: ['두구두구', '두구두구두구', 'drum roll'],
    line: '결과를 발표하기 전에 깔리는 빠른 북소리',
    when: '결과나 순위를 공개하기 직전',
  },
];

/** 사전에 적힌 말에 낱말이 모두 들어 있는 밈을 찾는다. */
export function searchEntries(entries: readonly MemeEntry[], query: string): MemeEntry[] {
  const words = wordsOf(query);
  return entries.filter(({ name, also = [], line, when }) => {
    const labels = [name, ...also, line, when, t(name), t(line), t(when)];
    const text = [...labels, ...labels.map(lettersOf)].join('\n');
    return words.every((word) => text.includes(word));
  });
}

/** 이보다 짧은 이름은 다른 말의 일부일 때가 많아서, 똑같을 때만 알아본다 */
const MIN_PART = 3;

/** 파일 이름으로 어느 밈인지 알아낸다. 여럿이면 이름이 가장 긴 것이다. */
export function entryFor(fileName: string): MemeEntry | undefined {
  const file = lettersOf(nameFromFile(fileName));
  const matched = (entry: MemeEntry) =>
    Math.max(
      ...[entry.name, ...(entry.also ?? [])]
        .map(lettersOf)
        .map((one) =>
          one.length > 0 && (one === file || (one.length >= MIN_PART && file.includes(one)))
            ? one.length
            : 0,
        ),
    );
  const [best] = MEME_ENTRIES.filter((entry) => matched(entry) > 0).toSorted(
    (a, b) => matched(b) - matched(a),
  );
  return best;
}
