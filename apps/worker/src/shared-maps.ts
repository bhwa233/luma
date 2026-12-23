import { projection } from "./shared-board";
import {
  mapChoices,
  mapsIn,
  queryMap,
  publishPoints,
  type Resource,
  type Block,
  type MapOptions,
  type PublicMap,
  type TableView,
} from "@luma/contracts";
type Load = (id: string) => Promise<Resource | undefined>;
type Grant = {
  key: string;
  options: MapOptions;
  target?: string;
  view?: string;
  field?: string;
  columns?: string[];
};
type Policy = { liveMaps: 1; grants: Grant[] };
function links(doc: Block) {
  const result = new Map<string, { target: string; view: string }>();
  function visit(b: Block) {
    const a = b.attrs;
    if (
      b.type === "resourceEmbed" &&
      a &&
      !a.record &&
      !a.localView &&
      !a.sourceBlock &&
      typeof a.target === "string" &&
      typeof a.view === "string" &&
      typeof a.block_id === "string"
    )
      result.set(a.block_id, { target: a.target, view: a.view });
    b.content?.forEach(visit);
  }
  visit(doc);
  return result;
}
const columns = (v: TableView) =>
  [v.map?.name, v.map?.category, ...(v.map?.details ?? [])].filter(
    (k): k is string =>
      !!k &&
      !v.hidden?.includes(k) &&
      !v.columnGroups?.some((g) => g.collapsed && g.fields.includes(k)),
  );
export async function grantMaps(
  r: Resource,
  input: unknown,
  load: Load,
  viewId?: string,
  legacy = false,
) {
  if (!legacy && r.kind === "note" && r.pageStyle?.board) {
    const { signature } = await projection(r.pageStyle.board, load);
    return JSON.stringify({ liveBoard: signature });
  }
  const choices = mapChoices.parse(input ?? {});
  const grants: Grant[] = [];
  function add(key: string, t: Resource | undefined, id: string) {
    if (t?.kind !== "table" || t.detailOf) return;
    const v = t.views?.find((v) => v.id === id && v.layout === "map");
    if (v?.layoutField && !v.hidden?.includes(v.layoutField))
      grants.push({
        key,
        target: t.id,
        view: id,
        field: v.layoutField,
        columns: columns(v),
        options: choices[key] ?? {},
      });
  }
  if (r.kind === "note") {
    for (const m of mapsIn(r.doc))
      grants.push({ key: m.block_id, options: choices[m.block_id] ?? {} });
    for (const [key, ref] of links(r.doc)) {
      if (!legacy && !Object.hasOwn(choices, key)) continue;
      const t = await load(ref.target);
      if (legacy) {
        if (
          t?.kind === "table" &&
          t.mapOrigin?.note === r.id &&
          t.mapOrigin.block === key &&
          ref.view === "map"
        )
          grants.push({ key, options: {} });
      } else add(key, t, ref.view);
    }
  } else if (r.kind === "table" && viewId) {
    add(viewId, r, viewId);
    if (!grants.length || grants[0].options.show === false)
      throw Error("地图视图不可用");
  }
  return JSON.stringify({ liveMaps: 1, grants });
}
export async function sharedMaps(
  r: Resource,
  policy: Policy | undefined,
  load: Load,
  resolve?: (
    id: string,
    view: string,
    rev: number,
  ) => Promise<ReturnType<typeof queryMap>>,
) {
  const result = new Map<string, PublicMap>();
  if (!policy || policy.liveMaps !== 1) return result;
  const refs = r.kind === "note" ? links(r.doc) : new Map();
  const maps = r.kind === "note" ? mapsIn(r.doc) : [];
  for (let g of policy.grants) {
    if (g.options.show === false) continue;
    if (!g.target) {
      const m = maps.find((m) => m.block_id === g.key);
      if (m)
        result.set(
          g.key,
          publishPoints(
            m.title,
            m.places,
            { cluster: m.cluster ?? true },
            g.options,
          ),
        );
      if (m) continue;
      const converted = refs.get(g.key);
      if (!converted || converted.view !== "map") continue;
      const owner = await load(converted.target);
      if (
        owner?.kind !== "table" ||
        owner.mapOrigin?.block !== g.key ||
        owner.mapOrigin?.note !== r.id
      )
        continue;
      g = {
        ...g,
        target: owner.id,
        field: "point",
        view: "map",
        columns: ["name", "category"],
      };
    }
    const ref = refs.get(g.key);
    if (r.kind === "note" && (ref?.target !== g.target || ref?.view !== g.view))
      continue;
    if (!g.target) continue;
    const t = r.kind === "table" ? r : await load(g.target);
    if (t?.kind !== "table" || t.id !== g.target || !g.view) continue;
    const v = t.views?.find((v) => v.id === g.view);
    if (
      !v ||
      v.layoutField !== g.field ||
      columns(v).some((k) => !g.columns?.includes(k))
    )
      continue;
    try {
      const { points } = resolve
        ? await resolve(t.id, g.view, t.revision)
        : queryMap(t, g.view);
      result.set(g.key, publishPoints(v.title, points, v.map ?? {}, g.options));
    } catch {
      continue;
    }
  }
  return result;
}
