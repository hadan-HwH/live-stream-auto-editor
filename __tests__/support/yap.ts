import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { heardSpan, pieceCount, SPEED } from '@/core/transcript';

/** 가짜 yap을 폴더에 넣는다. script에는 yap 대신 할 일을 적는다. 받아쓸 파일은 마지막 인자다. */
export function fakeYap(folder: string, script: string) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'yap'), `#!/bin/sh\n${script}\n`);
  chmodSync(join(folder, 'yap'), 0o755);
}

/** 들린 낱말과, 들리기 시작하고 끝난 때(초) */
type Heard = [text: string, start: number, end: number];

/** 진짜 yap이 내놓는 것과 같은 모양의 글을 적는 명령 */
export const say = (...words: Heard[]) => `echo '${jsonOf(words)}'`;

function jsonOf(words: Heard[]): string {
  const segments = words.map(([text, start, end], id) => ({
    ...{ id, start, end, text: `${text}.` },
    words: [{ start, end, text }],
  }));
  return JSON.stringify({ metadata: { language: 'ko-KR' }, segments });
}

/**
 * 방송 하나를 받아쓰는 가짜 yap. 말마다 파일의 몇 초에 시작하는지 적고, 낱말은 0.5초마다 하나씩이다.
 * 부를 때마다 다음 조각에서 들리는 말을 내놓는다. until번째 조각부터는 풀어 줄 때까지 기다린다.
 */
export function fakeTalk(folder: string, seconds: number, talk: [text: string, atS: number][]) {
  const said = talk.flatMap(([text, atS]) =>
    text.split(' ').map((word, i) => ({ word, atS: atS + i * 0.5 })),
  );
  const fileMs = seconds * 1_000;
  const notes = join(folder, 'talk');
  rmSync(notes, { recursive: true, force: true });
  mkdirSync(notes, { recursive: true });
  for (let piece = 0; piece < pieceCount(fileMs); piece++) {
    const { startMs, endMs } = heardSpan(piece, fileMs);
    const heard = said
      .filter(({ atS }) => atS * 1_000 >= startMs && atS * 1_000 < endMs)
      .map(({ word, atS }): Heard => {
        const start = (atS - startMs / 1_000) / SPEED;
        return [word, start, start + 0.4 / SPEED];
      });
    writeFileSync(join(notes, `${piece}.json`), jsonOf(heard));
  }
  const waitAt = (piece: number) => writeFileSync(join(notes, 'until'), String(piece));
  waitAt(pieceCount(fileMs));
  fakeYap(
    folder,
    `cd "${notes}"
echo "$6" >> calls
piece=$(cat next 2>/dev/null || echo 0)
while [ "$piece" -ge "$(cat until)" ]; do sleep 0.05; done
echo $((piece + 1)) > next
cat "$piece.json"`,
  );
  return { waitAt, calls: join(notes, 'calls') };
}
