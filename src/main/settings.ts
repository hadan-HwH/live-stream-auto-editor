import { join } from 'node:path';
import { app } from 'electron';

// 테스트할 때 가짜 서버와 빈 폴더를 쓰려고 둔 값이다. 설치해서 쓰는 앱에서는 읽지 않는다.
const env = app.isPackaged ? {} : process.env;

/** 짤 영상을 두는 곳. Finder에서 바로 열어 볼 수 있게 동영상 폴더에 둔다 */
const memeDir = env.LORECUT_DATA_DIR
  ? join(env.LORECUT_DATA_DIR, '짤')
  : join(app.getPath('videos'), '라이브 방송 자동 편집기');

export const settings = {
  dataDir: env.LORECUT_DATA_DIR ?? app.getPath('userData'),
  memeDir,
  /** 편집본을 뽑은 숏츠를 두는 곳 */
  shortDir: join(memeDir, '숏츠'),
  hidden: Boolean(env.LORECUT_HIDDEN),
};

/** AI 회사의 주소. 테스트할 때는 같은 경로의 가짜 서버로 바꾼다 */
export const aiUrl = (url: string) =>
  env.LORECUT_AI_URL ? url.replace(/^https:\/\/[^/]+/, env.LORECUT_AI_URL) : url;

/** 방송 사이트의 주소. 테스트할 때는 같은 경로의 가짜 서버로 바꾼다 */
export const siteUrl = (url: string) =>
  env.LORECUT_SITE_URL ? url.replace(/^https:\/\/[^/]+/, env.LORECUT_SITE_URL) : url;
