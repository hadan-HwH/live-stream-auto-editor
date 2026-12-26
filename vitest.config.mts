import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['__tests__/{core,main}/**/*.test.ts'],
          // 영상을 진짜로 만드는 시험이 있다. 컴퓨터가 바쁘면 몇 초가 몇십 초가 된다.
          testTimeout: 120_000,
          hookTimeout: 60_000,
          // node:sqlite를 쓸 때마다 나오는 안내를 끈다.
          execArgv: ['--disable-warning=ExperimentalWarning'],
        },
      },
      // 앱을 실제로 켜서 확인한다. 먼저 빌드해야 한다(npm run test:app).
      {
        extends: true,
        test: {
          name: 'app',
          include: ['__tests__/app/**/*.test.ts'],
          // 앱을 열 개씩 함께 켜면 서로 기다리다가 시간을 넘긴다.
          maxWorkers: 4,
          testTimeout: 60_000,
          // 한 시간짜리 시험 영상을 여럿이 함께 만든다. 컴퓨터가 바쁘면 1분을 넘긴다.
          hookTimeout: 180_000,
        },
      },
    ],
  },
});
