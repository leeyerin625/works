// 단위 테스트 설정.
// Worker 전용 모듈 "cloudflare:email" 은 Node 에 없으므로 테스트 때만 가짜 파일로 바꿔 끼운다.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "cloudflare:email": fileURLToPath(new URL("./test/stubs/cloudflare-email.ts", import.meta.url)),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
