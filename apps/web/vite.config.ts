import {iconPacks} from "./icon-packs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { shareAssets } from "./share-assets";
import { defineConfig } from "vite";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FileText,
  Folder,
  Table2,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Bell,
  History,
  Zap,
  Settings,
  LayoutDashboard,
  Workflow,
  Star,
  Trash2,
  ChevronsLeft,
  InboxIcon,
} from "lucide-react";
import { VitePWA } from "vite-plugin-pwa";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
const proxy = {
  "/api": { target: "http://localhost:8788", ws: true },
  "/mcp": "http://localhost:8788",
  "/s/": "http://localhost:8788",
};
function commitId() {
  const sha =
    process.env.WORKERS_CI_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA;
  if (sha && /^[a-f0-9]{40}$/i.test(sha)) return sha;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}
const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
export default defineConfig({
  // The account app uses React 19. Keep editor dependencies on the workspace renderer.
  resolve: { dedupe: ["react", "react-dom"] },
  define: {
    __LUMA_BUILD__: JSON.stringify({
      version,
      commit: commitId(),
      builtAt: new Date().toISOString(),
    }),
  },
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        workbook: fileURLToPath(new URL("./workbook.html", import.meta.url)),
      },
    },
  },
  worker: { format: "es" },
  optimizeDeps: {
    include: [
      "pdfjs-dist",
      "@tiptap/pm/transform",
      "idb",
      "katex",
      "streamdown",
      "@streamdown/math",
      "@luma/contracts > read-excel-file/universal-single-thread",
      "@luma/contracts > write-excel-file/universal-single-thread",
    ],
  },
  plugins: [
    iconPacks(),
    shareAssets(),
    {
      name: "shared-grid",
      apply: "build",
      buildStart() {
        this.emitFile({
          type: "chunk",
          fileName: "live-grid.js",
          id: fileURLToPath(new URL("./src/live-entry.ts", import.meta.url)),
        });
      },
      writeBundle(_, bundle) {
        // Follow only the initial import. Further dynamic imports are editors
        // and dialogs which must stay off the first-paint path.
        const assets = new Set<string>();
        function collect(file: string) {
          const chunk = bundle[file];
          if (!chunk || chunk.type !== "chunk" || assets.has(file)) return;
          assets.add(file);
          chunk.viteMetadata?.importedCss.forEach((css) => assets.add(css));
          chunk.imports.forEach(collect);
        }
        const entry = bundle["live-grid.js"];
        if (entry?.type === "chunk") {
          entry.imports.forEach(collect);
          entry.dynamicImports.forEach(collect);
        }
        writeFileSync(
          new URL("../worker/src/live-assets.ts", import.meta.url),
          "export const liveAssets: string[] = " +
            JSON.stringify([...assets]) +
            ";\n",
        );
      },
    },
    {
      name: "shared-grid-dev",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use("/live-grid.js", (_req, res) => {
          res.setHeader("Content-Type", "text/javascript");
          res.end(`import RefreshRuntime from '/@react-refresh';
          RefreshRuntime.injectIntoGlobalHook(window);
          window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
          window.__vite_plugin_react_preamble_installed__=true;
          import('/src/live-entry.ts');`);
        });
      },
    },
    react(),
    tailwind(),
    {
      name: "luma-first-paint",
      async transformIndexHtml(html) {
        const icons = {
          note: FileText,
          folder: Folder,
          table: Table2,
          shortcut: ArrowUpRight,
          ChevronDown,
          ChevronRight,
          Plus,
          Search,
          Bell,
          History,
          Zap,
          Settings,
          LayoutDashboard,
          Workflow,
          Star,
          InboxIcon,
          Trash2,
          PanelLeft: ChevronsLeft,
        };
        const { outputFiles } = await build({
          entryPoints: [
            fileURLToPath(new URL("./src/startup.ts", import.meta.url)),
          ],
          bundle: true,
          write: false,
          format: "iife",
          minify: true,
          define: {
            BOOT_ICONS: JSON.stringify(
              Object.fromEntries(
                Object.entries(icons).map(([key, Icon]) => [
                  key,
                  renderToStaticMarkup(createElement(Icon)),
                ]),
              ),
            ),
          },
        });
        const code = outputFiles[0].text;
        return html.replace(
          "<!-- luma-startup -->",
          () => "<script>" + code + "</script>",
        );
      },
    },
    VitePWA({
      manifest: false,
      injectRegister: "inline",
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.js",
      injectManifest: {
        rollupFormat: "iife",
        globPatterns: [
          "index.html",
          "workbook.html",
          "assets/**/*.{js,css,woff2}",
          "*.{svg,png,webmanifest}",
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  preview: { proxy },
  server: { proxy },
});
