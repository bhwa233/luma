import { views } from "./commands";
import { z } from "zod";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import {
  digest,
  readSheet,
  selectRows,
  initialFields,
  type Resource,
  type Block,
  type NoteResource,
  type SheetResource,
} from "@luma/contracts";
import { livePage, applyLive, liveMutation } from "./live-table";

const key = z.string().min(1).max(160);
const target = z.strictObject({
  slug: z.string().uuid(),
  version: z.number().int().positive(),
});
export const linkOptions = z.strictObject({
  name: z.string().trim().max(64),
  mode: z.enum(["read", "edit", "full"]),
  snapshot: z.boolean(),
  view: key.optional(),
  expires: z.number().int().positive().nullable(),
  password: z.string().min(6).max(128).nullable().optional(),
});
export const linkChanges = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("create"), options: linkOptions }),
  z.strictObject({ op: z.literal("update"), target, options: linkOptions }),
  z.strictObject({
    op: z.enum(["pause", "resume", "rotate", "revoke"]),
    target,
  }),
]);
export const bulkLinks = z.array(target).min(1).max(100);
type Options = Omit<z.infer<typeof linkOptions>, "password">;
type Link = Options & {
  slug: string;
  id: string;
  version: number;
  paused: boolean;
  created: number;
  visits: number;
  last: number;
  hash?: string;
  scope?: string;
  log?: number[];
};
type Data = Extract<Resource, { kind: "note" | "table" }>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("分享链接不可用或版本已变化");
}
function scope(t: SheetResource, l: Link, creating = false) {
  if (!l.view) return t;
  const v = views(t).find((v) => v.id === l.view);
  check(
    v &&
      (!v.layout || v.layout === "grid") &&
      (l.mode === "read" || (l.mode === "edit" && !v.readOnly)),
  );
  const fields = t.fields ?? initialFields;
  const supported = new Set(
    livePage(
      { ...t, rows: [], views: [] },
      { mode: "read", api: "off" },
    ).fields.map((f) => f.id),
  );
  check(
    (!v.filter || fields.every((f) => supported.has(f.id))) &&
      v.conditions?.some((c) => !supported.has(c.field)) !== true,
  );
  const fingerprint = digest({ v, fields: fields.map((f) => [f.id, f.type]) });
  if (creating) l.scope = fingerprint;
  check(l.scope === fingerprint);
  const match = selectRows(
    readSheet(t).rows,
    fields,
    { ...v, tree: false },
    (row, id) =>
      fields.find((f) => f.id === id)?.type === "check"
        ? row.cells[id] === "1"
          ? "已勾选"
          : "未勾选"
        : (row.cells[id] ?? ""),
  );
  const byId = new Map(t.rows.map((r) => [r.id, r]));
  const rows = match.map((r) => byId.get(r.id)!);
  return {
    ...t,
    views: [],
    rows,
    fields: fields.filter(
      (f) =>
        !v.hidden?.includes(f.id) &&
        !v.columnGroups?.some((g) => g.collapsed && g.fields.includes(f.id)),
    ),
  };
}
function textBlocks(doc: Block) {
  const blocks: Block[] = [];
  function visit(b: Block) {
    if (
      ["paragraph", "heading", "codeBlock"].includes(b.type ?? "") &&
      (b.content ?? []).every(
        (c) => c.type === "text" || c.type === "hardBreak",
      )
    )
      blocks.push(b);
    else b.content?.forEach(visit);
  }
  visit(doc);
  return blocks;
}
const value = (b: Block) =>
  b.content?.map((c) => c.text ?? "\n").join("") ?? "";
