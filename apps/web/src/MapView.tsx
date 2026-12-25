import { FieldSelect } from "./BoardSelect";
import { useState } from "react";
import {
  mapPoints,
  placeSchema,
  primaryField,
  displayOnMap,
  mapLimit,
  type MapStyle,
  type Place,
  type SheetResource,
  type TableView,
} from "@luma/contracts";
import { tr } from "./i18n";
import MapPanel from "./MapPanel";
import { ImportPoints } from "./ImportPoints";
export default function MapView({
  table,
  view,
  ids,
  saveView,
  open,
  save,
  add,
  embedded,
  blockId,
  linkage,
}: {
  table: SheetResource;
  view: TableView;
  ids: string[];
  saveView: (v: TableView) => void;
  open: (id: string) => void;
  save: (t: SheetResource) => void;
  add: (cells: Record<string, string>) => void;
  embedded: boolean;
  blockId?: string;
  linkage?: import("./MapPanel").MapLink;
}) {
  const [error, warn] = useState("");
  const fields = table.fields ?? [],
    style = view.map ?? {},
    loc = view.layoutField!;
  const byId = new Map(table.rows.map((r) => [r.id, r]));
  const editable = !view.readOnly,
    configurable = editable && !view.locked && !embedded;
  function configure(patch: MapStyle) {
    saveView({ ...view, map: { ...style, ...patch } });
  }
  let points, all;
  try {
    points = mapPoints(
      table,
      view,
      ids.flatMap((id) => byId.get(id) ?? []),
    );
    all = mapPoints(table, view);
    if (linkage) {
      const numbers = new Map(all.map((p, i) => [p.id, i + 1]));
      for (const p of points) p.number = numbers.get(p.id);
    }
  } catch {
    return <p role="alert">{tr("地图字段不可用")}</p>;
  }
  if (
    view.hidden?.includes(loc) ||
    view.columnGroups?.some((g) => g.collapsed && g.fields.includes(loc))
  )
    return <p role="alert">{tr("请先显示地理位置字段")}</p>;
  const primary = primaryField(table);
  const nameField =
    style.name ?? (primary.type === "text" ? primary.id : undefined);
  const visible = (id: string) =>
    !view.hidden?.includes(id) &&
    !view.columnGroups?.some((g) => g.collapsed && g.fields.includes(id));
  function cells(p: Place, creating: boolean) {
    const patch: Record<string, string> = {
      [loc]: JSON.stringify(placeSchema.parse(p)),
    };
    if (nameField && visible(nameField) && (style.name || creating))
      patch[nameField] = p.name;
    if (style.category && visible(style.category)) {
      const f = fields.find((f) => f.id === style.category);
      if (
        f?.type === "choice" &&
        p.category &&
        !f.options?.includes(p.category)
      )
        throw Error("请使用已有分类选项");
      patch[style.category] = p.category ?? "";
    }
    return patch;
  }
  function apply(fn: () => void) {
    warn("");
    try {
      fn();
      return true;
    } catch (e) {
      warn(tr((e as Error).message));
      return false;
    }
  }
  const options = fields.filter((f) => !f.system && visible(f.id));
  return (
    <div className="map-workspace p-2 w-full min-w-0">
      {configurable && (
        <details className="map-config mb-2 text-sm">
          <summary className="cursor-pointer">{tr("地图设置")}</summary>
          <div className="place-filters flex flex-wrap gap-3 py-2">
            {(["name", "category"] as const).map((k) => (
              <label key={k}>
                {tr(k === "name" ? "标记名称" : "分类颜色")}
                <FieldSelect
                  value={style[k] ?? ""}
                  change={(nextValue) =>
                    configure({ [k]: nextValue || undefined })
                  }
                >
                  <option value="">{tr("跟随地点")}</option>
                  {options
                    .filter(
                      (f) =>
                        f.id !== style[k === "name" ? "category" : "name"] &&
                        (f.type === "text" ||
                          (k === "category" && f.type === "choice")),
                    )
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title}
                      </option>
                    ))}
                </FieldSelect>
              </label>
            ))}
            <label>
              {tr("图标")}
              <FieldSelect
                value={style.icon ?? "number"}
                change={(nextValue) =>
                  configure({ icon: nextValue as MapStyle["icon"] })
                }
              >
                <option value="number">{tr("编号")}</option>
                <option value="dot">●</option>
                <option value="star">★</option>
              </FieldSelect>
            </label>
            <label>
              <input
                type="checkbox"
                checked={style.cluster !== false}
                onChange={(e) => configure({ cluster: e.target.checked })}
              />
              {tr("聚合")}
            </label>
          </div>
          <div className="map-fields flex flex-wrap gap-3 pb-2">
            {tr("详情卡片")}
            {options
              .filter(
                (f) =>
                  displayOnMap(f) &&
                  f.id !== style.name &&
                  f.id !== style.category,
              )
              .map((f) => (
                <label key={f.id}>
                  <input
                    type="checkbox"
                    disabled={
                      (style.details?.length ?? 0) >= 20 &&
                      !style.details?.includes(f.id)
                    }
                    checked={style.details?.includes(f.id) ?? false}
                    onChange={(e) =>
                      configure({
                        details: e.target.checked
                          ? [...(style.details ?? []), f.id]
                          : (style.details ?? []).filter((id) => id !== f.id),
                      })
                    }
                  />
                  {f.title}
                </label>
              ))}
          </div>
        </details>
      )}
      {editable && (
        <ImportPoints
          places={all}
          save={(next) =>
            apply(() =>
              save({
                ...table,
                rows: [
                  ...table.rows,
                  ...next
                    .slice(all.length)
                    .map((p) => ({ id: p.id, cells: cells(p, true) })),
                ],
              }),
            )
          }
        />
      )}
      {error && <p role="alert">{error}</p>}
      {points.length > mapLimit && (
        <p role="alert">{tr("仅显示前 1000 个地点，请筛选记录")}</p>
      )}
      <MapPanel
        sizeId={"table:" + table.id + ":" + view.id + ":" + (blockId ?? "page")}
        linkage={linkage}
        data={{
          title: view.title,
          block_id: view.id,
          places: points.slice(0, mapLimit),
        }}
        style={style}
        readOnly={!editable}
        layerLocked={!!view.locked}
        openRecord={open}
        saveCenter={
          configurable ? (center) => configure({ center }) : undefined
        }
        save={(patch) =>
          apply(() => {
            if (!editable) return;
            if (patch.layers) {
              if (view.locked) throw Error("视图已锁定");
              configure({ layers: patch.layers });
              return;
            }
            if (!patch.places) return;
            const before = points.slice(0, mapLimit),
              next = patch.places;
            if (next.length > before.length) {
              if (all.length >= mapLimit)
                throw Error("每张地图最多 1000 个地点");
              add(cells(next.at(-1)!, true));
              return;
            }
            const old = before.find(
              (p) => next.find((n) => n.id === p.id) !== p,
            );
            if (!old) return;
            const p = next.find((n) => n.id === old.id);
            const values = p ? cells(p, false) : { [loc]: "" };
            save({
              ...table,
              rows: table.rows.map((r) =>
                r.id === old.id
                  ? { ...r, cells: { ...r.cells, ...values } }
                  : r,
              ),
            });
          })
        }
      />
    </div>
  );
}
