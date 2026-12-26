import { grabFrame } from './ffmpeg';

/** 한꺼번에 이만큼만 꺼낸다. 방송 파일은 커서 하나 여는 데도 메모리를 많이 쓴다 */
const AT_ONCE = 3;

/** 영상의 한 장면을 작은 그림으로 꺼낸다. 한 번 꺼낸 그림은 앱을 끌 때까지 기억한다. */
export class Frames {
  private readonly kept = new Map<string, Promise<Buffer>>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** height는 그림의 높이다. 적지 않으면 목록에 쓰는 작은 그림이다 */
  at(path: string, ms: number, height?: number): Promise<Buffer> {
    const key = `${ms} ${height} ${path}`;
    const kept = this.kept.get(key);
    if (kept) return kept;
    const grabbing = this.inTurn(() => grabFrame(path, ms, height));
    this.kept.set(key, grabbing);
    grabbing.catch(() => this.kept.delete(key));
    return grabbing;
  }

  private async inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    else this.running++;
    try {
      return await work();
    } finally {
      // 기다리던 것이 있으면 자리를 넘겨준다.
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}
