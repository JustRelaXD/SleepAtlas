import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The built app is served by main.py at "/" with assets under /static/app/.
// In development Vite proxies the API and media routes to the Python server.
const target = process.env.SLEEPATLAS_API || "http://127.0.0.1:8931";

export default defineConfig({
  plugins: [react()],
  base: "/static/app/",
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
