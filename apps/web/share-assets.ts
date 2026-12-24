import { build } from "esbuild";
import type { Plugin } from "vite";
import { fileURLToPath } from "node:url";

// No workspace bootstrap, local database, or service worker on public links.
async function bundle() {
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
    entryPoints: [
      "src/share.tsx",
      "src/share-map.tsx",
      "src/share-board.tsx",
      "src/share-links.tsx",
    ],
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    minify: true,
    outdir: "dist",
    loader: { ".woff2": "file", ".png": "dataurl" },
    assetNames: "share-font",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  return outputFiles;
}
export function shareAssets(): Plugin {
  return {
    name: "public-share",
    async generateBundle() {
      for (const file of await bundle())
        this.emitFile({
          type: "asset",
          fileName: file.path.split("/").pop()!,
          source: file.contents,
        });
    },
    configureServer(server) {
      let pending: ReturnType<typeof bundle> | undefined;
      server.watcher.on("change", () => {
        pending = undefined;
      });
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split("?")[0];
        if (
          !url ||
          ![
            "/share.css",
            "/share.js",
            "/share-font.woff2",
            "/share-map.css",
            "/share-map.js",
            "/share-board.js",
            "/share-board.css",
            "/share-links.css",
            "/share-links.js",
          ].includes(url)
        )
          return next();
        try {
          const file = (await (pending ??= bundle())).find((f) =>
            f.path.endsWith(url),
          );
          if (!file) return next();
          res.setHeader(
            "Content-Type",
            url.endsWith(".css")
              ? "text/css"
              : url.endsWith(".js")
                ? "text/javascript"
                : "font/woff2",
          );
          res.end(file.contents);
        } catch (e) {
          pending = undefined;
          next(e);
        }
      });
    },
  };
}
