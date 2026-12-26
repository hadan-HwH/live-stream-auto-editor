import type { ChatMessage } from '@/core/types';
import { crowd, MIN, steady } from './chat';

export const HOUR = 60 * MIN;

/** 한 시간짜리 가짜 방송의 채팅. 20분에 30명이 웃고, 50분에 20명이 놀란다. */
export const broadcastChats: ChatMessage[] = [
  ...steady('안녕하세요 반가워요', HOUR),
  ...crowd('ㅋㅋㅋ 이걸 이긴다고', 20 * MIN, 30),
  ...crowd('ㄷㄷ 미쳤다', 50 * MIN, 20),
].sort((a, b) => a.atMs - b.atMs);
