import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { Readable } from 'node:stream';

const IMAGES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * 영상 파일에서 화면이 달라는 범위만 읽어 준다.
 * 그래서 몇 GB짜리 영상도 다 읽지 않고 아무 데로나 바로 옮길 수 있다.
 */
export function serveFile(path: string, range: string | null): Response {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  if (size === undefined) return new Response(null, { status: 404 });

  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
  const start = Number(from ?? 0);
  const end = to ? Math.min(Number(to), size - 1) : size - 1;
  if (start >= size) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  }
  const part = createReadStream(path, { start, end });
  return new Response(Readable.toWeb(part) as ReadableStream, {
    status: from === undefined ? 200 : 206,
    headers: {
      'content-type': IMAGES[extname(path).toLowerCase()] ?? 'video/mp4',
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      // 화면의 소리 크기를 바꾸고 캔버스를 그림으로 저장하려면 있어야 한다.
      'access-control-allow-origin': '*',
      ...(from !== undefined && { 'content-range': `bytes ${start}-${end}/${size}` }),
    },
  });
}
