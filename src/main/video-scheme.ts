import { protocol } from 'electron';
import type { Frames } from './frames';
import { serveFile } from './serve-file';

const SCHEME = 'media';

/** 앱이 준비되기 전에 불러야 한다. */
export function allowVideoScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, stream: true, corsEnabled: true },
    },
  ]);
}

/**
 * 화면이 `media://<종류>/<id>`로 영상을, 뒤에 `frame=<시각>`을 붙여 그 시각의 그림을 볼 수 있게 한다.
 * `big`까지 붙이면 큰 그림이다.
 * 화면은 파일 위치를 말할 수 없다. 기록에 있는 파일만 id로 찾아 내보낸다.
 */
export function serveVideos(
  find: (kind: string, id: number) => string | undefined,
  frames: Frames,
) {
  protocol.handle(SCHEME, async ({ url, headers }) => {
    const { hostname, pathname, searchParams } = new URL(url);
    const path = find(hostname, Number(pathname.slice(1)));
    if (!path) return NOT_FOUND();
    const frame = searchParams.get('frame');
    if (frame === null) return serveFile(path, headers.get('range'));
    return frames
      .at(path, Number(frame), searchParams.has('big') ? BIG_FRAME : undefined)
      .then(
        (jpeg) => new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } }),
        NOT_FOUND,
      );
  });
}

/** 네모를 맞추며 자세히 볼 그림의 높이 */
const BIG_FRAME = 432;

const NOT_FOUND = () => new Response(null, { status: 404 });
