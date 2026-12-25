import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The built app is served by main.py at "/" with assets under /static/app/.
// A Cloudflare build serves the same files from the site root, so it uses "/".
// In development Vite proxies the API and media routes to the Python server.
const target = process.env.SLEEPATLAS_API || "http://127.0.0.1:8931";
const cloudflareBuild = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

// main.py serves the landing page at "/" and the workspace at "/dashboard".
// On Cloudflare the whole static/app directory is the site root, so put the
// landing page at index.html and move the workspace index to /dashboard/.
function cloudflareSite(): Plugin {
  let outDir = "";
  return {
    name: "sleepatlas-cloudflare-site",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!cloudflareBuild) return;
      const appHtml = readFileSync(`${outDir}/index.html`, "utf8");
      for (const dir of ["dashboard", "m", "static/fonts"]) {
        mkdirSync(`${outDir}/${dir}`, { recursive: true });
      }
      writeFileSync(`${outDir}/dashboard/index.html`, appHtml);
      writeFileSync(`${outDir}/dashboard.html`, appHtml);
      copyFileSync(`${repoRoot}/static/landing.html`, `${outDir}/index.html`);
      copyFileSync(`${repoRoot}/static/mobile.html`, `${outDir}/m/index.html`);
      copyFileSync(`${repoRoot}/static/mobile.html`, `${outDir}/m.html`);
      const font = `${repoRoot}/static/fonts/inter.woff2`;
      if (existsSync(font)) copyFileSync(font, `${outDir}/static/fonts/inter.woff2`);
    },
  };
}

export default defineConfig({
  plugins: [react(), cloudflareSite()],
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
