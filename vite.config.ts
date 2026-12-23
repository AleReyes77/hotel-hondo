import { defineConfig } from "vite";

export default defineConfig({
  root: ".",
  base: "/static/dist/",
  publicDir: false,
  build: {
    outDir: "static/dist",
    emptyOutDir: true,
    manifest: true,
    target: "es2022",
    // Three.js pesa más de 500 kB por sí solo; se carga aparte y después de la portada.
    chunkSizeWarningLimit: 800,
    rollupOptions: { input: "frontend/src/main.ts" },
  },
});
