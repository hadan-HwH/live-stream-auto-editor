import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { findFfmpeg, LOCAL_ONLY, seconds, type ToolOptions } from './ffmpeg';

/** 한 번에 재는 길이. 방송은 몇 시간이라 보이는 데만 잰다 */
export const BLOCK_S = 10;
export const PER_SECOND = 100;
const RATE = 8_000;
const EACH = RATE / PER_SECOND;

const run = promisify(execFile);

/** 파일의 block번째 10초에서 0.01초마다 가장 큰 소리. 0에서 255까지고, 소리가 없으면 0이다 */
export async function loudnessIn(path: string, block: number, options: ToolOptions = {}) {
  const loud = new Uint8Array(BLOCK_S * PER_SECOND);
  const heard = await run(
    findFfmpeg('ffmpeg', options),
    [
      ...['-v', 'error', '-nostdin', ...LOCAL_ONLY],
      ...['-ss', seconds(block * BLOCK_S * 1_000), '-t', String(BLOCK_S), '-i', path],
      ...['-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0'],
      ...['-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'],
    ],
    { encoding: 'buffer', maxBuffer: 1 << 24 },
  ).catch(() => null);
  if (!heard) return loud;
  const { stdout } = heard;
  const samples = Math.min(stdout.length >> 1, loud.length * EACH);
  for (let i = 0; i < samples; i++) {
    const at = Math.floor(i / EACH);
    loud[at] = Math.max(loud[at]!, Math.min(255, Math.abs(stdout.readInt16LE(i * 2)) >> 7));
  }
  return loud;
}
