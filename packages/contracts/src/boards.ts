import { linkageSchema } from "./linkage";
import { isStatus, groupAt, valueColors } from "./optionColors";
import { z } from "zod";
import type { Resource } from "./index";
import { readSheet, initialFields } from "./cells";
import { selectRows } from "./projection";
import { placeSchema, type Place } from "./maps";
const key = z.string().regex(/^[\w-]{1,160}$/);
const label = z.string().max(120);
export const roles = [
  "title",
  "date",
  "status",
  "group",
  "category",
  "value",
  "place",
] as const;
const source = z.strictObject({
  table: key,
  view: key.optional(),
  title: key.optional(),
  date: key.optional(),
  status: key.optional(),
  group: key.optional(),
  category: key.optional(),
  value: key.optional(),
  place: key.optional(),
  done: label.optional(),
  pending: label.optional(),
});
export const kinds = [
  "metric",
  "filter",
  "tasks",
  "calendar",
  "map",
  "list",
  "bar",
  "line",
  "pie",
  "rank",
  "pivot",
  "timeline",
  "links",
  "recent",
  "favorites",
  "inbox",
  "quick",
  "note",
  "text",
  "image",
  "web",
  "button",
] as const;
export const boardTile = z.strictObject({
  id: key,
  type: z.enum(kinds),
  title: label,
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(24),
  hidden: z.boolean().optional(),
  public: z.boolean().optional(),
  target: key.optional(),
  flow: key.optional(),
  block: key.optional(),
  body: z.string().max(4000).optional(),
  by: z.enum(["group", "category", "date", "status"]).optional(),
  method: z
    .enum([
      "count",
      "sum",
      "avg",
      "rate",
      "today",
      "late",
      "done",
      "notes",
      "groups",
      "categories",
      "month",
    ])
    .optional(),
  mobile: z.number().int().optional(),
});
export const boardSchema = z
  .strictObject({
    linkage: linkageSchema.optional(),
    tiles: z.array(boardTile).max(40),
    excluded: z.array(z.enum(roles)).max(7).optional(),
    sources: z.array(source).max(10),
    address: z.boolean().optional(),
    notes: z.boolean().optional(),
    navigation: z.boolean().optional(),
    download: z.boolean().optional(),
    details: z.boolean().optional(),
  })
  .refine(
    (b) =>
      new Set(b.tiles.map((x) => x.id)).size === b.tiles.length &&
      new Set(b.sources.map((x) => x.table)).size === b.sources.length,
  );
