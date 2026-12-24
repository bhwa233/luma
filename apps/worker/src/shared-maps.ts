import { projection } from "./shared-board";
import {
  digest,
  mapChoices,
  queryMap,
  publishPoints,
  type Resource,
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
  scope?: string;
};
type Policy = { liveMaps: 1; grants: Grant[] };
const scope = (v: TableView) =>
  digest([
    v.filter,
    v.conditions,
    v.extraConditions,
    v.matchAny,
    v.extraAny,
    v.eitherGroup,
  ]);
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
  download?: boolean,
) {
  if (r.kind === "note" && r.pageStyle?.board) {
    const { signature } = await projection(r.pageStyle.board, load);
    return JSON.stringify({ liveBoard: signature });
  }
  const choices = mapChoices.parse(input ?? {});
  if (r.kind === "note") {
    // A note is live. Persist only explicit overrides, never a list of allowed embeds.
    const grants = Object.entries(choices).map(([key, options]) => ({
      key,
      options,
    }));
    return JSON.stringify({ liveMaps: 1, grants, download });
  }
  if (r.kind !== "table" || r.detailOf || !viewId)
    throw Error("地图视图不可用");
  const v = r.views?.find((v) => v.id === viewId && v.layout === "map");
  const options = choices[viewId] ?? {};
  if (
    !v?.layoutField ||
    v.hidden?.includes(v.layoutField) ||
    options.show === false
  )
    throw Error("地图视图不可用");
  const grant: Grant = {
    key: viewId,
    target: r.id,
    view: viewId,
    field: v.layoutField,
    columns: columns(v),
    scope: scope(v),
    options,
  };
  return JSON.stringify({ liveMaps: 1, grants: [grant] });
}
export async function sharedMaps(
  r: Resource,
  policy: Policy | undefined,
  resolve?: (
    id: string,
    view: string,
    rev: number,
  ) => Promise<ReturnType<typeof queryMap>>,
) {
  const result = new Map<string, PublicMap>();
  if (!policy || policy.liveMaps !== 1) return result;
  if (r.kind !== "table") return result;
  for (const g of policy.grants) {
    if (g.options.show === false || r.id !== g.target || !g.view) continue;
    const t = r;
    const v = t.views?.find((v) => v.id === g.view);
    if (
      !v ||
      v.layoutField !== g.field ||
      scope(v) !== g.scope ||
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
