import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    target: "es2020",
    outDir: "../dashboard/assets",
    emptyOutDir: false,
    minify: true,
    sourcemap: false,
    lib: {
      entry: "src/dashTouchZoom.ts",
      name: "PortfolioTouchZoom",
      formats: ["iife"],
      fileName: () => "touch-zoom.js",
    },
  },
});
