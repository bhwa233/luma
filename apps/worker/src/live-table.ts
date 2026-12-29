import { z } from "zod";
import {
  initialFields,
  frozenColumns,
  cellText,
  cellWire,
  appendOptions,
  type Field,
  type SheetResource,
} from "@luma/contracts";
const name = z.string().trim().min(1).max(200);
export const liveConfig = z.strictObject({
  mode: z.enum(["read", "edit", "full"]),
  api: z.enum(["off", "records", "map", "csv"]),
  key: name.optional(),
  aliases: name.optional(),
  value: name.optional(),
});
export type LiveConfig = z.infer<typeof liveConfig>;
const types = z.enum([
  "text",
  "multi",
  "choice",
  "number",
  "date",
  "url",
  "check",
]);
const cells = z.record(name, z.string().max(12000));
const changeSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("save"),
    row: name.optional(),
    beforeRecordId: name.optional(),
    createId: z.string().uuid().optional(),
    cells,
  }),
  z.strictObject({ op: z.literal("delete"), row: name }),
  z.strictObject({
    op: z.literal("field"),
    id: name.optional(),
    createId: z.string().uuid().optional(),
    title: name,
    type: types,
  }),
  z.strictObject({
    op: z.literal("view"),
    id: name.optional(),
    createId: z.string().uuid().optional(),
    title: name,
    filter: z.string().max(200),
    sort: z.boolean(),
    order: z.array(name).optional(),
  }),
]);
export const liveMutation = z.strictObject({
  mutationId: z.string().uuid(),
  expectedRevision: z.number().int().nonnegative(),
  change: z.union([
    changeSchema,
    z.strictObject({
      op: z.literal("batch"),
      changes: z.array(changeSchema).min(1).max(500),
    }),
  ]),
});
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("invalid shared table");
}
function allowed(f: Field) {
  return !f.system && types.safeParse(f.type).success;
}
function options(f: Field, labels: string[]) {
  const next = appendOptions(f, labels);
  check(
    (next.options?.length ?? 0) <= 5000 &&
      labels.every((v) => v.length <= 200 && !/[,，\r\n]/.test(v)),
  );
  Object.assign(f, next);
}
export function flatten(
  table: SheetResource,
  label: string,
  alias: string,
  relation: string,
  aliasTitle: string,
  rows: { id: string; items: string[]; aliases: string[] }[],
  items: string[],
) {
  const fields = table.fields!;
  check(
    fields.length === 3 &&
      rows.length === table.rows.length &&
      fields.every((f) => [label, alias, relation].includes(f.id)),
  );
  const multi = (id: string, title: string, values: string[]) => {
    const f: Field = { id, title, type: "multi" };
    options(f, values);
    return f;
  };
  const a = multi(
      alias,
      aliasTitle,
      rows.flatMap((r) => r.aliases),
    ),
    v = multi(relation, fields.find((f) => f.id === relation)!.title, items);
  table.fields = [fields.find((f) => f.id === label)!, a, v];
  for (const [i, r] of table.rows.entries()) {
    check(r.id === rows[i].id);
    r.cells[alias] = cellWire(a, rows[i].aliases.join("，"));
    r.cells[relation] = cellWire(v, rows[i].items.join("，"));
  }
  for (const view of table.views ?? []) {
    view.hidden = view.hidden?.filter((k) => k !== alias);
    view.order = [label, alias, relation];
  }
  table.revision++;
}
function getFields(t: SheetResource) {
  return (t.fields ?? initialFields).filter(allowed);
}
function value(f: Field, s: string) {
  const v = cellText(f, s || "");
  if (f.type === "multi") return v ? v.split("，") : [];
  if (f.type === "number" && v && Number.isFinite(Number(v))) return Number(v);
  if (f.type === "check") return v === "true" || v === "1";
  return v;
}
function csv(s: unknown) {
  const text = Array.isArray(s) ? s.join("，") : String(s);
  return (
    '"' +
    (/^(\s*[=+@-]|[\t\r\n])/.test(text) ? "'" : "") +
    text.replaceAll('"', '""') +
    '"'
  );
}
export function exportLive(
  t: SheetResource,
  c: LiveConfig,
  q: Record<string, string> = {},
) {
  const fields = getFields(t);
  check(fields.length);
  const dict = new Map(fields.map((f) => [f.id, f]));
  if (c.api === "off") return null;
  if (c.api === "map") {
    const key = dict.get(c.key!),
      val = dict.get(c.value!),
      alias = c.aliases ? dict.get(c.aliases) : undefined;
    check(
      key?.type === "text" && val && (!c.aliases || alias?.type === "multi"),
    );
    const pairs = new Map<string, unknown>();
    for (const r of t.rows) {
      const names = [
        r.cells[key.id]?.trim(),
        ...(alias ? (value(alias, r.cells[alias.id]) as string[]) : []),
      ];
      const data = value(val, r.cells[val.id]);
      for (const n of names) {
        check(
          n &&
            !pairs.has(n) &&
            !["__proto__", "constructor", "prototype"].includes(n),
        );
        pairs.set(n, data);
      }
    }
    const wanted = (q.key ?? q.tag)?.split(",");
    const wantedValue = q.value ?? q.stock;
    const groups: { key: string; aliases: string[]; value: unknown }[] = [];
    const matches = t.rows.flatMap((r) => {
      const names = [
        r.cells[key.id].trim(),
        ...(alias ? (value(alias, r.cells[alias.id]) as string[]) : []),
      ];
      const v = pairs.get(names[0]);
      const values = (Array.isArray(v) ? v : [v]).map(String);
      if (
        (wanted && !names.some((n) => wanted.includes(n))) ||
        (wantedValue && !values.includes(wantedValue)) ||
        (q.q &&
          ![...names, ...values].some((n) =>
            n.toLowerCase().includes(q.q.toLowerCase()),
          ))
      )
        return [];
      if (q.format === "groups") {
        groups.push({ key: names[0], aliases: names.slice(1), value: v });
        return [];
      }
      return names.map((n) => [n, v]);
    });
    return q.format === "groups" ? groups : Object.fromEntries(matches);
  }
  check(new Set(fields.map((f) => f.title)).size === fields.length);
  const records = t.rows.map((r) => fields.map((f) => value(f, r.cells[f.id])));
  const headers = fields.map((f) => f.title);
  if (c.api === "csv")
    return [headers, ...records]
      .map((row) => row.map(csv).join(","))
      .join("\r\n");
  return records.map((row) =>
    Object.fromEntries(headers.map((n, i) => [n, row[i]])),
  );
}
export function livePage(t: SheetResource, c: LiveConfig) {
  const fields = getFields(t);
  const recordIds = new Set(t.rows.map((row) => row.id));
  return {
    live: true,
    title: t.title,
    revision: t.revision,
    mode: c.mode,
    primary: fields.some((f) => f.id === t.primary) ? t.primary : fields[0]?.id,
    keyField: c.api === "map" ? c.key : undefined,
    fields: fields.map(
      ({
        id,
        title,
        type,
        options,
        colors,
        optionIds,
        statusGroups,
        sparkline,
        checkDisplay,
        display,
        multiline,
        constraints,
      }) => ({
        sparkline: type === "text" ? sparkline : undefined,
        checkDisplay: type === "check" ? checkDisplay : undefined,
        display:
          type === "number" && display === "progress" ? display : undefined,
        multiline,
        constraints: constraints?.when ? undefined : constraints,
        id,
        title,
        type,
        options,
        colors,
        optionIds,
        statusGroups,
      }),
    ),
    views: t.views
      ?.filter((v) => !v.layout || v.layout === "grid")
      .map(
        ({
          id,
          title,
          filter,
          sort,
          order,
          locked,
          readOnly,
          frozen,
          rightFrozenColCount,
          height,
          autoRowHeight,
          rowHeights,
          columnGroups,
        }) => {
          const counts = frozenColumns(
            { frozen, rightFrozenColCount },
            fields.length,
          );
          return {
            height,
            autoRowHeight,
            rowHeights:
              rowHeights &&
              Object.fromEntries(
                Object.entries(rowHeights).filter(([key]) =>
                  recordIds.has(key),
                ),
              ),
            // Never leak group labels associated with non-public fields.
            columnGroups: columnGroups
              ?.filter((g) =>
                g.fields.every((key) => fields.some((f) => f.id === key)),
              )
              .map(({ title, fields, collapsed }) => ({
                title,
                fields,
                collapsed,
              })),
            frozen: counts.frozenColCount,
            rightFrozenColCount: counts.rightFrozenColCount,
            id,
            title,
            filter,
            sort,
            locked: locked || readOnly || undefined,
            order: order?.filter((key) => fields.some((f) => f.id === key)),
          };
        },
      ),
    rows: t.rows.map((r) => ({
      id: r.id,
      cells: Object.fromEntries(
        fields.map((f) => [
          f.id,
          f.type === "check"
            ? ["true", "1"].includes(r.cells[f.id])
              ? "1"
              : ""
            : cellText(f, r.cells[f.id] || ""),
        ]),
      ),
    })),
  };
}
export function applyLive(
  t: SheetResource,
  c: LiveConfig,
  change: z.infer<typeof liveMutation>["change"],
) {
  check(c.mode !== "read");
  for (const item of change.op === "batch" ? change.changes : [change])
    applyOne(t, c, item);
  exportLive(t, c);
  t.revision++;
}
function applyOne(
  t: SheetResource,
  c: LiveConfig,
  change: z.infer<typeof changeSchema>,
) {
  const fields = (t.fields ??= structuredClone(initialFields));
  switch (change.op) {
    case "save": {
      check(!change.beforeRecordId || !change.row);
      const row = change.row
        ? t.rows.find((r) => r.id === change.row)
        : {
            id: change.createId ?? crypto.randomUUID(),
            cells: {} as Record<string, string>,
          };
      check(row && Object.keys(change.cells).length);
      for (const [id, input] of Object.entries(change.cells)) {
        const f = fields.find((f) => f.id === id);
        check(
          f &&
            allowed(f) &&
            !["__proto__", "constructor", "prototype"].includes(id),
        );
        let s = input;
        if (f.type === "choice" || f.type === "multi") {
          const labels = [
            ...new Set(
              (f.type === "multi" ? s.split(/[，,]+/) : [s])
                .map((p) => p.trim())
                .filter(Boolean),
            ),
          ];
          options(f, labels);
          s = labels.join("，");
        }
        if (f.type === "number" && s)
          check(s.trim() && Number.isFinite(Number(s)));
        if (f.type === "date" && s)
          check(/^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)));
        if (f.type === "check") {
          check(["1", "true", "false", ""].includes(s));
          s = s === "1" || s === "true" ? "1" : "";
        }
        if (f.type === "url" && s) check(/^https?:\/\//i.test(s));
        row.cells[id] = cellWire(f, s);
      }
      if (!change.row) {
        check(t.rows.length < 5000 && !t.rows.some((r) => r.id === row.id));
        const index = change.beforeRecordId
          ? t.rows.findIndex((r) => r.id === change.beforeRecordId)
          : t.rows.length;
        check(index >= 0);
        t.rows.splice(index, 0, row);
      }
      break;
    }
    case "delete": {
      check(
        t.rows.some((r) => r.id === change.row) &&
          !t.rows.some((r) => r.parentId === change.row),
      );
      t.rows = t.rows.filter((r) => r.id !== change.row);
      break;
    }
    case "field": {
      check(
        c.mode === "full" &&
          !fields.some((f) => f.id !== change.id && f.title === change.title),
      );
      if (change.id) {
        const f = fields.find((f) => f.id === change.id);
        check(f && allowed(f) && f.type === change.type);
        f.title = change.title;
      } else {
        check(
          fields.length < 100 && !fields.some((f) => f.id === change.createId),
        );
        fields.push({
          id: change.createId ?? crypto.randomUUID(),
          title: change.title,
          type: change.type,
        });
      }
      break;
    }
    case "view": {
      check(c.mode === "full");
      const views = (t.views ??= [
        { id: "default", title: "默认视图", filter: "", sort: false },
      ]);
      const { title, filter, sort } = change;
      if (change.id) {
        const v = views.find((v) => v.id === change.id);
        check(
          v && (!v.layout || v.layout === "grid") && !v.locked && !v.readOnly,
        );
        if (change.order) {
          const exposed = new Set(getFields(t).map((f) => f.id));
          const order = change.order;
          check(
            order.length === exposed.size &&
              new Set(order).size === exposed.size &&
              order.every((id) => exposed.has(id)),
          );
          const keys = new Set(fields.map((f) => f.id));
          let i = 0;
          v.order = [...new Set([...(v.order ?? []), ...keys])]
            .filter((id) => keys.has(id))
            .map((id) => (exposed.has(id) ? order[i++] : id));
        }
        Object.assign(v, { title, filter, sort });
      } else {
        check(!change.order && views.length < 100);
        views.push({
          id: change.createId ?? crypto.randomUUID(),
          title,
          filter,
          sort,
        });
      }
      break;
    }
  }
}
