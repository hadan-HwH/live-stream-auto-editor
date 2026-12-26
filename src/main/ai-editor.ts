import type { EditView, Speech } from '@/core/api';
import type { ChatLine } from '@/core/chat-overlay';
import type { Board } from '@/core/edit';
import type { Language } from '@/core/language';
import { visibleTo } from '@/core/ai-look';
import { AiError, type Fetch } from './ai-client';
import type { AiSettings } from './ai-settings';
import { editByPrompt } from './prompt-edit';

interface Material {
  view: EditView;
  speech: (broadcastId: number) => Speech;
  chat: (broadcastId: number) => ChatLine[];
}

/** 사람이 보낸 부탁을 고른 AI에 맡긴다. 한 번에 하나만 한다. */
export class AiEditor {
  private asking?: AbortController;

  constructor(
    private readonly settings: Pick<AiSettings, 'target'>,
    private readonly fetch: Fetch,
    private readonly language: () => Language,
    private readonly open: (editId: number) => Material | undefined,
  ) {}

  async ask(editId: number, prompt: string, board: Board) {
    this.stop();
    const { signal } = (this.asking = new AbortController());
    const target = this.settings.target();
    if (!target || (!target.key && target.provider !== 'custom')) throw new AiError('noKey');
    const material = this.open(editId);
    if (!material) throw new AiError('failed');
    const { view, speech, chat } = material;
    // 쓸 방송과 짤의 말만 읽는다. 채팅은 이 방송의 것만 보낸다.
    const seen = visibleTo(board, { view, speeches: {}, chats: {} }).view;
    const own = view.edit.broadcastId;
    const heard = new Set([
      ...seen.broadcasts.map((b) => b.id),
      ...seen.memes.map((m) => m.broadcastId),
    ]);
    const state = {
      view,
      speeches: Object.fromEntries([...heard].map((id) => [id, speech(id)])),
      chats: { [own]: chat(own) },
    };
    return editByPrompt({
      target,
      prompt,
      board,
      state,
      fetch: this.fetch,
      signal,
      language: this.language(),
    });
  }

  stop() {
    this.asking?.abort();
  }
}
