// Snapshot installed declarations before changing dependencies, then compare after install.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const web = new URL("../apps/web/", import.meta.url);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const [mode, path] = process.argv.slice(2);
if (!["--save", "--compare"].includes(mode) || !path)
  throw Error(
    "Usage: node scripts/vtable-declarations.mjs --save|--compare snapshot.json",
  );
const versions = {},
  files = {};
for (const name of Object.keys(
  read(new URL("package.json", web)).dependencies,
).sort()) {
  if (!name.startsWith("@visactor/") || !name.includes("vtable")) continue;
  const root = new URL("node_modules/" + name + "/", web);
  const pkg = read(new URL("package.json", root));
  versions[name] = pkg.version;
  const types = new URL("es/", root);
  for (const file of readdirSync(types, { recursive: true }).sort()) {
    if (file.endsWith(".d.ts"))
      files[name + "/" + file] = createHash("sha256")
        .update(readFileSync(new URL(file, types)))
        .digest("hex");
  }
  if (!Object.keys(files).some((f) => f.startsWith(name + "/")))
    throw Error("No declarations for " + name);
}
if (mode === "--save") {
  writeFileSync(path, JSON.stringify({ versions, files }, null, 2) + "\n");
  console.log(versions, Object.keys(files).length);
} else {
  const base = read(path);
  const added = Object.keys(files).filter((f) => !base.files[f]);
  const changed = Object.keys(files).filter(
    (f) => base.files[f] && base.files[f] !== files[f],
  );
  const removed = Object.keys(base.files).filter((f) => !files[f]);
  console.log(
    JSON.stringify(
      { from: base.versions, to: versions, added, changed, removed },
      null,
      2,
    ),
  );
  if (added.length + changed.length + removed.length) process.exitCode = 1;
}
