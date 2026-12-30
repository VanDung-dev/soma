import { createReadStream } from "node:fs";
import { cp, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { defineConfig, type Connect } from "vite";
import { wikipediaProxyPlugin } from "./scripts/wikipedia-proxy.mjs";

const require = createRequire(import.meta.url);
const joditFreePlugins = {
  name: "soma-jodit-free-plugins",
  transform(code: string, id: string) {
    if (!id.replaceAll("\\", "/").endsWith("/jodit/esm/plugins/all.js")) return;
    return code.replace(/^import ["']\.\/(ai-assistant|ai-commands|speech-recognize)\/\1\.js["'];\r?\n/gm, "");
  },
};

const modelArchivePath = /^\/models\/z-anatomy\/z-anatomy(?:-[0-9a-f]{64})?\.tar\.br$/;

function serveModelArchive(directory: string): Connect.NextHandleFunction {
  return (request, response, next) => {
    const path = request.url?.split("?", 1)[0];
    if (!path || !modelArchivePath.test(path)
      || (request.method !== "GET" && request.method !== "HEAD")) return next();
    const source = join(directory, path.slice(1));
    void stat(source).then(async file => {
      if (!file.isFile()) return next();
      response.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": file.size,
        "Cache-Control": "no-store",
      });
      if (request.method === "HEAD") response.end();
      else await pipeline(createReadStream(source), response);
    }).catch(error => {
      if (response.headersSent) response.destroy();
      else if (error.code === "ENOENT") next();
      else next(error);
    });
  };
}

export default defineConfig(({ mode }) => {
  const desktop = mode === "desktop";
  const publicDir = fileURLToPath(new URL("./public", import.meta.url));
  const licensePath = fileURLToPath(new URL("../../LICENSE", import.meta.url));
  const noticePath = fileURLToPath(new URL("../../NOTICE", import.meta.url));
  const licenseFiles = [
    ["licenses/LICENSE.txt", licensePath],
    ["licenses/NOTICE.txt", noticePath],
    ["licenses/brotli.txt", fileURLToPath(new URL("../../licenses/brotli.txt", import.meta.url))],
    ["licenses/lesson-content.txt", fileURLToPath(new URL("../../licenses/lesson-content.txt", import.meta.url))],
    ["licenses/squoosh.txt", fileURLToPath(new URL("../../licenses/squoosh.txt", import.meta.url))],
    ["licenses/jodit.txt", require.resolve("jodit/LICENSE.txt")],
    ["licenses/dompurify.txt", join(dirname(require.resolve("dompurify")), "../LICENSE")],
  ] as const;
  return {
    base: "/",
    plugins: [
      joditFreePlugins,
      wikipediaProxyPlugin,
      {
        name: "soma-model-archive",
        configureServer(server) { server.middlewares.use(serveModelArchive(publicDir)); },
        configurePreviewServer(server) {
          if (!desktop) server.middlewares.use(serveModelArchive(resolve(server.config.root, server.config.build.outDir)));
        },
      },
      {
        name: "soma-editor-notices",
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const pathname = request.url?.split("?", 1)[0];
            const path = licenseFiles.find(([fileName]) => `/${fileName}` === pathname)?.[1];
            if (!path) return next();
            void readFile(path, "utf8").then(text => {
              response.setHeader("Content-Type", "text/plain; charset=utf-8");
              response.end(text);
            }, next);
          });
        },
        async generateBundle() {
          for (const [fileName, path] of licenseFiles) {
            this.emitFile({ type: "asset", fileName, source: await readFile(path, "utf8") });
          }
        },
      },
      desktop && {
        name: "soma-desktop-public-assets",
        apply: "build",
        writeBundle({ dir }) {
          if (!dir) return;
          return cp(publicDir, dir, {
            recursive: true,
            filter: source => source !== join(publicDir, "models"),
          });
        },
      },
    ],
    clearScreen: false,
    optimizeDeps: {
      include: ["jodit", "jodit/esm/modules/widget/index.js", "jodit/esm/plugins/all.js"],
      rolldownOptions: { plugins: [joditFreePlugins] },
    },
    server: { port: 5173, strictPort: true, proxy: { "^/v1/": "http://127.0.0.1:8080" }, watch: { ignored: ["**/src-tauri/**"] } },
    build: {
      target: "es2020",
      outDir: desktop ? "dist-desktop" : "dist",
      copyPublicDir: !desktop,
    },
  };
});
