import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { AiDraft, AiProvider, AiView } from '@/core/ai';

/** 키를 잠그고 푸는 것. 앱에서는 macOS의 키체인을 쓴다(Electron safeStorage) */
export interface Lock {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(locked: Buffer): string;
}

interface Written {
  now: AiProvider | null;
  /** key는 잠근 키다 */
  saved: Partial<Record<AiProvider, { model: string; address?: string; key?: string }>>;
}

/** 어느 AI를 쓸지와 그 키. 키는 잠가서 컴퓨터에만 두고, 화면에는 넘기지 않는다. */
export class AiSettings {
  constructor(
    private readonly path: string,
    private readonly lock: Lock,
  ) {}

  view(): AiView {
    const { now, saved } = this.read();
    const seen = Object.entries(saved).map(([provider, { key, ...rest }]) => [
      provider,
      { ...rest, hasKey: key !== undefined },
    ]);
    return { now, saved: Object.fromEntries(seen) as AiView['saved'] };
  }

  /** 지금 쓰는 AI와 그 키. 고르지 않았거나 키를 지웠으면 없다 */
  target(): AiDraft | undefined {
    const { now, saved } = this.read();
    const one = now && saved[now];
    if (!one) return undefined;
    const { key: _, ...rest } = one;
    return this.fill({ provider: now, ...rest });
  }

  /** 비워 둔 키를 저장해 둔 키로 채운다. 주소가 다르면 채우지 않는다 */
  fill(draft: AiDraft): AiDraft {
    const { key: typed, ...rest } = draft;
    const one = this.read().saved[draft.provider];
    const isSame = one?.key !== undefined && one.address === draft.address;
    const key = typed || (isSame ? this.unlock(one.key!) : undefined);
    return key ? { ...rest, key } : rest;
  }

  save(draft: AiDraft) {
    const { provider, model, address, key } = this.fill(draft);
    if (key && !this.lock.isEncryptionAvailable()) throw new Error('키를 잠글 수 없다');
    const { saved } = this.read();
    this.write({
      now: provider,
      saved: {
        ...saved,
        [provider]: {
          model,
          ...(address && { address }),
          ...(key && { key: this.lock.encryptString(key).toString('base64') }),
        },
      },
    });
  }

  /** 키와 설정을 지운다 */
  forget(provider: AiProvider) {
    const { now, saved } = this.read();
    const { [provider]: _, ...rest } = saved;
    this.write({ now: now === provider ? null : now, saved: rest });
  }

  /** 다른 컴퓨터에서 옮겨 온 키는 풀리지 않는다. 없는 것으로 본다 */
  private unlock(locked: string): string | undefined {
    try {
      return this.lock.decryptString(Buffer.from(locked, 'base64'));
    } catch {
      return undefined;
    }
  }

  private read(): Written {
    if (!existsSync(this.path)) return { now: null, saved: {} };
    try {
      return JSON.parse(readFileSync(this.path, 'utf8')) as Written;
    } catch (error) {
      console.error(error);
      return { now: null, saved: {} };
    }
  }

  private write(next: Written) {
    const draft = `${this.path}.tmp`;
    writeFileSync(draft, JSON.stringify(next), { mode: 0o600 });
    chmodSync(draft, 0o600);
    renameSync(draft, this.path);
  }
}