function project(r: Data, l: Link, creating = false) {
  if (r.kind === "table") {
    const p = livePage(scope(r, l, creating), { mode: l.mode, api: "off" });
    check(p.fields.length);
    return p;
  }
  check(
    !l.view &&
      l.mode !== "full" &&
      !r.pageStyle?.board &&
      (l.mode === "read" || !r.pageStyle?.locked),
  );
  return {
    note: true,
    title: r.title,
    mode: l.mode,
    revision: r.revision,
    blocks: textBlocks(r.doc).map((b) => ({ type: b.type, text: value(b) })),
  };
}
// Preserve rich runs outside the changed span without exposing marks to visitors.
function replacePlainText(b: Block, text: string) {
  const old = Array.from(value(b)),
    next = Array.from(text);
  let start = 0,
    end = 0;
  while (start < old.length && old[start] === next[start]) start++;
  while (
    end < Math.min(old.length, next.length) - start &&
    old.at(-1 - end) === next.at(-1 - end)
  )
    end++;
  function slice(from: number, to: number) {
    const parts: Block[] = [];
    let at = 0;
    for (const node of b.content ?? []) {
      const chars = Array.from(node.text ?? "\n");
      const keep = chars
        .slice(Math.max(0, from - at), Math.max(0, to - at))
        .join("");
      if (keep)
        parts.push(node.type === "text" ? { ...node, text: keep } : node);
      at += chars.length;
    }
    return parts;
  }
  const input = next.slice(start, next.length - end).join("");
  b.content = [
    ...slice(0, start),
    ...(input ? [{ type: "text", text: input }] : []),
    ...slice(old.length - end, old.length),
  ];
}
function writeNote(r: NoteResource, input: unknown) {
  const data = z
    .strictObject({
      texts: z.array(z.string().max(30000)),
      append: z.string().max(30000),
    })
    .parse(input);
  const blocks = textBlocks(r.doc);
  check(blocks.length === data.texts.length);
  blocks.forEach((b, i) => {
    const text = data.texts[i];
    if (text !== value(b)) replacePlainText(b, text);
  });
  if (data.append.trim())
    (r.doc.content ??= []).push({
      type: "paragraph",
      attrs: { block_id: crypto.randomUUID() },
      content: [{ type: "text", text: data.append }],
    });
  r.revision++;
}
function writeTable(r: SheetResource, l: Link, input: unknown) {
  const { change } = liveMutation.parse(input);
  if (l.view) {
    const page = livePage(scope(r, l), { mode: l.mode, api: "off" });
    const ids = new Set(page.rows.map((x) => x.id)),
      fields = new Set(page.fields.map((x) => x.id));
    for (const op of change.op === "batch" ? change.changes : [change]) {
      check(op.op === "save" || op.op === "delete");
      if (op.row) check(ids.has(op.row));
      if (op.op === "save") {
        check(!op.beforeRecordId || ids.has(op.beforeRecordId));
        check(Object.keys(op.cells).every((k) => fields.has(k)));
      }
    }
  }
  applyLive(r, { mode: l.mode, api: "off" }, change);
}
export class ShareLinks {
  constructor(
    private sql: SqlStorage,
    private read: (id: string) => Data,
    private save: (r: Data, label: string) => void,
    private atomic: <T>(fn: () => T) => T,
  ) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS public_links(slug TEXT PRIMARY KEY,resource TEXT,meta TEXT,snapshot TEXT); CREATE INDEX IF NOT EXISTS links_resource ON public_links(resource); CREATE TABLE IF NOT EXISTS link_receipts(mid TEXT PRIMARY KEY,fingerprint TEXT,result TEXT);",
    );
  }
  private find(slug: string): Link {
    const row = this.sql
      .exec<{ meta: string }>(
        "SELECT meta FROM public_links WHERE slug=?",
        slug,
      )
      .toArray()[0];
    check(row);
    return JSON.parse(row.meta);
  }
  private update(l: Link) {
    this.sql.exec(
      "UPDATE public_links SET meta=? WHERE slug=?",
      JSON.stringify(l),
      l.slug,
    );
  }
  private once(mid: string, input: unknown, fn: () => object) {
    const fingerprint = digest(input);
    const old = this.sql
      .exec<{ fingerprint: string; result: string }>(
        "SELECT * FROM link_receipts WHERE mid=?",
        mid,
      )
      .toArray()[0];
    if (old) {
      check(old.fingerprint === fingerprint);
      return JSON.parse(old.result);
    }
    const out = fn();
    this.sql.exec(
      "INSERT INTO link_receipts VALUES(?,?,?)",
      mid,
      fingerprint,
      JSON.stringify(out),
    );
    return out;
  }
  list(id?: string) {
    const rows = id
      ? this.sql.exec<{ meta: string }>(
          "SELECT meta FROM public_links WHERE resource=?",
          id,
        )
      : this.sql.exec<{ meta: string }>("SELECT meta FROM public_links");
    const legacy = this.sql
      .exec<{ id: string; slug: string; settings: string }>(
        "SELECT id,slug,settings FROM directories WHERE settings IS NOT NULL AND settings!='' AND (? IS NULL OR id=?)",
        id ?? null,
        id ?? null,
      )
      .toArray()
      .map(({ id, slug, settings }) => ({
        id,
        slug,
        mode: JSON.parse(settings)?.live?.mode ?? "directory",
      }));
    return {
      legacy,
      links: rows.toArray().map((row) => {
        const { hash, scope, ...l } = JSON.parse(row.meta) as Link;
        return { ...l, protected: !!hash };
      }),
    };
  }
  revoke(targets: z.infer<typeof bulkLinks>, mid: string) {
    return this.atomic(() =>
      this.once("batch:" + mid, targets, () => {
        for (const t of targets) {
          check(this.find(t.slug).version === t.version);
          this.sql.exec("DELETE FROM public_links WHERE slug=?", t.slug);
        }
        return { ok: true };
      }),
    );
  }
  async change(
    id: string,
    expectedRevision: number,
    mutationId: string,
    c: z.infer<typeof linkChanges>,
  ) {
    const pw = "options" in c ? c.options.password : undefined;
    const hash = pw ? await hashPassword(pw) : undefined;
    return this.atomic(() =>
      this.once("owner:" + mutationId, { id, expectedRevision, c }, () => {
        const r = this.read(id);
        check(r.revision === expectedRevision);
        const old = c.op === "create" ? undefined : this.find(c.target.slug);
        if (c.op !== "create")
          check(old?.id === id && old.version === c.target.version);
        if (c.op === "revoke") {
          this.sql.exec("DELETE FROM public_links WHERE slug=?", c.target.slug);
          return { ok: true };
        }
        if (c.op === "rotate") {
          check(old);
          const slug = crypto.randomUUID();
          this.sql.exec(
            "UPDATE public_links SET slug=?,meta=? WHERE slug=?",
            slug,
            JSON.stringify({ ...old, slug, version: old.version + 1 }),
            old.slug,
          );
          return { slug };
        }
        if (c.op === "resume" || c.op === "pause") {
          check(old);
          this.update({
            ...old,
            paused: c.op === "pause",
            version: old.version + 1,
          });
          return { slug: old.slug };
        }
        check("options" in c);
        const { password, ...options } = c.options;
        check(!options.snapshot || options.mode === "read");
        check(!options.expires || options.expires > Date.now());
        const l: Link = {
          created: Date.now(),
          visits: 0,
          last: 0,
          paused: false,
          id,
          slug: crypto.randomUUID(),
          ...old,
          ...options,
          view: options.view,
          version: (old?.version ?? 0) + 1,
          hash: password === undefined ? old?.hash : hash,
        };
        if (old) {
          check(old.snapshot === l.snapshot && old.view === l.view);
          if (!l.snapshot) project(r, l);
          this.update(l);
        } else {
          const page = project(r, l, true);
          this.sql.exec(
            "INSERT INTO public_links VALUES(?,?,?,?)",
            l.slug,
            id,
            JSON.stringify(l),
            l.snapshot ? JSON.stringify(page) : null,
          );
        }
        return { slug: l.slug };
      }),
    );
  }
  async visit(slug: string, password: string, body: unknown, visit: boolean) {
    const prev = this.find(slug);
    check(!prev.paused && (!prev.expires || prev.expires > Date.now()));
    if (
      prev.hash &&
      (!password ||
        password.length > 128 ||
        !(await verifyPassword({ password, hash: prev.hash })))
    ) {
      check(!body);
      return { locked: true };
    }
    return this.atomic(() => {
      const l = this.find(slug);
      check(
        l.version === prev.version &&
          !l.paused &&
          (!l.expires || l.expires > Date.now()),
      );
      const r = this.read(l.id);
      if (body !== undefined) {
        project(r, l);
        check(
          !l.snapshot &&
            l.mode !== "read" &&
            !(r.kind === "note" && r.pageStyle?.locked),
        );
        const { mutationId, expectedRevision } = z
          .object({
            mutationId: z.string().uuid(),
            expectedRevision: z.number().int(),
          })
          .parse(body);
        return this.once(slug + ":" + mutationId, body, () => {
          check(expectedRevision === r.revision);
          const { nickname, ...edit } = z
            .object({ nickname: z.string().trim().max(30).optional() })
            .passthrough()
            .parse(body);
          if (r.kind === "table") writeTable(r, l, edit);
          else writeNote(r, edit.change);
          this.save(
            r,
            "访客编辑 · " + (nickname || "匿名访客") + " · " + l.slug.slice(-6),
          );
          return { revision: r.revision };
        });
      }
      if (visit) {
        l.visits++;
        l.last = Date.now();
        l.log = [l.last, ...(l.log ?? [])].slice(0, 20);
        this.update(l);
      }
      return l.snapshot
        ? JSON.parse(
            this.sql
              .exec<{ snapshot: string }>(
                "SELECT snapshot FROM public_links WHERE slug=?",
                slug,
              )
              .one().snapshot,
          )
        : project(r, l);
    });
  }
}
