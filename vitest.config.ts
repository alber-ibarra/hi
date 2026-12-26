import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker/index.ts",
      miniflare: {
        compatibilityDate: "2026-12-01",
        d1Databases: ["DB"],
        r2Buckets: ["VIDEOS"],
        bindings: {
          ADMIN_PASSWORD: "una-clave-larga-de-prueba",
          APP_SECRET: "0123456789abcdef0123456789abcdef",
          IG_APP_ID: "app-123",
          IG_APP_SECRET: "app-secret",
          IG_BASE_URL: "https://ig.test",
        },
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
