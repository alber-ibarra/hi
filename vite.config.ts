import { defineConfig } from "vite";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  // Sin incrustar archivos: la política de seguridad solo admite los propios.
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
});
