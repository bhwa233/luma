// Read source files only. Never execute scripts from the input repository.
import { readFileSync, readdirSync } from "node:fs";
import { join, basename, extname } from "node:path";
import { deepStrictEqual, ok } from "node:assert";
import { createHash } from "node:crypto";
const root = process.argv[2];
if (!root)
  throw Error(
    "Usage: node scripts/stock-groups.mjs <stock-json checkout> [--apply]",
  );
const read = (p) => readFileSync(join(root, p), "utf8");
const groups = [],
  mapping = new Map();
for (const dir of ["topics-json", "topics"]) {
  for (const file of readdirSync(join(root, dir), { recursive: true }).sort()) {
    const md = dir === "topics";
    if (!file.endsWith(md ? ".md" : ".json")) continue;
    const data = read(join(dir, file));
    const lines = (lang) => [
      ...new Set(
        Array.from(data.matchAll(/^```(alias|stock)\s*\n([\s\S]*?)^```/gm))
          .filter((m) => m[1] === lang)
          .flatMap((m) =>
            m[2]
              .split("\n")
              .map((x) => x.trim())
              .filter(Boolean),
          ),
      ),
    ];
    const obj = md
      ? { aliases: lines("alias"), stocks: lines("stock") }
      : JSON.parse(data);
    const label = obj.name || basename(file, extname(file));
    const items = Array.isArray(obj)
      ? obj
      : (obj.stocks ?? obj["股票组"] ?? obj.list ?? obj.items ?? obj.content);
    if (!items?.length) continue;
    const aliases = [
      ...new Set(
        [obj.aliases ?? obj.alias ?? []].flat().filter((x) => x && x !== label),
      ),
    ];
    for (const key of [label, ...aliases]) {
      ok(!mapping.has(key), "Duplicate label " + key);
      mapping.set(key, items);
    }
    groups.push({ label, items, aliases });
  }
}
deepStrictEqual(
  Object.fromEntries(mapping),
  JSON.parse(read("stockGroup.json")),
);
const hash = createHash("sha256").update(JSON.stringify(groups)).digest("hex");
const mutationId =
  hash.slice(0, 8) +
  "-" +
  hash.slice(8, 12) +
  "-4" +
  hash.slice(13, 16) +
  "-a" +
  hash.slice(17, 20) +
  "-" +
  hash.slice(20, 32);
const payload = { title: "股票题材", library: "股票库", groups, mutationId };
console.error({
  topics: groups.length,
  keys: mapping.size,
  stocks: new Set(groups.flatMap((g) => g.items)).size,
  links: groups.flatMap((g) => g.items).length,
});
if (process.argv[3] === "--apply") {
  const key = process.env.LUMA_API_TOKEN;
  if (!key) throw Error("LUMA_API_TOKEN required");
  const endpoint = new URL(
    "/api/v1/import_directory",
    process.env.LUMA_URL ?? "https://luma.bhwa233.com",
  );
  ok(endpoint.protocol === "https:" || endpoint.hostname === "127.0.0.1");
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw Error("Import failed " + response.status);
  console.log(await response.json());
} else console.log(JSON.stringify(payload, null, 2));
