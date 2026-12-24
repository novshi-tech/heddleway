import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";

// In `npm run dev`, answers /app and everything under it with the app's page, as the Worker does (src/web/app.ts).
const appPage: Plugin = {
  name: "app-page",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (/^\/app(?:[/?]|$)/.test(req.url ?? "")) req.url = "/app.html";
      next();
    });
  },
};

export default defineConfig({
  plugins: [appPage, react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    outDir: "dist",
    // Not `assets/`: the Worker serves its own files there (src/web/pwa.ts).
    assetsDir: "app-assets",
    // The page's CSP allows files of this origin only, so nothing is inlined as a data: URL.
    assetsInlineLimit: 0,
    rolldownOptions: { input: "app.html" },
  },
  // `npm run dev` here takes the API and the signed-in pages from `npm run dev` at the repository root.
  server: { proxy: { "/ui/api": "http://localhost:8787" } },
  test: { environment: "jsdom", include: ["test/**/*.test.{ts,tsx}"] },
});
