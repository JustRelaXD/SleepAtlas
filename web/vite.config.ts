import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The built app is served by main.py at "/" with assets under /static/app/.
// A Cloudflare build serves the same files from the site root, so it uses "/".
// In development Vite proxies the API and media routes to the Python server.
const target = process.env.SLEEPATLAS_API || "http://127.0.0.1:8931";
const cloudflareBuild = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);

export default defineConfig({
  plugins: [react()],
  base: cloudflareBuild ? "/" : "/static/app/",
  build: {
    outDir: "../static/app",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": target,
      "/clips": target,
      "/audio": target,
    },
  },
});
