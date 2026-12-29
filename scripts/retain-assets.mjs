// Run after both Vite builds and Workbox. Previous chunks must never enter the
// current offline precache or overwrite the current release's entry points.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://luma.bhwa233.com/";
const catalog = "release-assets.json";
const hashed = /^(?:account-)?assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2)$/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const types = {
  js: /^(?:text|application)\/javascript$/,
  css: /^text\/css$/,
  woff2: /^font\/woff2$/,
};

async function download(fetcher, path, signal, limit, type, expected) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetcher(origin + path, {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      });
      if (path === catalog && res.status === 404) return null;
      const mime = res.headers.get("content-type")?.split(";")[0].trim();
      if (res.status !== 200 || !type.test(mime) || !res.body) {
        await res.body?.cancel();
        throw Error(path + ": " + res.status + " " + mime);
      }
      const parts = [];
      let size = 0;
      for await (const part of res.body) {
        size += part.length;
        if (size > limit) throw Error(path + ": oversized");
        parts.push(part);
      }
      const bytes = Buffer.concat(parts);
      if (!size || (expected && digest(bytes) !== expected))
        throw Error(path + ": invalid content");
      return bytes;
    } catch (error) {
      if (i || signal.aborted) throw error;
      await delay(500);
    }
  }
}

async function previousReleases(get) {
  const bytes = await get(catalog, 1024 * 1024, /^application\/json$/);
  if (bytes) {
    const { releases } = JSON.parse(bytes.toString());
    return releases
      .slice(0, 2)
      .map((files) =>
        Object.entries(files).filter(
          ([path, hash]) =>
            hashed.test(path) &&
            typeof hash === "string" &&
            /^[a-f0-9]{64}$/.test(hash),
        ),
      );
  }
  // First deployment from a version without a catalog. Read the public
  // manifests as text only, never execute them or follow external URLs.
  const [sw, account] = await Promise.all([
    get("sw.js", 1024 * 1024, types.js),
    get("account", 1024 * 1024, /^text\/html$/),
  ]);
  const paths = [
    ...Array.from(sw.toString().matchAll(/"url":"([^"]+)"/g), (m) => m[1]),
    ...Array.from(
      account.toString().matchAll(/(?:href|src)="\/([^"]+)"/g),
      (m) => m[1],
    ),
  ];
  return [
    paths.filter((path) => hashed.test(path)).map((path) => [path, null]),
  ];
}

export async function retainAssets(dir, fetcher = fetch) {
  const current = {};
  for (const folder of ["assets", "account-assets"]) {
    for (const name of (await readdir(join(dir, folder))).sort()) {
      const path = folder + "/" + name;
      if (hashed.test(path))
        current[path] = digest(await readFile(join(dir, path)));
    }
  }
  const releases = [current];
  const signal = AbortSignal.timeout(60000);
  const get = (path, limit, type, hash) =>
    download(fetcher, path, signal, limit, type, hash);
  const known = new Map(Object.entries(current));
  let added = 0;
  try {
    const prior = await previousReleases(get);
    let remaining = 100 * 1024 * 1024;
    for (const files of prior) {
      if (files.length > 2000) throw Error("Asset catalog too large");
      const release = {};
      const queue = files.values();
      async function copy() {
        for (const [path, expected] of queue) {
          if (signal.aborted || remaining <= 0) return;
          const existing = known.get(path);
          if (existing) {
            if (!expected || existing === expected) release[path] = existing;
            continue;
          }
          try {
            const bytes = await get(
              path,
              10 * 1024 * 1024,
              types[hashed.exec(path)[1]],
              expected,
            );
            remaining -= bytes.length;
            if (remaining < 0) return;
            await writeFile(join(dir, path), bytes, { flag: "wx" });
            release[path] = digest(bytes);
            known.set(path, release[path]);
            added++;
          } catch (error) {
            console.warn("Skipped previous asset:", error.message);
          }
        }
      }
      await Promise.all(Array.from({ length: 6 }, copy));
      releases.push(release);
      if (Object.keys(release).length !== files.length)
        console.warn(
          "Partial release retained",
          Object.keys(release).length,
          files.length,
        );
    }
  } catch (error) {
    // A prior outage must not prevent a recovery deployment.
    console.warn("Previous assets unavailable:", error.message);
  }
  await writeFile(join(dir, catalog), JSON.stringify({ releases }));
  console.log("Retained", added, "previous static assets");
  return releases;
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.env.WORKERS_CI_COMMIT_SHA
)
  await retainAssets(
    fileURLToPath(new URL("../apps/web/dist/", import.meta.url)),
  );
