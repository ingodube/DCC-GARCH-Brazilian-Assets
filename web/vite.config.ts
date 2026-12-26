import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name:'static-executive-fallback',
    transformIndexHtml(html) {
      return html.replace('<div id="root"></div>', '<div id="root"><main style="max-width:900px;margin:40px auto;padding:20px;font-family:system-ui"><h1>Which model best balances risk and return?</h1><p>Plan your investment and portfolio limits, then compare four risk models on Brazilian assets over 2025.</p><p role="status">Loading portfolio settings…</p><noscript>Enable JavaScript to configure and run a portfolio simulation.</noscript><a href="https://github.com/ingodube/DCC-GARCH-Brazilian-Assets">Methodology and source code</a></main></div>');
    }
  }],
  define:{__BUILD_VERSION__:JSON.stringify(new Date().toISOString().slice(0,10))},
  base: "/DCC-GARCH-Brazilian-Assets/",
  build: { target: "es2022", sourcemap: true },
  worker: { format: "es" },
  server: {
    host: "127.0.0.1", port: 4173,
    fs: { allow: [".", "../dashboard/assets", "../dashboard/locales", "../dashboard/math-equations.json", "../dashboard/ui-defaults.json"] },
  },
});
