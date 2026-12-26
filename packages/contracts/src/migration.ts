import { widgetText } from "./widgets";
import { unzipSync } from "fflate";
import Papa from "papaparse";
import { marked, type Token, type Tokens } from "marked";
import {
  detailId,
  cellWire,
  digest,
  clean,
  type Resource,
  type Block,
  type Field,
} from "./index";

export type Source = { path: string; bytes: Uint8Array };
type Media = { id: string; data: string; type: string; name: string };
export type Plan = {
  references: Record<string, string[]>;
  items: Resource[];
  assets: Media[];
  warnings: string[];
  paths: Record<string, string>;
  batch: string;
};
const limit = 64 * 1024 * 1024;
const base = (path: string) => path.split("/").pop()!;
const directory = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const label = (s: string) =>
  s.replace(/\.(md|markdown|csv)$/i, "").replace(/ [0-9a-f]{32}$/i, "") || s;
function normalize(s: string) {
  const parts: string[] = [];
  if (/^([a-z]+:|[\\/])/i.test(s) || s.includes("\0")) throw Error("path");
  for (const segment of s.replaceAll("\\", "/").normalize("NFC").split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!parts.pop()) throw Error("path");
    } else parts.push(segment);
  }
  if (!parts.length || parts.length > 48) throw Error("path");
  return parts.join("/");
}
export function base64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
}
import {inferField} from "./inferField";
export {inferField};
// Resolve only unambiguous links. Other cells remain usable as source text.
function linkSources(
  items: Resource[],
  warnings: string[],
  paths: Record<string, string>,
) {
  const files = new Map(items.map((r) => [r.importPath!, r]));
  const notes = items.filter((r) => r.kind === "note");
  const tables = items.filter((r) => r.kind === "table");
  const aliases = new Map<string, string>();
  const records = new Map<string, { table: string; row: string }>();
  const removed = new Set<string>();
  const stem = (p: string) => p.replace(/\.(?:csv|md|markdown|xlsx)$/i, "");
  const notion = (s: string) =>
    s.match(/([0-9a-f]{32})(?=\.|$|\?|#)/i)?.[1]?.toLowerCase();
  const notionIds = new Map<string, Resource | null>();
  for (const item of items) {
    if (item.kind === "folder") continue;
    const key = notion(base(item.importPath!));
    if (key) notionIds.set(key, notionIds.has(key) ? null : item);
  }
  function resolve(path: string, value: string) {
    const href = value.replace(/^.*?\(([^()]+)\)$/, "$1");
    const key = notion(href);
    if (key && notionIds.has(key)) return notionIds.get(key);
    try {
      return files.get(
        normalize(
          (directory(path) ? directory(path) + "/" : "") +
            decodeURIComponent(href.split("#")[0]),
        ),
      );
    } catch {
      return;
    }
  }
  const attached = new Set<string>();
  for (const t of tables) {
    const path = t.importPath!,
      fields = t.fields!;
    const details =
      fields.at(-1)?.title === "Record details" ? fields.at(-1) : undefined;
    const owners = notes.filter(
      (n) =>
        directory(n.importPath!) === stem(path) ||
        directory(n.importPath!) === label(stem(path)),
    );
    const counts = new Map<string, number>();
    for (const row of t.rows) {
      const key = row.cells[fields[0].id]?.trim();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const row of t.rows) {
      const key = row.cells[fields[0].id]?.trim();
      if (key && counts.get(key) === 1)
        row.id = "row-" + digest(key).slice(0, 24);
      const link = details && row.cells[details.id];
      const matches = link
        ? [resolve(path, link)]
        : owners.filter((n) => n.title === key);
      if (!matches.length) continue;
      const note = matches[0];
      if (
        matches.length !== 1 ||
        (!link && counts.get(key) !== 1) ||
        note?.kind !== "note" ||
        attached.has(note.id) ||
        files.get(stem(note.importPath!))?.kind === "folder"
      ) {
        warnings.push(path + " → " + (link || key));
        continue;
      }
      attached.add(note.id);
      const old = note.id;
      note.id = detailId(t.id, row.id);
      paths[note.id] = note.importPath!;
      note.detailOf = { table: t.id, row: row.id };
      note.parent = null;
      records.set(old, note.detailOf);
      attached.add(note.id);
      if (link) row.cells[details!.id] = "";
    }
    if (
      details &&
      fields.length > 1 &&
      t.rows.every((row) => !row.cells[details.id])
    ) {
      fields.pop();
      for (const row of t.rows) delete row.cells[details.id];
    }
  }
  for (const n of notes) {
    if (n.detailOf) continue;
    const folder = files.get(stem(n.importPath!));
    if (folder?.kind === "folder" && !aliases.has(folder.id)) {
      n.parent = folder.parent;
      aliases.set(folder.id, n.id);
      removed.add(folder.id);
    }
  }
  for (const t of tables) {
    for (const f of t.fields ?? []) {
      if (f.type !== "text" && f.type !== "url") continue;
      const values = t.rows.map((r) => r.cells[f.id] || "");
      if (!values.some((v) => /\.(md|markdown)\b|notion\.so\//i.test(v)))
        continue;
      const refs = values.map((v) =>
        v ? v.split(/; |, /).map((s) => resolve(t.importPath!, s.trim())) : [],
      );
      const targets = refs.flat();
      const first = targets[0];
      if (
        first?.detailOf &&
        targets.every((n) => n?.detailOf?.table === first.detailOf!.table)
      ) {
        f.type = "relation";
        f.targetTable = first.detailOf.table;
        refs.forEach((list, i) => {
          t.rows[i].cells[f.id] = list.length
            ? cellWire(
                f,
                JSON.stringify([...new Set(list.map((r) => r!.detailOf!.row))]),
              )
            : "";
        });
      } else if (
        targets.every((n) => n?.kind === "note" && !n.detailOf) &&
        refs.every((list) => list.length <= 1)
      ) {
        f.type = "note";
        refs.forEach((list, i) => {
          t.rows[i].cells[f.id] = list[0]?.id ?? "";
        });
      } else warnings.push(t.importPath + " → " + f.title);
    }
  }
  for (const n of notes)
    for (const block of n.doc.content ?? []) {
      const a = block.attrs;
      if (!a?.target) continue;
      const id = String(a.target),
        record = records.get(id);
      if (record) {
        a.target = record.table;
        a.record = record.row;
      } else if (aliases.has(id)) a.target = aliases.get(id);
    }
  for (const r of items)
    if (r.parent && aliases.has(r.parent)) r.parent = aliases.get(r.parent)!;
  for (const r of items)
    if (
      r.kind === "folder" &&
      !items.some((item) => item.parent === r.id) &&
      notes.some((n) => n.detailOf && directory(n.importPath!) === r.importPath)
    )
      removed.add(r.id);
  const sorted: Resource[] = [],
    byId = new Map(items.map((r) => [r.id, r])),
    seen = new Set<string>();
  function add(r: Resource) {
    if (seen.has(r.id) || removed.has(r.id)) return;
    seen.add(r.id);
    const parent = byId.get(r.detailOf?.table ?? r.parent ?? "");
    if (parent) add(parent);
    sorted.push(r);
  }
  items.forEach(add);
  items.splice(0, items.length, ...sorted);
}

export async function parseSources(
  input: Source[],
  parent: string | null,
): Promise<Plan> {
  const files = new Map<string, Uint8Array>(),
    assets = new Map<string, Media>(),
    warnings: string[] = [],
    paths: Record<string, string> = {};
  const folders = new Set<string>();
  let expanded = 0,
    count = 0;
  function add(path: string, data: Uint8Array) {
    path = normalize(path);
    if (files.has(path) || files.size >= 3000 || data.length > 20 * 1024 * 1024)
      throw Error("size");
    files.set(path, data);
  }
  if (!input.some((f) => /\.(zip|xlsx|md|markdown)$/i.test(f.path)))
    throw Error("format");
  if (input.reduce((a, b) => a + b.bytes.length, 0) > limit)
    throw Error("size");
  for (const { path, bytes } of input) {
    if (/\.zip$/i.test(path)) {
      const parts = unzipSync(bytes, {
        filter: (f) => {
          if (f.name.endsWith("/")) {
            if (!f.name.startsWith("__MACOSX/") && ++count <= 5000)
              folders.add(normalize(f.name));
            return false;
          }
          normalize(f.name);
          if (
            ++count > 5000 ||
            (expanded += f.originalSize) > limit ||
            f.originalSize > 20 * 1024 * 1024
          )
            throw Error("size");
          return !f.name.startsWith("__MACOSX/");
        },
      });
      for (const [p, data] of Object.entries(parts)) add(p, data);
    } else add(path, bytes);
  }
  const hashes = new Map(
    [...files].map(([path, data]) => [path, digest(base64(data))]),
  );
  const batch = digest([parent, [...hashes.entries()].sort()]);
  const items: Resource[] = [],
    ids = new Map<string, string>();
  const make = (
    path: string,
    title: string,
    kind: Resource["kind"],
    hash: string,
  ) => {
    if (ids.has(path)) throw Error("duplicate");

    const id = "imp-" + digest([parent, path, kind, hash]);
    const dir = directory(path);
    if (dir && !ids.has(dir))
      items.push({
        ...make(dir, label(base(dir)), "folder", "folder"),
        kind: "folder",
      });
    ids.set(path, id);
    paths[id] = path;
    return {
      id,
      title,
      parent: dir ? ids.get(dir)! : parent,
      revision: 0,
      importBatch: batch,
      importPath: path,
      order: items.length,
    };
  };
  for (const folder of [...folders].sort())
    if (!ids.has(folder))
      items.push({
        ...make(folder, label(base(folder)), "folder", "folder"),
        kind: "folder",
      });
  function media(key: string) {
    const bytes = files.get(key)!;
    const id = hashes.get(key)!;
    const type =
      (
        {
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          gif: "image/gif",
          webp: "image/webp",
          pdf: "application/pdf",
        } as Record<string, string>
      )[key.split(".").pop()!.toLowerCase()] || "application/octet-stream";
    if (!assets.has(id))
      assets.set(id, { id, data: base64(bytes), name: base(key), type });
    return id;
  }
  const pending: { path: string; doc: Block }[] = [];
  let cells = 0;
  function sheet(path: string, title: string, rows: string[][]) {
    const head = rows.shift();
    if (!head?.length) {
      warnings.push(path);
      return;
    }
    if (
      head.length > 200 ||
      rows.some((r) => r.length > head.length) ||
      (cells += head.length * rows.length) > 250000
    )
      throw Error("size");
    const fields = head.map((h, i) =>
      inferField(
        h.trim() || "Column " + (i + 1),
        rows.map((r) => r[i] ?? ""),
        "c" + i,
      ),
    );
    for (const [i, field] of fields.entries()) {
      const links = rows.map((row) =>
        (row[i] || "").split(/; |, /).filter(Boolean),
      );
      if (!links.some((list) => list.length)) continue;
      try {
        const targets = links.map((list) =>
          list.map((link) =>
            normalize(
              (directory(path) ? directory(path) + "/" : "") +
                decodeURIComponent(link),
            ),
          ),
        );
        if (
          !targets.every((list) =>
            list.every(
              (key) =>
                files.has(key) && !/\.(md|markdown|csv|xlsx)$/i.test(key),
            ),
          )
        )
          continue;
        field.type = "attachment";
        targets.forEach((list, j) => {
          rows[j][i] = list.length
            ? cellWire(
                field,
                JSON.stringify(list.flatMap((key) => [media(key), base(key)])),
              )
            : "";
        });
      } catch {
        continue;
      }
    }
    const meta = make(path, title, "table", digest([head, rows]));
    items.push({
      ...meta,
      kind: "table",
      fields,
      rows: rows.map((row, i) => ({
        id: "r" + i,
        cells: Object.fromEntries(fields.map((f, j) => [f.id, row[j] ?? ""])),
      })),
    });
  }
  for (const [path, data] of files) {
    const title = label(base(path));
    if (/\.xlsx$/i.test(path)) {
      const sheets = await readExcel(data, (n) => {
        if (++count > 5000 || (expanded += n) > limit) throw Error("size");
      });
      for (const ws of sheets) {
        if (ws.formula) warnings.push(path + " / " + ws.name + " · ƒ → value");
        sheet(
          sheets.length === 1
            ? path
            : path.replace(/\.xlsx$/i, "") + "/" + ws.name,
          sheets.length === 1 ? base(path).slice(0, -5) : ws.name,
          ws.rows,
        );
      }
    } else if (/\.csv$/i.test(path)) {
      const parsed = Papa.parse<string[]>(text(data), {
        delimiter: ",",
        skipEmptyLines: "greedy",
      });
      if (parsed.errors.length) throw Error("csv");
      sheet(path, title, parsed.data);
    } else if (/\.md$|\.markdown$/i.test(path)) {
      const doc: Block = { type: "doc", content: [] };
      items.push({
        ...make(path, title, "note", hashes.get(path)!),
        kind: "note",
        doc,
      });
      pending.push({ path, doc });
    }
  }
  if (!items.length) throw Error("empty");
  for (const { path, doc } of pending) {
    const embeds: Block[] = [];
    function reference(href: string, title: string) {
      if (/^https?:\/\/(?:[\w.-]+\.)?notion\.so\//i.test(href)) {
        const id = href
          .replaceAll("-", "")
          .match(/[a-f0-9]{32}(?=[?#]|$)/i)?.[0];
        const matches = id
          ? items.filter(
              (n) => n.kind !== "folder" && base(n.importPath!).includes(id),
            )
          : [];
        if (matches.length === 1)
          embeds.push({
            type: "resourceEmbed",
            attrs: { target: matches[0].id, title },
          });
        return;
      }
      if (/^[a-z]+:|^#/i.test(href)) return;
      let key: string;
      try {
        key = normalize(
          (directory(path) ? directory(path) + "/" : "") +
            decodeURIComponent(href.split("#")[0]),
        );
      } catch {
        warnings.push(path + " → " + href);
        return;
      }
      const target = ids.get(key);
      const bytes = files.get(key);
      if (target) {
        embeds.push({ type: "resourceEmbed", attrs: { target, title } });
        return;
      }
      if (!bytes) {
        warnings.push(path + " → " + href);
        return;
      }
      const id = media(key);
      embeds.push({
        type: "resourceEmbed",
        attrs: { asset: id, title: title || base(key) },
      });
    }
    doc.content = markdownBlocks(text(files.get(path)!), reference, embeds);
  }
  if (items.length > 2000) throw Error("size");
  linkSources(items, warnings, paths);
  const references: Record<string, string[]> = {};
  for (const item of items) {
    const keys = new Set<string>();
    if (item.kind === "note") {
      for (const node of item.doc.content ?? [])
        if (node.attrs?.asset) keys.add(String(node.attrs.asset));
    } else if (item.kind === "table") {
      for (const f of item.fields ?? [])
        if (f.type === "attachment")
          for (const row of item.rows) {
            const value = row.cells[f.id];
            if (!value) continue;
            const data = JSON.parse(value);
            keys.add(data.assetId);
            for (let i = 0; i < (data.extra?.length ?? 0); i += 2)
              keys.add(data.extra[i]);
          }
    }
    if (keys.size) references[item.id] = [...keys];
  }
  return clean({
    items,
    references,
    assets: [...assets.values()],
    warnings,
    paths,
    batch,
  });
}

export function markdownBlocks(
  source: string,
  reference?: (href: string, title: string) => void,
  embeds: Block[] = [],
): Block[] {
  function inline(tokens: Token[], marks: Block["marks"] = []): Block[] {
    return tokens.flatMap((t): Block[] => {
      if (t.type === "br") return [{ type: "hardBreak" }];
      if (t.type === "link" || t.type === "image") {
        const size = embeds.length;
        reference?.(t.href, t.text);
        if (size !== embeds.length) return [];
      }
      const mark =
        t.type === "strong"
          ? "bold"
          : t.type === "em"
            ? "italic"
            : t.type === "del"
              ? "strike"
              : t.type === "codespan"
                ? "code"
                : t.type === "link" && /^https?:\/\//i.test(t.href)
                  ? "link"
                  : "";
      const next = mark
        ? [
            ...marks,
            {
              type: mark,
              ...(mark === "link"
                ? { attrs: { href: (t as { href: string }).href } }
                : {}),
            },
          ]
        : marks;
      if ("tokens" in t && t.tokens) return inline(t.tokens, next);
      const value = "text" in t ? t.text : t.raw;
      return value ? [{ type: "text", text: value, marks: next }] : [];
    });
  }
  const para = (s: string): Block => ({
    type: "paragraph",
    content: s ? [{ type: "text", text: s }] : [],
  });

  function blocks(tokens: Token[]): Block[] {
    return tokens.flatMap((t): Block[] => {
      switch (t.type) {
        case "space":
          return [];
        case "heading":
          return [
            {
              type: "heading",
              attrs: { level: t.depth },
              content: inline((t as Tokens.Heading).tokens),
            },
          ];
        case "paragraph":
        case "text":
          return [{ type: "paragraph", content: inline(t.tokens ?? [t]) }];
        case "code":
          return [
            { ...para(t.text), type: "codeBlock", attrs: { language: t.lang } },
          ];
        case "list":
          return [
            {
              type: t.ordered ? "orderedList" : "bulletList",
              ...(t.ordered ? { attrs: { start: t.start } } : {}),
              content: t.items.map((it: Tokens.ListItem) => {
                const content = blocks(it.tokens);
                if (content[0]?.type !== "paragraph") content.unshift(para(""));
                return { type: "listItem", content };
              }),
            },
          ];
        case "blockquote":
          return [{ type: "blockquote", content: blocks((t as Tokens.Blockquote).tokens) }];
        case "hr":
          return [{ type: "horizontalRule" }];
        case "table":
          return [
            {
              type: "table",
              content: [t.header, ...t.rows].map((row) => ({
                type: "tableRow",
                content: row.map((cell: Tokens.TableCell) => ({
                  type: cell.header ? "tableHeader" : "tableCell",
                  content: [
                    { type: "paragraph", content: inline(cell.tokens) },
                  ],
                })),
              })),
            },
          ];
        default:
          return [para(t.raw)];
      }
    });
  }
  const content = marked
    .lexer(source)
    .flatMap((t) => [...blocks([t]), ...embeds.splice(0)]);
  if (!content.length) content.push(para(""));
  content.forEach((b, i) => (b.attrs = { ...b.attrs, block_id: "line-" + i }));
  return content;
}

export function scopeResources(all: Resource[], root: string | null) {
  const index = new Map(all.map((r) => [r.id, r]));
  return all.filter((r) => {
    if (r.detailOf) {
      const owner = index.get(r.detailOf.table);
      if (
        owner?.kind !== "table" ||
        !owner.rows.some((row) => row.id === r.detailOf!.row)
      )
        return false;
    }
    if (r.kind === "shortcut") return false;
    let match = !root,
      p: Resource | undefined = r;
    while (p) {
      if (p.deleted) return false;
      if (p.id === root) match = true;
      if (p.detailOf) {
        p = index.get(p.detailOf.table);
        continue;
      }
      if (!p.parent) break;
      p = index.get(p.parent);
      if (!p) return false;
    }
    return match;
  });
}
export async function portable(
  all: Resource[],
  root: string | null,
  format: "csv" | "xlsx",
  get: (id: string) => Promise<Media | undefined>,
  calculate: (
    table: Extract<Resource, { kind: "table" }>,
    items: Resource[],
  ) => import("./index").Row[],
) {
  const { zipSync, strToU8 } = await import("fflate");
  const { readSheet, initialFields } = await import("./cells");
  const files: Record<string, Uint8Array> = Object.create(null);
  const names = new Map<string, string>(),
    used = new Set<string>(),
    media = new Map<string, string>();
  const rows = scopeResources(all, root);
  const cleanName = (s: string) =>
    s
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .slice(0, 120)
      .replace(/[. ]+$/, "") || "Untitled";
  function unique(key: string, ext = "") {
    let name = key + ext,
      i = 1;
    while (used.has(name.toLowerCase())) name = key + " (" + ++i + ")" + ext;
    used.add(name.toLowerCase());
    return name;
  }
  const folder = unique("_assets");
  function name(r: Resource): string {
    if (names.has(r.id)) return names.get(r.id)!;
    if (r.detailOf) {
      const owner = rows.find((p) => p.id === r.detailOf!.table)!;
      const path = unique(
        name(owner) + "-records/" + cleanName(r.title || r.detailOf.row),
        ".md",
      );
      names.set(r.id, path);
      return path;
    }
    const parent = r.id !== root && rows.find((p) => p.id === r.parent);
    const path = unique(
      (parent ? name(parent) + "/" : "") + cleanName(r.title),
      r.kind === "folder" ? "" : r.kind === "note" ? ".md" : "." + format,
    );
    names.set(r.id, path);
    return path;
  }
  rows.forEach(name);
  let total = 0;
  function put(path: string, bytes: Uint8Array) {
    if ((total += bytes.length) > limit) throw Error("size");
    files[path] = bytes;
  }
  for (const r of rows) {
    const path = name(r);
    function relative(dest: string) {
      const parts = path.split("/").slice(0, -1),
        to = dest.split("/");
      while (parts.length && parts[0] === to[0]) {
        parts.shift();
        to.shift();
      }
      return (
        "../".repeat(parts.length) +
        to
          .map((p) =>
            encodeURIComponent(p).replaceAll("(", "%28").replaceAll(")", "%29"),
          )
          .join("/")
      );
    }
    async function asset(id: string) {
      if (!media.has(id)) {
        const f = await get(id);
        if (!f || digest(f.data) !== id) throw Error("asset");
        const dest = unique(folder + "/" + cleanName(f.name));
        media.set(id, dest);
        put(
          dest,
          Uint8Array.from(atob(f.data.replace(/^data:[^,]*,/, "")), (c) =>
            c.charCodeAt(0),
          ),
        );
      }
      return relative(media.get(id)!);
    }
    async function render(b: Block): Promise<string> {
      const a = b.attrs ?? {},
        children: string[] = [];
      for (const c of b.content ?? []) children.push(await render(c));
      const v = children.join("");
      switch (b.type) {
        case "columnGroup":
        case "columnCell":
        case "doc":
          return children.join("\n\n");
        case "text":
          return (b.marks ?? []).reduce(
            (s, m) =>
              m.type === "bold"
                ? "**" + s + "**"
                : m.type === "italic"
                  ? "*" + s + "*"
                  : m.type === "strike"
                    ? "~~" + s + "~~"
                    : m.type === "code"
                      ? "`" + s + "`"
                      : m.type === "link" &&
                          /^https?:/i.test(String(m.attrs?.href))
                        ? "[" + s + "](" + m.attrs!.href + ")"
                        : s,
            b.text ?? "",
          );
        case "heading":
          return (
            "#".repeat(Math.max(1, Math.min(6, Number(a.level) || 1))) + " " + v
          );
        case "codeBlock":
          return "```" + (a.language ?? "") + "\n" + v + "\n```";
        case "blockquote":
          return "> " + v.replaceAll("\n", "\n> ");
        case "bulletList":
        case "taskList":
        case "orderedList":
          return children
            .map((s, i) => (b.type === "orderedList" ? i + 1 + ". " : "- ") + s)
            .join("\n");
        case "taskItem":
          return (a.checked ? "[x] " : "[ ] ") + v;
        case "horizontalRule":
          return "---";
        case "hardBreak":
          return "  \n";
        case "resourceEmbed": {
          const dest = a.asset
            ? await asset(String(a.asset))
            : names.get(String(a.target));
          const title = String(a.title || dest || a.target || "").replaceAll(
            "]",
            "\\]",
          );
          return dest
            ? (a.asset && /\.(png|jpe?g|gif|webp)$/i.test(dest) ? "!" : "") +
                "[" +
                title +
                "](" +
                (a.asset ? dest : relative(dest)) +
                ")"
            : title;
        }
        case "noteWidget":
          return widgetText(a.widget);
        case "placeMap": {
          const { mapData, placeSummary } = await import("./maps");
          const map = mapData.parse(a);
          return (
            "## " +
            map.title +
            "\n\n" +
            map.places.map((p) => "- " + placeSummary(p)).join("\n")
          );
        }
        case "table":
          return children.join("\n");
        case "tableRow":
          return children.join(" | ");
        default:
          return v;
      }
    }
    if (r.kind === "folder") put(path + "/", new Uint8Array());
    if (r.kind === "note") put(path, strToU8(await render(r.doc)));
    if (r.kind === "table") {
      const table = readSheet(r),
        fields = table.fields ?? initialFields,
        matrix = [fields.map((f) => f.title)];
      const details = new Map(
        rows
          .filter((r) => r.detailOf?.table === table.id)
          .map((r) => [r.detailOf!.row, name(r)]),
      );
      if (details.size) matrix[0].push("Record details");
      const projected = calculate(table, rows);
      for (const [index, row] of table.rows.entries()) {
        const cells: string[] = [];
        for (const f of fields) {
          let value =
            (f.type === "attachment" ? row : projected[index]).cells[f.id] ??
            "";
          if (f.type === "note" && value)
            value = names.has(value) ? relative(names.get(value)!) : "";

          if (f.type === "attachment" && value) {
            const parts = JSON.parse(value) as string[],
              links: string[] = [];
            for (let i = 0; i < parts.length; i += 2)
              links.push(await asset(parts[i]));
            value = links.join("; ");
          }
          cells.push(value);
        }
        if (details.size)
          cells.push(details.has(row.id) ? relative(details.get(row.id)!) : "");
        matrix.push(cells);
      }
      if (format === "csv")
        put(
          path,
          strToU8("\ufeff" + Papa.unparse(matrix, { escapeFormulae: true })),
        );
      else {
        put(path, await writeExcel(matrix));
      }
    }
  }
  return zipSync(files, { level: 3 });
}

export async function writeExcel(matrix: string[][]) {
  const { default: write } =
    await import("write-excel-file/universal-single-thread");
  return new Uint8Array(
    await write(
      matrix.map((row) => row.map((value) => ({ value, type: String }))),
      { sheet: "Luma" },
    ).toArrayBuffer(),
  );
}

export async function readExcel(
  data: Uint8Array,
  check?: (size: number) => void,
) {
  let total = 0;
  unzipSync(data, {
    filter: (f) => {
      normalize(f.name);
      check?.(f.originalSize);
      if (
        f.originalSize > 20 * 1024 * 1024 ||
        (total += f.originalSize) > limit
      )
        throw Error("size");
      return false;
    },
  });
  const { default: read } =
    await import("read-excel-file/universal-single-thread");
  const sheets = await read(data, { detailed: true, trim: false });
  return sheets.map(({ sheet: name, cells }) => {
    let formula = false;
    const rows = cells.map((row) =>
      row.map((c) => {
        if (c?.formula) formula = true;
        const v = c?.value;
        return v instanceof Date
          ? v.toISOString().slice(0, 10)
          : String(v ?? "");
      }),
    );
    return { name, rows, formula };
  });
}
