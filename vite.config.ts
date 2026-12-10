import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error plain JS dev helper
import { devAiProxy } from "./scripts/dev-ai-proxy.mjs";

// base "./": the built screen is served by llama-server (--path) from any folder, offline.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), devAiProxy()],
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true },
  build: { outDir: "dist", chunkSizeWarningLimit: 1500 },
});
