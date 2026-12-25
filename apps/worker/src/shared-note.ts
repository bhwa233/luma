import {
  compileLinks,
  type Linkage,
  type LinkSource,
  initialFields,
  mapData,
  mapPoints,
  placeSchema,
  publishPoints,
  readSheet,
  selectRows,
  viewSchema,
  type Block,
  type MapOptions,
  type PublicMap,
  type Resource,
  type SheetResource,
  type TableView,
} from "@luma/contracts";
import { calculate } from "@luma/formula";
import { canPublish, publicField } from "./public-page";

export type PublicGrid = {
  link?: import("@luma/contracts").LinkPort;
  title: string;
  columns: {
    title: string;
    type: string;
    status?: boolean;
    tags?: [string, string][];
  }[];
  rows: string[][];
  download: boolean;
};
export type NotePolicy = {
  download?: boolean;
  grants?: { key: string; options: MapOptions }[];
};
export type NoteEmbeds = {
  maps: [string, PublicMap][];
  grids: [string, PublicGrid][];
};

function project(
  raw: SheetResource,
  attrs: NonNullable<Block["attrs"]>,
  resources: () => Resource[],
) {
  const table = readSheet(raw);
  const base = table.views?.length
    ? table.views
    : [{ id: "default", title: "", filter: "", sort: false }];
  const saved = attrs.view ? base.find((v) => v.id === attrs.view) : base[0];
  if (!saved) return;
  const view: TableView = attrs.localView
    ? viewSchema.parse(attrs.localView)
    : saved;
  if (
    view.id !== saved.id ||
    ["form", "chart", "dashboard"].includes(view.layout ?? "")
  )
    return;
  const fields = table.fields ?? initialFields;
  const byId = new Map(fields.map((f) => [f.id, f]));
  const conditions = [
    ...(view.conditions ?? []),
    ...(view.extraConditions ?? []),
  ];
  if (
    conditions.some((c) => !byId.has(c.field)) ||
    (view.filter && !byId.has("status"))
  )
    return;
  const computed = fields.some((f) =>
    ["formula", "relation", "lookup", "attachment"].includes(f.type),
  )
    ? calculate(table, resources())
    : table.rows;
  // Tree views normally add unmatched ancestors for context. They must not be shared.
  const rows = selectRows(
    computed,
    fields,
    { ...view, tree: false },
    (row, id) => {
      const value = row.cells[id] ?? "";
      const field = byId.get(id);
      if (field?.type === "check") return value === "1" ? "已勾选" : "未勾选";
      if (field?.type === "location")
        return value ? placeSchema.parse(JSON.parse(value)).name : "";
      if (field?.type === "note")
        return resources().find((n) => n.id === value)?.title ?? "";
      return value;
    },
  );
  const hidden = new Set([
    ...(view.hidden ?? []),
    ...(view.columnGroups ?? []).flatMap((g) => (g.collapsed ? g.fields : [])),
  ]);
  const columns = [...new Set([...(view.order ?? []), ...byId.keys()])]
    .filter((k) => !hidden.has(k))
    .map((k) => byId.get(k))
    .filter(canPublish);
  return { table, view, rows, columns };
}

// Only directly embedded views are eligible. Never serialize a source row, field config or note reference.
export function noteEmbeds(
  doc: Block,
  policy: NotePolicy,
  lookup: (id: string) => Resource | undefined,
  resources: () => Resource[],
  linkage?: Linkage,
): NoteEmbeds {
  const sources: LinkSource[] = [];
  const result: NoteEmbeds = { maps: [], grids: [] };
  const overrides = new Map(policy.grants?.map((g) => [g.key, g.options]));
  function visit(b: Block) {
    const a = b.attrs;
    if (b.type !== "resourceEmbed" && b.type !== "placeMap") {
      b.content?.forEach(visit);
      return;
    }
    if (!a || typeof a.block_id !== "string") return;
    const key = a.block_id;
    const options = { ...overrides.get(key) };
    if (policy.download !== undefined) options.download = policy.download;
    try {
      if (b.type === "placeMap") {
        if (options.show === false) return;
        const m = mapData.parse(a);
        const published = publishPoints(
          m.title,
          m.places,
          { layers: m.layers, cluster: m.cluster ?? true },
          options,
        );
        result.maps.push([key, published]);
        sources.push({
          id: key,
          title: m.title,
          table: "place:" + key,
          kind: "map",
          fields: [
            ...(options.name === false
              ? []
              : [{ id: "name", title: "地点名称" }]),
            ...(options.address === false
              ? []
              : [{ id: "address", title: "地址" }]),
          ],
          rows: published.places.map((p) => ({
            id: p.id,
            cells: { name: p.name, address: p.address },
          })),
          numbers: published.places.map((_, i) => i + 1),
        });
        return;
      }
      if (a.asset || a.record || a.sourceBlock || typeof a.target !== "string")
        return;
      const raw = lookup(a.target);
      if (raw?.kind !== "table" || raw.deleted || raw.purged || raw.detailOf)
        return;
      const data = project(raw, a, resources);
      if (!data) return;
      const { view, table, rows, columns } = data;
      if (view.layout === "map") {
        if (options.show === false) return;
        const points = mapPoints(table, view, rows).filter(
          (p) => !view.map?.layers?.some((l) => l.hidden && l.id === p.layerId),
        );
        const data = publishPoints(view.title, points, view.map ?? {}, options);
        const byId = new Map(rows.map((r) => [r.id, r]));
        const selected = points
          .slice(0, data.places.length)
          .map((p) => byId.get(p.id)!);
        sources.push({
          id: key,
          table: table.id,
          kind: "map",
          title: view.title,
          fields: columns.filter((f) => view.map?.details?.includes(f.id)),
          rows: selected,
          numbers: selected.map((_, i) => i + 1),
        });
        result.maps.push([key, data]);
      } else if (columns.length) {
        sources.push({
          id: key,
          table: table.id,
          title: table.title,
          kind: "grid",
          fields: columns,
          rows,
        });
        result.grids.push([
          key,
          {
            title: table.title,
            download: policy.download === true,
            columns: columns.map((f) => {
              const column = { title: f.title, type: f.type };
              if (f.type !== "choice" && f.type !== "multi") return column;
              const safe = publicField(
                f,
                rows.map((r) => r.cells[f.id] ?? ""),
              );
              return {
                ...column,
                ...(safe.statusGroups ? { status: true } : {}),
                tags: safe.options?.map((label, i): [string, string] => [
                  label,
                  safe.colors![i],
                ]),
              };
            }),
            rows: rows.map((r) => columns.map((f) => r.cells[f.id] ?? "")),
          },
        ]);
      }
    } catch {
      // Invalid or stale embeds must not fall back to the unfiltered source.
      return;
    }
  }
  visit(doc);
  const links = compileLinks(sources, linkage);
  for (const [key, data] of [...result.maps, ...result.grids]) {
    const port = links.get(key);
    if (port) data.link = port;
  }
  return result;
}
