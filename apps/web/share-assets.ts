import { build } from "esbuild";
import { compile } from "tailwindcss";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { fileURLToPath } from "node:url";

// Public entries bypass Vite's Tailwind plugin. Compile just the animation
// utilities used by the shared shadcn popups, without workspace styles or Preflight.
async function popupUtilities() {
  const resolve = createRequire(import.meta.url).resolve;
  const css = await compile(
    readFileSync(resolve("tailwindcss/theme.css"), "utf8") +
      readFileSync(resolve("tw-animate-css"), "utf8") +
      "@tailwind utilities;",
  );
  const classes = ["combobox", "select", "dropdown-menu", "popover", "dialog"]
    .flatMap((name) =>
      readFileSync(
        new URL(`./src/ui/${name}.tsx`, import.meta.url),
        "utf8",
      ).split(/[\s"']+/),
    )
    .filter((token) =>
      /(?:^|:)(?:animate-|slide-|fade-|zoom-|duration-|origin-)/.test(token),
    );
  return css.build(classes);
}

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
  const utilities = await popupUtilities();
  for (const file of outputFiles) {
    if (file.path.endsWith(".css") && !file.path.endsWith("share-links.css"))
      file.contents = Buffer.from(file.text + utilities);
  }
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
