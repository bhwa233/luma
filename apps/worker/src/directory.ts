import {
  applyLive,
  exportLive,
  liveMutation,
  livePage,
  flatten,
  type LiveConfig,
} from "./live-table";
import type { Command } from "./operations";
export type DirectoryCommand = Extract<
  Command,
  {
    action:
      | "live_table_status"
      | "set_live_table"
      | "flatten_directory"
      | "import_directory"
      | "set_directory"
      | "directory_status"
      | "review_directory";
  }
>;
import {
  cellWire,
  readSheet,
  digest,
  type SheetResource,
  type Field,
} from "@luma/contracts";
import { z } from "zod";

const name = z.string().trim().min(1).max(200);
const uuid = z.string().uuid();
export const group = z.strictObject({
  label: name,
  aliases: z.array(name).max(100),
  items: z.array(name).max(1000),
});
export const config = z.strictObject({
  label: name,
  relation: name,
  aliases: name.optional(),
  mode: z.enum(["read", "comment", "suggest", "edit"]),
  expires: z.number().int().positive().optional(),
});
type Settings = z.infer<typeof config> & { target: string; primary: string };
export const decision = z.enum(["approve", "reject", "undo", "resolve"]);
const edit = z.strictObject({
  mutationId: uuid,
  actor: z.string().trim().min(1).max(40),
  row: name,
  items: z.array(name).max(50),
  scope: z.enum(["relation", "label", "stock"]).default("relation"),
  kind: z.enum(["add", "remove", "note", "create"]),
  text: z.string().trim().max(1000).default(""),
  url: z
    .string()
    .url()
    .regex(/^https?:\/\//i)
    .max(1000)
    .optional(),
});
type Event = z.infer<typeof edit> & {
  label: string;
  state: string;
  time: number;
  original?: string[];
  after?: string[];
  decisionTime?: number;
};
type Link = {
  id: string;
  slug: string;
  reader: string;
  settings: string;
  version: number;
};
function check(value: unknown): asserts value {
  if (!value) throw Error("invalid directory");
}
function verify(keys: string[]) {
  check(
    new Set(keys).size === keys.length &&
      keys.every(
        (k) =>
          k &&
          k === k.trim() &&
          !["__proto__", "constructor", "prototype"].includes(k),
      ),
  );
}
export function makeDirectory(input: {
  title: string;
  library: string;
  groups: z.infer<typeof group>[];
  mutationId: string;
}) {
  check(input.groups.reduce((n, g) => n + g.items.length, 0) <= 20000);
  const keys = input.groups.flatMap((g) => [g.label, ...g.aliases]);
  verify(keys);
  const items = [...new Set(input.groups.flatMap((g) => g.items))];
  verify(items);
  check(
    items.length <= 5000 &&
      input.groups.every((g) => g.aliases.every((a) => !/[\n\r]/.test(a))),
  );
  const ids = new Map(items.map((s) => [s, crypto.randomUUID()]));
  const base = { kind: "table", parent: null, revision: 0 } as const;
  const library: SheetResource = {
    ...base,
    id: "library-" + input.mutationId,
    title: input.library,
    primary: "stock",
    fields: [{ id: "stock", type: "text", title: "股票" }],
    rows: items.map((stock) => ({ id: ids.get(stock)!, cells: { stock } })),
  };
  const relation: Field = {
    id: "stocks",
    type: "relation",
    targetTable: library.id,
    title: "股票",
  };
  const table: SheetResource = {
    ...base,
    id: "groups-" + input.mutationId,
    title: input.title,
    primary: "label",
    fields: [
      { id: "label", type: "text", title: "标签" },
      relation,
      { id: "aliases", type: "text", title: "别名", multiline: true },
    ],
    views: [
      {
        id: "default",
        title: "题材",
        filter: "",
        sort: false,
        hidden: ["aliases"],
        height: 72,
        widths: { label: 180, stocks: 760 },
      },
    ],
    rows: input.groups.map((g) => {
      verify(g.items);
      return {
        id: crypto.randomUUID(),
        cells: {
          label: g.label,
          aliases: g.aliases.join("\n"),
          stocks: cellWire(
            relation,
            JSON.stringify(g.items.map((s) => ids.get(s))),
          ),
        },
      };
    }),
  };
  return { table, library };
}
export class Directory {
  constructor(
    private sql: SqlStorage,
    private read: (id: string) => SheetResource,
    private save: (
      next: SheetResource,
      label: string,
      visitor: boolean,
    ) => void,
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS directories(id TEXT PRIMARY KEY,slug TEXT UNIQUE,reader TEXT UNIQUE,settings TEXT,version INTEGER);
 CREATE TABLE IF NOT EXISTS directory_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT,mid TEXT,body TEXT,UNIQUE(slug,mid));
 CREATE TABLE IF NOT EXISTS directory_receipts(mid TEXT PRIMARY KEY,hash TEXT,body TEXT);
 CREATE TABLE IF NOT EXISTS directory_hits(k TEXT PRIMARY KEY,n INTEGER,until INTEGER);`);
  }
  private once(key: string, input: unknown, run: () => object) {
    const hash = digest(input);
    const prior = this.sql
      .exec<{ hash: string; body: string }>(
        "SELECT hash,body FROM directory_receipts WHERE mid=?",
        key,
      )
      .toArray()[0];
    if (prior) {
      check(prior.hash === hash);
      return JSON.parse(prior.body);
    }
    const out = run();
    this.sql.exec(
      "INSERT INTO directory_receipts VALUES(?,?,?)",
      key,
      hash,
      JSON.stringify(out),
    );
    return out;
  }
  private source(table: SheetResource, c: z.infer<typeof config>) {
    const fields = table.fields ?? [];
    const plain = (id: string) =>
      fields.some((f) => f.id === id && f.type === "text" && !f.system);
    check(
      plain(c.label) &&
        (!c.aliases || (c.aliases !== c.label && plain(c.aliases))),
    );
    const field = fields.find((f) => f.id === c.relation);
    check(
      field?.type === "relation" &&
        field.targetTable &&
        field.targetTable !== table.id &&
        !field.single &&
        !field.inverse &&
        !field.candidateView,
    );
    const target = this.read(field.targetTable);
    const primary = target.fields?.find(
      (f) => f.id === (target.primary ?? target.fields?.[0]?.id),
    );
    check(primary?.type === "text" && !primary.system);
    const lookup = new Map(target.rows.map((r) => [r.id, r.cells[primary.id]]));
    const items = [...lookup.values()];
    verify(items);
    const rows = readSheet(table)
      .rows.filter(
        (r) =>
          r.cells[c.label] ||
          r.cells[c.relation] ||
          (c.aliases && r.cells[c.aliases]),
      )
      .map(({ id, cells }) => {
        const ids = z
          .array(z.string())
          .parse(JSON.parse(cells[field.id] || "[]"));
        const values = ids.map((k) => lookup.get(k)!);
        verify(values);
        return {
          id,
          label: cells[c.label],
          aliases: c.aliases
            ? (cells[c.aliases] || "")
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
          items: values,
        };
      });
    verify(rows.flatMap((r) => [r.label, ...r.aliases]));
    return {
      field,
      primary: primary.id,
      target: target.id,
      items,
      lookup,
      rows,
    };
  }
  private resolve(link: Link) {
    const c: Settings = JSON.parse(link.settings);
    check(!c.expires || c.expires > Date.now());
    const table = this.read(link.id);
    const data = this.source(table, c);
    check(data.target === c.target && data.primary === c.primary);
    return { table, c, ...data };
  }
  private history(slug: string) {
    return this.sql
      .exec<{ body: string }>(
        "SELECT body FROM directory_events WHERE slug=? ORDER BY seq DESC",
        slug,
      )
      .toArray()
      .map((r) => JSON.parse(r.body) as Event);
  }
  private apply(link: Link, event: Event, undo = false) {
    const { table, field, rows, lookup, target, primary } = this.resolve(link);
    const row = rows.find((r) => r.id === event.row);
    check(row && row.label === event.label);
    const ids = new Map([...lookup].map(([id, label]) => [label, id]));
    if (event.kind === "create" && !undo && !ids.has(event.items[0])) {
      const library = structuredClone(this.read(target));
      check(
        library.fields?.length === 1 &&
          library.id.startsWith("library-") &&
          library.rows.length < 5000,
      );
      const record = crypto.randomUUID();
      library.rows.push({ id: record, cells: { [primary]: event.items[0] } });
      library.revision++;
      this.save(library, "审核新增股票", false);
      ids.set(event.items[0], record);
    }
    check(event.items.every((s) => ids.has(s)));
    let values: string[];
    if (undo) {
      check(
        event.original &&
          JSON.stringify(row.items) === JSON.stringify(event.after),
      );
      values = event.original;
    } else {
      check(
        event.items.every(
          (s) => row.items.includes(s) === (event.kind === "remove"),
        ),
      );
      values =
        event.kind === "remove"
          ? row.items.filter((s) => !event.items.includes(s))
          : [...row.items, ...event.items];
      event.original = row.items;
      event.after = values;
    }
    check(values.every((s) => ids.has(s)));
    const next = structuredClone(table);
    next.rows.find((r) => r.id === event.row)!.cells[field.id] = cellWire(
      field,
      JSON.stringify(values.map((s) => ids.get(s))),
    );
    next.revision++;
    this.save(
      next,
      undo
        ? "撤销关联修改"
        : event.kind === "remove"
          ? "审核移除关联"
          : "协作添加关联",
      !undo && event.state === "applied",
    );
  }
  owner(cmd: DirectoryCommand) {
    if (cmd.action === "import_directory")
      return this.once("import:" + cmd.mutationId, cmd, () => {
        const { table, library } = makeDirectory(cmd);
        this.save(library, "创建股票库", false);
        this.save(table, "创建题材", false);
        return {
          id: table.id,
          library: library.id,
          revision: 0,
          rows: table.rows.length,
          items: library.rows.length,
        };
      });
    const table = this.read(cmd.id);
    const link = this.sql
      .exec<Link>("SELECT * FROM directories WHERE id=?", cmd.id)
      .toArray()[0];
    const current = link?.settings ? JSON.parse(link.settings) : undefined;
    if (cmd.action === "live_table_status")
      return {
        revision: table.revision,
        version: link?.version ?? 0,
        legacy: !!current && !current.live,
        ...(current?.live
          ? {
              config: current.live,
              slug: link.slug,
              reader: current.live.api === "off" ? undefined : link.reader,
            }
          : {}),
      };
    if (cmd.action === "set_live_table" || cmd.action === "flatten_directory") {
      return this.once("live:" + cmd.mutationId, cmd, () => {
        check(
          table.revision === cmd.expectedRevision &&
            (link?.version ?? 0) === cmd.version,
        );
        let config: LiveConfig | null;
        let rotate = false;
        if (cmd.action === "flatten_directory") {
          check(
            current &&
              !current.live &&
              current.aliases &&
              current.mode === "edit" &&
              !current.expires &&
              !this.history(link.slug).some((e) => e.state === "pending"),
          );
          const data = this.resolve(link);
          check(this.read(data.target).revision === cmd.libraryRevision);
          const { label, aliases, relation } = current;
          flatten(
            table,
            label,
            aliases,
            relation,
            cmd.aliasTitle,
            data.rows,
            data.items,
          );
          config = {
            mode: "edit",
            api: "map",
            key: label,
            aliases,
            value: relation,
          };
          this.save(table, "转换为单表", false);
        } else {
          check(!current || current.live);
          config = cmd.config;
          rotate = !!cmd.rotate;
        }
        if (config) exportLive(table, config);
        const slug =
          current && !rotate && config ? link.slug : crypto.randomUUID();
        const reader =
          current &&
          !rotate &&
          config &&
          config.api !== "off" &&
          current.live?.api !== "off"
            ? link.reader
            : crypto.randomUUID();
        const version = cmd.version + 1;
        this.sql.exec(
          "INSERT OR REPLACE INTO directories VALUES(?,?,?,?,?)",
          table.id,
          slug,
          reader,
          config ? JSON.stringify({ live: config }) : "",
          version,
        );
        return {
          version,
          revision: table.revision,
          ...(config
            ? { slug, reader: config.api === "off" ? undefined : reader }
            : {}),
        };
      });
    }
    check(!current?.live);
    if (cmd.action === "directory_status")
      return {
        revision: table.revision,
        version: link?.version ?? 0,
        ...(link?.settings
          ? {
              slug: link.slug,
              reader: link.reader,
              config: JSON.parse(link.settings),
              events: this.history(link.slug),
            }
          : {}),
      };
    return this.once("owner:" + cmd.mutationId, cmd, () => {
      check(
        cmd.expectedRevision === table.revision &&
          cmd.version === (link?.version ?? 0),
      );
      const version = cmd.version + 1;
      if (cmd.action === "set_directory") {
        const c = cmd.config;
        let settings = "";
        if (c) {
          const { target, primary } = this.source(table, c);
          check(!c.expires || c.expires > Date.now());
          settings = JSON.stringify({ ...c, target, primary });
        }
        if (cmd.keepLink) {
          const next = settings && JSON.parse(settings);
          check(
            current &&
              next &&
              next.label === current.label &&
              next.relation === current.relation &&
              next.primary === current.primary &&
              next.target === current.target,
          );
        }
        const slug = cmd.keepLink ? link.slug : crypto.randomUUID(),
          reader = cmd.keepLink ? link.reader : crypto.randomUUID();
        this.sql.exec(
          "INSERT OR REPLACE INTO directories VALUES(?,?,?,?,?)",
          table.id,
          slug,
          reader,
          settings,
          version,
        );
        return { version, ...(c ? { slug, reader } : {}) };
      }
      check(link?.settings && cmd.action === "review_directory");
      const e = this.history(link.slug).find((e) => e.mutationId === cmd.event);
      check(e);
      const action = cmd.decision;
      if (action === "resolve") {
        check(e.state === "note");
        e.state = "resolved";
      } else if (action === "undo") {
        check(e.state === "applied");
        this.apply(link, e, true);
        e.state = "undone";
      } else {
        check(e.state === "pending");
        if (action === "approve") this.apply(link, e);
        e.state = action === "approve" ? "applied" : "rejected";
      }
      e.decisionTime = Date.now();
      this.sql.exec(
        "UPDATE directory_events SET body=? WHERE slug=? AND mid=?",
        JSON.stringify(e),
        link.slug,
        e.mutationId,
      );
      this.sql.exec(
        "UPDATE directories SET version=? WHERE id=?",
        version,
        table.id,
      );
      return { version, state: e.state };
    });
  }
  public(input: {
    slug: string;
    ip: string;
    visitorPage?: boolean;
    body?: unknown;
    query: Record<string, string>;
  }) {
    const { slug, body, query } = input;
    const link = this.sql
      .exec<Link>(
        "SELECT * FROM directories WHERE slug=? OR reader=?",
        slug,
        slug,
      )
      .toArray()[0];
    check(link?.settings);
    if (input.visitorPage) check(slug === link.slug);
    const live: LiveConfig | undefined = JSON.parse(link.settings).live;
    if (live) {
      const t = this.read(link.id);
      if (slug === link.reader) {
        check(body === undefined && live.api !== "off");
        return exportLive(t, live, query);
      }
      if (body === undefined) return livePage(t, live);
      const data = liveMutation.parse(body);
      return this.once("table:" + slug + data.mutationId, data, () => {
        check(data.expectedRevision === t.revision);
        applyLive(t, live, data.change);
        this.save(t, "访客编辑表格 · " + data.change.op, true);
        return { revision: t.revision };
      });
    }
    const { table, c, rows, items } = this.resolve(link);
    const visitor = slug === link.slug;
    if (body !== undefined) {
      check(visitor && c.mode !== "read");
      const data = edit.parse(body);
      verify(data.items);
      return this.once(slug + data.mutationId, data, () => {
        const row = rows.find((r) => r.id === data.row);
        check(row);
        if (data.kind === "create")
          check(
            c.target.startsWith("library-") &&
              this.read(c.target).fields?.length === 1 &&
              data.items.length === 1 &&
              !items.includes(data.items[0]),
          );
        else check(data.items.every((s) => items.includes(s)));
        const note = data.kind === "note";
        check(note || (data.scope === "relation" && data.items.length > 0));
        check(
          note
            ? data.text &&
                (data.scope === "label"
                  ? data.items.length === 0
                  : data.items.length === 1 &&
                    row.items.includes(data.items[0]))
            : c.mode !== "comment" &&
                data.items.every(
                  (s) => row.items.includes(s) === (data.kind === "remove"),
                ),
        );
        check(
          this.sql
            .exec<{ n: number }>(
              "SELECT count(*) n FROM directory_events WHERE slug=?",
              slug,
            )
            .one().n < 5000,
        );
        const event: Event = {
          ...data,
          label: row.label,
          time: Date.now(),
          state: note
            ? "note"
            : data.kind === "add" && c.mode === "edit"
              ? "applied"
              : "pending",
        };
        if (event.state === "applied") this.apply(link, event);
        this.sql.exec(
          "INSERT INTO directory_events(slug,mid,body) VALUES(?,?,?)",
          slug,
          event.mutationId,
          JSON.stringify(event),
        );
        return { state: event.state };
      });
    }
    const tags = query.tag?.split(",");
    const matches = rows.filter(
      (r) =>
        (!tags || [r.label, ...r.aliases].some((t) => tags.includes(t))) &&
        (!query.stock || r.items.includes(query.stock)) &&
        (!query.q ||
          [r.label, ...r.aliases, ...r.items].some((s) =>
            s.toLowerCase().includes(query.q.toLowerCase()),
          )),
    );
    if (!visitor && query.format !== "rows")
      return Object.fromEntries(
        matches
          .flatMap((r) =>
            [r.label, ...r.aliases].map((label) => [label, r.items]),
          )
          .sort(([a], [b]) => String(a).localeCompare(String(b))),
      );
    if (!visitor) {
      const results = matches.map(({ id, ...r }) => r);
      const cursor = digest(results);
      return {
        revision: table.revision,
        cursor,
        unchanged: query.since === cursor,
        rows: query.since === cursor ? [] : results,
      };
    }
    const notes = this.history(slug)
      .filter(
        (e) =>
          e.state === "note" &&
          rows.some(
            (r) =>
              r.id === e.row &&
              r.label === e.label &&
              (e.scope === "label" || r.items.includes(e.items[0])),
          ),
      )
      .map(({ row, items, actor, text, url, time, scope }) => ({
        row,
        items,
        actor,
        text,
        url,
        time,
        scope,
      }));
    return {
      title: table.title,
      revision: table.revision,
      mode: c.mode,
      canPropose:
        c.target.startsWith("library-") &&
        this.read(c.target).fields?.length === 1,
      rows: matches,
      items: c.mode === "edit" || c.mode === "suggest" ? items : [],
      notes,
    };
  }
}
