import { findCandidates } from './candidates';
import { emoteOnlySpans } from './emote-only';
import type { Language } from './language';
import { countPeople, type PeopleGraph } from './people';
import { sampleChats } from './samples';
import type { ChatMessage, JudgedCandidate, ListedCandidate, Span } from './types';
import { carryVerdicts } from './verdicts';
import { sharedWords } from './words';

export interface Analysis {
  graph: PeopleGraph;
  emoteOnly: Span[];
  candidates: ListedCandidate[];
}

/** 채팅에서 화면에 보여줄 것을 모두 뽑는다. 예전에 고르거나 버린 판단은 이어받는다. */
export function analyze(
  messages: ChatMessage[],
  durationMs: number,
  judged: JudgedCandidate[],
  language: Language = 'ko',
): Analysis {
  const graph = countPeople(messages, durationMs, language);
  const words = sharedWords(messages, graph.people.all, language);
  const candidates = carryVerdicts(findCandidates(graph, words, durationMs), judged);
  return {
    graph,
    emoteOnly: emoteOnlySpans(messages, durationMs),
    candidates: candidates.map((c) => ({ ...c, samples: sampleChats(messages, c, language) })),
  };
}
