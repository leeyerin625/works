/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// 방문자 화면 빌드 설정. 실제 빌드는 scripts/build.ts가 이 설정에 base와 입력 파일을 더해 실행한다.
// 편집기(editor/server.ts)는 같은 설정으로 개발 서버를 띄운다.
export default defineConfig({
  plugins: [preact({ prerender: { enabled: false } })],
  css: { devSourcemap: true },
  build: {
    target: 'es2020',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
  },
  // 단위 테스트는 test/ 만. worker/ 는 자기 설정(worker/vitest.config.ts)으로 따로 돈다.
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['node_modules/**', 'worker/**', 'dist/**'],
  },
});
