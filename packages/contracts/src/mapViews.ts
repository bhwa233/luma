import { geoLayers } from "./geography";
import { z } from "zod";
import { placeSchema, placeData, type Place, mapsIn, mapLimit } from "./maps";
import { type SheetResource } from "./records";
import { readSheet } from "./cells";
import { selectRows } from "./projection";
import type { Block, Field, Resource, TableView } from "./index";
const key = z.string().regex(/^[\w-]{1,160}$/);
export const mapStyle = z.strictObject({
  layers: geoLayers.optional(),
  name: key.optional(),
  category: key.optional(),
  details: z.array(key).max(20).optional(),
  cluster: z.boolean().optional(),
  icon: z.enum(["number", "dot", "star"]).optional(),
  center: z
    .tuple([
      z.number().min(-90).max(90),
      z.number().min(-180).max(180),
      z.number().int().min(1).max(19),
    ])
    .optional(),
});
export type MapStyle = z.infer<typeof mapStyle>;
export const displayOnMap = (f: Field) =>
  !f.system &&
  ["text", "choice", "multi", "date", "number", "check", "url"].includes(
    f.type,
  );
export function checkMap(view: TableView, fields: Field[]) {
  const style = mapStyle.parse(view.map ?? {});
  if (
    !fields.some((f) => f.id === view.layoutField && f.type === "location") ||
    (style.name && style.name === style.category) ||
    (style.name &&
      !fields.some((f) => f.id === style.name && f.type === "text")) ||
    (style.category &&
      !fields.some(
        (f) => f.id === style.category && ["text", "choice"].includes(f.type),
      )) ||
    style.details?.some(
      (id) => !fields.some((f) => f.id === id && displayOnMap(f)),
    )
  )
    throw Error("地图字段不可用");
}
export type MapPoint = Place & { number?: number; info?: [string, string][] };
export function mapPoints(
  table: SheetResource,
  v: TableView,
  rows = table.rows,
  allowed?: string[],
) {
  const fields = table.fields ?? [];
  checkMap(v, fields);
  const visible = (id: string) =>
    !v.hidden?.includes(id) &&
    !v.columnGroups?.some((g) => g.collapsed && g.fields.includes(id)) &&
    (!allowed || allowed.includes(id));
  const style = v.map ?? {};
  const details = fields.filter(
    (f) =>
      f.id !== style.name &&
      f.id !== style.category &&
      style.details?.includes(f.id) &&
      visible(f.id) &&
      displayOnMap(f),
  );
  const points: MapPoint[] = [];
  if (!visible(v.layoutField!)) return points;
  for (const row of rows) {
    const raw = row.cells[v.layoutField!];
    if (!raw) continue;
    let p: Place;
    try {
      p = placeSchema.parse(JSON.parse(raw));
    } catch {
      continue;
    }
    const name =
      style.name && visible(style.name) ? row.cells[style.name] : undefined;
    const category = style.category
      ? visible(style.category)
        ? row.cells[style.category]
        : ""
      : p.category;
    points.push({
      ...p,
      id: row.id,
      name:
        style.name && !visible(style.name)
          ? "#" + (points.length + 1)
          : name || p.name,
      category,
      info: details.flatMap((f) =>
        row.cells[f.id] ? [[f.title, row.cells[f.id]] as [string, string]] : [],
      ),
    });
  }
  return points;
}
export function queryMap(
  raw: SheetResource,
  id: string,
  compute?: (t: SheetResource) => SheetResource["rows"],
) {
  const table = readSheet(raw);
  const v = table.views?.find((v) => v.id === id && v.layout === "map");
  if (!v) throw Error("地图视图不可用");
  const fields = table.fields ?? [];
  const rows = selectRows(
    compute ? compute(table) : table.rows,
    fields,
    v,
    (r, k) => {
      const value = r.cells[k] ?? "";
      const field = fields.find((f) => f.id === k);
      if (field?.type === "check") return value === "1" ? "已勾选" : "未勾选";
      if (field?.type === "location" && value) {
        try {
          return placeSchema.parse(JSON.parse(value)).name;
        } catch {
          return "";
        }
      }
      return value;
    },
  );
  return { view: v, points: mapPoints(table, v, rows) };
}
export function convertMap(
  source: Extract<Resource, { kind: "note" }>,
  mapId: string,
  id: string,
) {
  const note = structuredClone(source);
  const map = mapsIn(note.doc).find((m) => m.block_id === mapId);
  if (!map || note.pageStyle?.locked) throw Error("地图不可用");
  const table: SheetResource = {
    kind: "table",
    id,
    parent: note.detailOf ? null : note.id,
    revision: 0,
    title: map.title,
    mapOrigin: { note: source.id, block: mapId },
    primary: "name",
    fields: [
      { id: "name", title: "名称", type: "text" },
      { id: "point", title: "地理位置", type: "location" },
      { id: "category", title: "分类", type: "text" },
    ],
    rows: map.places.map((p) => ({
      id: p.id,
      cells: {
        name: p.name,
        point: JSON.stringify(p),
        category: p.category ?? "",
      },
    })),
    views: [
      {
        id: "map",
        layout: "map",
        layoutField: "point",
        title: "地图",
        sort: false,
        filter: "",
        map: {
          name: "name",
          category: "category",
          layers: map.layers,
          cluster: map.cluster ?? true,
        },
      },
      { id: "default", layout: "grid", title: "表格", sort: false, filter: "" },
    ],
  };
  function replace(b: Block) {
    if (b.type === "placeMap" && b.attrs?.block_id === mapId) {
      b.type = "resourceEmbed";
      b.attrs = {
        block_id: mapId,
        target: id,
        view: "map",
        title: table.title,
      };
    } else b.content?.forEach(replace);
  }
  replace(note.doc);
  return { note, table };
}
export const importPlaces = z.array(placeData).min(1).max(mapLimit);
export function mergePlaces(
  before: Place[],
  input: z.infer<typeof importPlaces>,
  seed: string,
) {
  const next = before.slice();
  let skipped = 0;
  for (const [i, p] of input.entries()) {
    const name = p.name.trim().toLowerCase();
    if (
      next.some(
        (q) =>
          JSON.stringify(q.geometry) === JSON.stringify(p.geometry) &&
          q.radius === p.radius &&
          q.name.trim().toLowerCase() === name &&
          ((p.address && p.address === q.address) ||
            Math.hypot(
              p.lat - q.lat,
              (p.lng - q.lng) * Math.cos((q.lat * Math.PI) / 180),
            ) < 0.00018),
      )
    ) {
      skipped++;
      continue;
    }
    next.push({ ...p, id: seed + "-" + i });
  }
  if (next.length > mapLimit) throw Error("每张地图最多 1000 个地点");
  return { places: next, skipped };
}
export const mapOptions = z.strictObject({
  show: z.boolean().optional(),
  name: z.boolean().optional(),
  address: z.boolean().optional(),
  note: z.boolean().optional(),
  navigation: z.boolean().optional(),
  download: z.boolean().optional(),
});
export type MapOptions = z.infer<typeof mapOptions>;
export const mapChoices = z.record(key, mapOptions);
export type PublicMap = {
  link?: import("./linkage").LinkPort;
  title: string;
  places: MapPoint[];
  style: MapStyle;
  options: MapOptions;
};
export function publishPoints(
  title: string,
  places: MapPoint[],
  style: MapStyle,
  options: MapOptions,
): PublicMap {
  return {
    title,
    style: { cluster: style.cluster, icon: style.icon, center: style.center },
    options,
    places: places
      .filter((p) => !style.layers?.some((l) => l.hidden && l.id === p.layerId))
      .slice(0, mapLimit)
      .map((p, i) => ({
        geometry: p.geometry,
        radius: p.radius,
        label: p.label,
        weight: p.weight,
        dashed: p.dashed,
        opacity: p.opacity,
        icon: p.icon,
        color: p.color ?? style.layers?.find((l) => l.id === p.layerId)?.color,
        id: String(i + 1),
        lat: p.lat,
        lng: p.lng,
        category: p.category,
        name: options.name === false ? "#" + (i + 1) : p.name,
        address: options.address === false ? "" : p.address,
        note: options.note === false ? "" : p.note,
        info: p.info,
      })),
  };
}