export type Board = z.infer<typeof boardSchema>;
export type Tile = z.infer<typeof boardTile>;
export type Source = z.infer<typeof source>;
export type BoardRow = {
  id: string;
  table: string;
  origin: string;
  title: string;
  date: string;
  status: string;
  group: string;
  category: string;
  value: string;
  done: boolean;
  canToggle?: boolean;
  point?: Place;
  statusKeys?: string[];
  tints?: Partial<Record<"status" | "group" | "category", string[]>>;
};
export function boardRows(board: Board, items: Resource[], guest = false) {
  const result: BoardRow[] = [];
  for (const [i, s] of board.sources.entries()) {
    const raw = items.find(
      (r) => r.id === s.table && !r.deleted && !r.detailOf,
    );
    if (raw?.kind !== "table") continue;
    const t = readSheet(raw),
      fs = t.fields ?? initialFields,
      v = t.views?.find((v) => v.id === s.view);
    if (s.view && !v) continue;
    const conditions = [
      ...(v?.conditions ?? []),
      ...(v?.extraConditions ?? []),
    ];
    // Fail closed when a saved filter requires a computed or linked value.
    if (
      conditions.some(
        (c) =>
          !fs.some(
            (f) =>
              f.id === c.field &&
              !f.system &&
              [
                "text",
                "number",
                "choice",
                "multi",
                "check",
                "date",
                "url",
                "location",
              ].includes(f.type),
          ),
      )
    )
      continue;
    const rows = v
      ? selectRows(t.rows, fs, guest ? { ...v, tree: false } : v, (r, k) => {
          const value = r.cells[k] ?? "",
            type = fs.find((f) => f.id === k)?.type;
          if (type === "check")
            return conditions.some(
              (c) =>
                c.field === k && ["Checked", "Unchecked"].includes(c.value),
            )
              ? value === "1"
                ? "Checked"
                : "Unchecked"
              : value === "1"
                ? "已勾选"
                : "未勾选";
          if (type === "location") {
            try {
              return placeSchema.parse(JSON.parse(value)).name;
            } catch {
              return "";
            }
          }
          return value;
        })
      : t.rows;
    const field = (k: (typeof roles)[number]) =>
      fs.find(
        (f) =>
          f.id === s[k] &&
          !f.system &&
          !v?.hidden?.includes(f.id) &&
          !v?.columnGroups?.some((g) => g.collapsed && g.fields.includes(f.id)),
      );
    for (const row of rows) {
      const val = (k: (typeof roles)[number]) => {
        const f = field(k);
        return f &&
          [
            "text",
            "date",
            "check",
            "choice",
            "multi",
            "number",
            "url",
          ].includes(f.type)
          ? (row.cells[f.id] ?? "")
          : "";
      };
      const loc = field("place");
      let point: Place | undefined;
      if (
        loc?.type === "location" &&
        (!guest || board.tiles.some((t) => t.type === "map"))
      ) {
        try {
          const p = placeSchema.parse(JSON.parse(row.cells[loc.id]));
          point = {
            id: guest ? String(result.length) : t.id + "-" + row.id,
            geometry: p.geometry,
            radius: p.radius,
            label: p.label,
            color: p.color,
            weight: p.weight,
            dashed: p.dashed,
            opacity: p.opacity,
            icon: p.icon,
            lat: p.lat,
            lng: p.lng,
            name:
              guest &&
              (board.excluded?.includes("title") ||
                (s.title && !field("title")))
                ? "#" + (result.length + 1)
                : val("title") || p.name,
            category:
              guest &&
              (board.excluded?.includes("category") ||
                (s.category && !field("category")))
                ? undefined
                : val("category") || p.category,
            address: !guest || board.address ? p.address : "",
            note: !guest || board.notes ? p.note : "",
          };
        } catch {}
      }
      const status = val("status"),
        check = field("status")?.type === "check";
      const statusKeys: string[] = [];
      const tints: NonNullable<BoardRow["tints"]> = {};
      for (const key of ["status", "group", "category"] as const) {
        const colors = valueColors(field(key), val(key));
        if (colors.length) tints[key] = colors;
        if (colors.length && isStatus(field(key))) statusKeys.push(key);
      }
      result.push({
        ...(!guest && s.status
          ? {
              canToggle:
                !v?.readOnly &&
                ["choice", "check"].includes(field("status")?.type ?? ""),
            }
          : {}),
        ...(statusKeys.length ? { statusKeys } : {}),
        ...(Object.keys(tints).length ? { tints } : {}),
        id: guest ? String(result.length) : row.id,
        table: guest ? String(i) : t.id,
        origin: guest ? "来源 " + (i + 1) : t.title,
        title: val("title") || point?.name || "",
        date: val("date").slice(0, 10),
        status: check ? (status === "1" ? "已完成" : "未完成") : status,
        group: val("group"),
        category: val("category"),
        value: val("value"),
        done: check
          ? status === "1"
          : !!status &&
            (!s.done && field("status")?.statusGroups
              ? groupAt(
                  field("status")!,
                  field("status")!.options?.indexOf(status) ?? -1,
                ) === "done"
              : status === (s.done || "已完成")),
        point,
      });
    }
  }
  return result;
}
export const shareable = (t: Tile) =>
  [
    "metric",
    "map",
    "filter",
    "list",
    "bar",
    "line",
    "pie",
    "pivot",
    "rank",
    "timeline",
    "calendar",
    "text",
  ].includes(t.type) && t.method !== "notes";
export function publicBoard(b: Board) {
  const visible = b.tiles.filter(
    (t) => !t.hidden && t.public !== false && shareable(t),
  );
  const ids = new Map(visible.map((t, i) => [t.id, String(i)]));
  const rules =
    b.linkage?.rules.flatMap((r) => {
      const source = ids.get(r.source),
        target = ids.get(r.target);
      return source && target && !r.sourceField
        ? [{ source, target, action: r.action, both: r.both, scroll: r.scroll }]
        : [];
    }) ?? [];
  const tiles = visible.map((t, i) => ({
    id: String(i),
    type: t.type,
    title: t.title,
    w: t.w,
    h: t.h,
    mobile: t.mobile,
    by: t.by,
    method: t.method,
    body: t.type === "text" ? t.body : undefined,
  }));
  return {
    tiles,
    ...(b.linkage
      ? {
          linkage: {
            mode:
              b.linkage.mode === "custom" && !rules.length
                ? ("off" as const)
                : b.linkage.mode,
            rules,
          },
        }
      : {}),
    excluded: b.excluded,
    sources: b.sources.map((source) => {
      const s = { ...source };
      for (const k of b.excluded ?? []) delete s[k];
      return s;
    }),
    notes: b.notes,
    address: b.address,
    navigation: b.navigation,
    download: b.download,
    details: b.details,
  };
}
