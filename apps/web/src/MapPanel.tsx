import { GeoPanel, GeoStyle, useGeoEditor } from "./GeoEditor";
import { MapResize } from "./MapResize";
import { revealLinked } from "./link-runtime";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./map.css";
import { useEffect, useRef, useState } from "react";
import {
  Map as MapIcon,
  MapPinPlus,
  Search,
  ArrowUpRight,
  Maximize2,
  Minimize2,
  LocateFixed,
  Pencil,
  Trash2,
  X,
  Check,
} from "lucide-react";
import {
  coords,
  placeSchema,
  searchPlaces,
  type NoteMap,
  type Place,
} from "@luma/contracts";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

import { mapLimit, type MapStyle, type MapPoint } from "@luma/contracts";
import {
  PlaceList,
  position,
  point,
  icon,
  color,
  paint,
  usePoi,
  PoiDetail,
  focusPlace,
  locate,
  filterPlaces,
} from "./mapLayer";
import { Table2, Copy } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { MapActions } from "./MapActions";
const config = (import.meta as ImportMeta & { env: Record<string, string> })
  .env;
function blank(lat: number, lng: number): Place {
  return { id: crypto.randomUUID(), lat, lng, name: "", note: "", address: "" };
}
export type MapLink = {
  scroll?: boolean;
  filter?: Set<number>;
  focus?: string;
  pick: (id: string) => boolean;
  clear: () => void;
  change: unknown;
};
type Props = {
  sizeId?: string;
  linkage?: MapLink;
  data: NoteMap;
  readOnly?: boolean;
  layerLocked?: boolean;
  style?: MapStyle;
  convert?: () => void;
  openRecord?: (id: string) => void;
  saveCenter?: (center?: MapStyle["center"]) => void;
  save: (attrs: Partial<NoteMap>) => unknown;
};
export default function MapPanel({
  sizeId,
  linkage,
  data,
  save: persist,
  layerLocked,
  readOnly,
  convert,
  openRecord,
  saveCenter,
  style = { cluster: data.cluster ?? true },
}: Props) {
  const { title, places } = data;
  const layers = data.layers ?? style.layers ?? [];
  style = { ...style, layers };
  const locked = (p: Place) =>
    layers.some((l) => l.locked && l.id === p.layerId);
  type Step = { before: Partial<NoteMap>; after: Partial<NoteMap> };
  const past = useRef<Step[]>([]),
    future = useRef<Step[]>([]);
  function save(patch: Partial<NoteMap>) {
    const ok = persist(patch);
    if (ok !== false && (patch.layers || (patch.places && !openRecord))) {
      const before = patch.layers ? { layers } : { places };
      past.current = [...past.current.slice(-19), { before, after: patch }];
      future.current = [];
    }
    return ok;
  }
  function replay(back: boolean) {
    const [from, to] = back
      ? [past.current, future.current]
      : [future.current, past.current];
    const step = from.at(-1);
    if (!step) return;
    const expected = back ? step.after : step.before;
    if (
      JSON.stringify(expected) !==
      JSON.stringify(expected.layers ? { layers } : { places })
    )
      return;
    return () => {
      if (persist(back ? step.before : step.after) !== false) {
        from.pop();
        to.push(step);
      }
    };
  }

  const [filter, find] = useState(""),
    [category, group] = useState("");
  const visible = filterPlaces(
    linkage?.filter ? places.filter((_, i) => linkage.filter!.has(i)) : places,
    filter,
    category,
  ).filter((p) => !layers.some((l) => l.id === p.layerId && l.hidden));
  useEffect(() => {
    if (category && !places.some((p) => p.category === category)) group("");
  }, [category, places]);
  const categories = [
    ...new Set(places.map((p) => p.category).filter(Boolean)),
  ];
  const host = useRef<HTMLDivElement>(null),
    ref = useRef<L.Map>(),
    choose = useRef(false);
  const [expanded, expand] = useState(false),
    [picking, pick] = useState(false),
    [failed, fail] = useState(false);
  const [selected, select] = useState(""),
    [draft, edit] = useState<Place>(),
    [renaming, rename] = useState(false),
    [label, setLabel] = useState(title);
  const [query, setQuery] = useState(""),
    [results, show] = useState<Place[]>(),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [candidate, preview] = useState<Place>();
  useEffect(() => {
    if (!picking) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        pick(false);
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [picking]);
  const original = useRef<Place>();
  const [discard, askDiscard] = useState(false);
  const [remove, confirm] = useState(false);
  const request = useRef<AbortController>();
  const existing = places.find((p) => p.id === draft?.id);
  const valid = draft && placeSchema.safeParse(draft);
  function jump(p: Place, zoom = false) {
    select(p.id);
    if (linkage?.pick(p.id)) expand(false);
    if (zoom && !p.geometry && !p.radius)
      ref.current?.setView(point(p), 16, { animate: false });
    else if (ref.current) focusPlace(ref.current, p, visible, style);
  }
  function start(p: Place) {
    if (locked(p)) return;
    cancelSearch();
    pick(false);
    confirm(false);
    original.current = p;
    askDiscard(false);
    edit(p);
  }
  useEffect(() => {
    const map = L.map(host.current!, {
      zoomControl: false,
      scrollWheelZoom: true,
      attributionControl: true,
    });
    ref.current = map;
    map.attributionControl.setPrefix(false);
    L.control
      .zoom({
        position: "bottomright",
        zoomInTitle: tr("放大"),
        zoomOutTitle: tr("缩小"),
      })
      .addTo(map);
    const layer = L.tileLayer(
      config.VITE_MAP_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
      },
    );
    layer
      .on("tileerror", () => fail(true))
      .on("tileload", () => fail(false))
      .addTo(map);
    if (style.center)
      map.setView([style.center[0], style.center[1]], style.center[2]);
    else locate(map, visible);
    map.on("click", ({ latlng }) => {
      show(undefined);
      if (choose.current)
        start(blank(+latlng.lat.toFixed(6), +latlng.wrap().lng.toFixed(6)));
    });
    const observer = new ResizeObserver(() =>
      map.invalidateSize({ animate: false }),
    );
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      map.remove();
      ref.current = undefined;
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    choose.current = picking;
  }, [picking]);
  const active = visible.find((p) => p.id === selected);
  const geo = useGeoEditor(ref, start, () => {
    pick(false);
    cancelSearch();
    select("");
  });
  const ui = usePoi(
    ref,
    JSON.stringify([filter, category, places]),
    selected,
    (p) => {
      select(p?.id ?? "");
      if (p) {
        if (linkage?.pick(p.id)) expand(false);
      } else linkage?.clear();
      if (p) cancelSearch();
      else preview(undefined);
    },
    expanded,
    () => {
      if (picking) pick(false);
      else expand(false);
    },
    !!draft || geo.drawing,
  );
  useEffect(() => {
    if (selected && !active && !candidate) select("");
  }, [selected, active, candidate]);
  useEffect(() => {
    if (linkage?.scroll) revealLinked(host.current);
    if (!linkage?.focus || draft || picking) return;
    const p = places.find((q) => q.id === linkage.focus);
    if (!p) return;
    if (!visible.includes(p)) return;
    select(p.id);
    if (ref.current) {
      ref.current.setView(point(p), Math.max(15, ref.current.getZoom()), {
        animate: false,
      });
      focusPlace(ref.current, p, visible, style);
    }
  }, [linkage?.change]);
  const signature = JSON.stringify([visible, style, readOnly]);
  useEffect(() => {
    if (visible.length && (filter || category)) locate(ref.current!, visible);
  }, [filter, category]);
  useEffect(() => {
    const map = ref.current!,
      layer = L.layerGroup().addTo(map);
    const clear = paint(
      map,
      visible
        .filter((p) => !(geo.mode === "编辑节点" && p.id === selected))
        .filter(
          (p) =>
            !(
              draft?.id === p.id &&
              (draft.lat !== p.lat || draft.lng !== p.lng)
            ),
        ),
      style,
      selected,
      (p) => {
        if (geo.drawing) return;
        if (picking && !readOnly) start(p);
        else {
          cancelSearch();
          ui.dismissGroup();
          select(p.id);
          if (linkage?.pick(p.id)) expand(false);
        }
      },
      ui.cluster,
      picking && !readOnly ? start : undefined,
    );
    const ghost =
      candidate ??
      (!existing || existing.lat !== draft?.lat || existing.lng !== draft?.lng
        ? draft
        : undefined);
    if (ghost)
      L.marker(point(ghost), { icon: icon(0, true), interactive: false }).addTo(
        layer,
      );
    return () => {
      clear();
      layer.remove();
    };
  }, [signature, selected, picking, draft, candidate, geo.mode]);
  function cancelSearch() {
    preview(undefined);
    request.current?.abort();
    show(undefined);
    warn("");
    wait(false);
  }
  async function search() {
    const q = query.trim();
    if (!q || busy) return;
    cancelSearch();
    const numbers = q.split(/[,，\s]+/);
    if (
      numbers.length === 2 &&
      numbers.every((v) => v !== "" && Number.isFinite(Number(v)))
    ) {
      const [lat, lng] = numbers.map(Number);
      if (!coords.safeParse({ lat, lng }).success) {
        warn(tr("坐标超出范围"));
        return;
      }
      const p = blank(lat, lng);
      pick(false);
      jump(p, true);
      show(undefined);
      preview(p);
      return;
    }
    pick(false);
    const controller = new AbortController();
    request.current = controller;
    wait(true);
    const timeout = setTimeout(() => controller.abort("timeout"), 9000);
    try {
      const list = await searchPlaces(
        q,
        config.VITE_PHOTON_URL,
        controller.signal,
      );
      if (!controller.signal.aborted)
        show(list.map((p) => ({ ...p, id: crypto.randomUUID() })));
    } catch {
      if (!controller.signal.aborted || controller.signal.reason === "timeout")
        warn(tr("搜索不可用，可输入纬度, 经度或手动标点"));
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) wait(false);
    }
  }
  function cancelEdit() {
    if (
      draft &&
      original.current &&
      (JSON.stringify(draft) !== JSON.stringify(original.current) ||
        (existing &&
          (existing.lat !== draft.lat || existing.lng !== draft.lng)))
    )
      askDiscard(true);
    else close();
  }
  function close() {
    askDiscard(false);
    edit(undefined);
    confirm(false);
    select("");
  }
  function commit() {
    if (
      (existing && locked(existing)) ||
      !valid?.success ||
      (!existing && places.length >= mapLimit)
    )
      return;
    const p = valid.data;
    const result = save({
      places: existing
        ? places.map((x) => (x.id === p.id ? p : x))
        : [...places, p],
    });
    if (result === false) return;
    close();
    jump(p);
    setQuery("");
  }
  return (
    <div
      className={
        "place-card" + (expanded ? " is-wide" : sizeId ? " resizable-map" : "")
      }
      onKeyDown={(e) => e.stopPropagation()}
    >
      {linkage?.filter && (
        <Button variant="ghost" onClick={linkage.clear}>
          清除联动筛选
        </Button>
      )}
      {linkage?.focus &&
        places.some((p) => p.id === linkage.focus) &&
        !visible.some((p) => p.id === linkage.focus) && (
          <Button
            variant="ghost"
            onClick={() => {
              find("");
              group("");
              const p = places.find((p) => p.id === linkage.focus)!;
              select(p.id);
              ref.current?.setView(point(p), 16);
            }}
          >
            地点已被筛选，显示地点
          </Button>
        )}
      <div className="place-heading">
        <MapIcon className="size-4 shrink-0" />
        {renaming ? (
          <form
            className="flex min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (label.trim()) {
                save({ title: label.trim() });
                rename(false);
              }
            }}
          >
            <Input
              aria-label={tr("地图名称")}
              autoFocus
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") rename(false);
              }}
            />
            <Button
              size="icon-sm"
              variant="ghost"
              type="submit"
              aria-label={tr("保存")}
            >
              <Check />
            </Button>
          </form>
        ) : (
          <button
            className="truncate font-medium text-left"
            disabled={readOnly || !!openRecord}
            title={tr("地图名称")}
            onClick={() => {
              setLabel(title);
              rename(true);
            }}
          >
            {title}
          </button>
        )}
        <span className="ml-auto whitespace-nowrap text-muted-foreground">
          {visible.length} {tr("个地点")}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("显示全部地点")}
          title={tr("显示全部地点")}
          onClick={() => {
            cancelSearch();
            ui.reset();
            if (visible.length) locate(ref.current!, visible);
          }}
        >
          <LocateFixed />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr(expanded ? "收起地图" : "展开地图")}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        {convert && !readOnly && (
          <MapActions data={data} save={save} convert={convert} />
        )}
      </div>
      <div className="place-filters">
        <Input
          placeholder={tr("筛选已存地点")}
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
        {!!categories.length && (
          <Select
            value={category}
            onValueChange={(value) => group(value ?? "")}
          >
            <SelectTrigger
              size="sm"
              aria-label={tr("筛选分类")}
              className="max-w-32"
            >
              <SelectValue>{category || tr("全部分类")}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{tr("全部分类")}</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {(filter || category) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              find("");
              group("");
              ui.reset();
              if (places.length) locate(ref.current!, places);
            }}
          >
            {tr("清除筛选")}
          </Button>
        )}
        {convert && !readOnly && (
          <label>
            <input
              type="checkbox"
              checked={data.cluster !== false}
              onChange={(e) => save({ cluster: e.target.checked })}
            />
            {tr("聚合")}
          </label>
        )}
        {!readOnly && !candidate && (
          <Button
            variant="outline"
            size="sm"
            className="place-add"
            aria-pressed={picking}
            onClick={() => {
              cancelSearch();
              ui.reset();
              geo.choose("选择");
              pick(!picking);
            }}
          >
            <MapPinPlus />
            {tr(picking ? "取消" : "添加地点")}
          </Button>
        )}
        {saveCenter && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const m = ref.current!,
                  p = m.getCenter().wrap();
                saveCenter([p.lat, p.lng, m.getZoom()]);
              }}
            >
              {tr("设为默认范围")}
            </Button>
            {style.center && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  saveCenter();
                  locate(ref.current!, places);
                }}
              >
                {tr("恢复自动范围")}
              </Button>
            )}
          </>
        )}
      </div>
      {!readOnly &&
        geo.toolbar(title, visible, {
          undo: replay(true),
          redo: replay(false),
        })}
      {geo.status}
      <div className="geo-body" data-drawing={geo.drawing}>
        <div className="place-stage">
          <div
            ref={host}
            // Leaflet adds its own classes to this host. Keep className stable.
            className="place-surface"
            data-picking={picking}
            role="region"
            aria-label={tr("地图")}
          />
          {!readOnly && (
            <div className="place-bar" hidden={geo.drawing}>
              <div className="min-w-0 w-72">
                <form
                  className="place-box"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void search();
                  }}
                >
                  <Button
                    size="icon-sm"
                    type="submit"
                    variant="ghost"
                    disabled={!query.trim() || busy}
                    aria-label={tr("搜索地点")}
                  >
                    <Search />
                  </Button>
                  <Input
                    plain
                    maxLength={120}
                    className="min-w-0 flex-1 h-8 outline-none"
                    value={query}
                    aria-label={tr("地点名称或坐标")}
                    placeholder={tr("搜索地点或输入纬度, 经度")}
                    onChange={(e) => {
                      cancelSearch();
                      setQuery(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") cancelSearch();
                    }}
                  />
                  {query && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={tr("清空")}
                      onClick={() => {
                        cancelSearch();
                        setQuery("");
                      }}
                    >
                      <X />
                    </Button>
                  )}
                </form>
                {(busy || results || error) && (
                  <div className="place-results">
                    {busy
                      ? tr("加载中…")
                      : error ||
                        (!results?.length
                          ? tr("未找到地点")
                          : results.map((p) => (
                              <Button
                                className="w-full h-auto items-start flex-col gap-0 p-2"
                                key={p.id}
                                variant="ghost"
                                onClick={() => {
                                  jump(p, true);
                                  show(undefined);
                                  preview(p);
                                }}
                              >
                                <span className="truncate w-full text-left">
                                  {p.name}
                                </span>
                                <small className="text-muted-foreground truncate w-full text-left">
                                  {p.address || position(p)}
                                </small>
                              </Button>
                            )))}
                  </div>
                )}
              </div>
            </div>
          )}
          {candidate && (
            <div className="place-candidate">
              <div className="min-w-0 flex-1">
                <strong className="block truncate">
                  {candidate.name || position(candidate)}
                </strong>
                <small className="block truncate text-muted-foreground">
                  {candidate.address}
                </small>
              </div>
              <Button size="sm" onClick={() => start(candidate)}>
                {tr("添加地点")}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={tr("取消")}
                onClick={() => preview(undefined)}
              >
                <X />
              </Button>
            </div>
          )}
          {ui.overlay}
          {!candidate && (picking || failed) && (
            <div className="place-hint">
              {tr(
                picking
                  ? "点击地图添加地点，拖动图钉调整位置"
                  : "底图加载失败，仍可查看地点列表",
              )}
            </div>
          )}
        </div>
        <GeoPanel
          map={ref}
          editor={geo}
          places={visible}
          active={active}
          layers={layers}
          update={
            readOnly || layerLocked ? undefined : (layers) => save({ layers })
          }
          edit={readOnly ? undefined : start}
        >
          {(list) => (
            <PlaceList
              places={list}
              selected={selected}
              empty={
                <div className="py-3 px-4 text-muted-foreground">
                  {tr(
                    places.length || readOnly
                      ? "暂无匹配地点"
                      : "搜索后按回车，或选择“添加地点”后点击地图",
                  )}
                </div>
              }
              render={(p) => (
                <div
                  key={p.id}
                  data-place-index={p.number ?? visible.indexOf(p) + 1}
                  className={
                    "place-row " + (selected === p.id ? "bg-muted" : "")
                  }
                >
                  <button
                    className="flex items-center min-w-0 flex-1 gap-3 text-left"
                    onClick={() => {
                      cancelSearch();
                      ui.dismissGroup();
                      jump(p);
                    }}
                  >
                    <span
                      style={{
                        background:
                          p.color ??
                          layers.find((l) => l.id === p.layerId)?.color ??
                          color(p.category),
                      }}
                      className="place-number"
                    >
                      {p.number ?? visible.indexOf(p) + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {p.name}
                      </span>
                      <small className="block truncate text-muted-foreground">
                        {p.note || p.address || position(p)}
                      </small>
                    </span>
                  </button>
                  {openRecord && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tr("打开详情") + " " + p.name}
                      onClick={() => openRecord(p.id)}
                    >
                      <Table2 />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("复制坐标") + " " + p.name}
                    onClick={() =>
                      navigator.clipboard
                        .writeText(position(p))
                        .catch(() => window.prompt("WGS84", position(p)))
                    }
                  >
                    <Copy />
                  </Button>
                  {!readOnly && !locked(p) && (
                    <Button
                      aria-label={tr("编辑地点") + " " + p.name}
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => start(p)}
                    >
                      <Pencil />
                    </Button>
                  )}
                  <a
                    className="p-2"
                    aria-label={tr("在 Google 地图打开") + " " + p.name}
                    title={tr("在 Google 地图打开")}
                    href={
                      "https://www.google.com/maps/search/?api=1&query=" +
                      encodeURIComponent(position(p))
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ArrowUpRight className="size-4" />
                  </a>
                </div>
              )}
            />
          )}
        </GeoPanel>
      </div>{" "}
      {sizeId && !expanded && (
        <>
          <MapResize id={sizeId} axis="height" />
          <MapResize id={sizeId} axis="width" />
        </>
      )}
      {active && !draft && !picking && (
        <PoiDetail
          key={active.id}
          ui={ui}
          p={active}
          locate={() => jump(active, true)}
          open={openRecord ? () => openRecord(active.id) : undefined}
          edit={readOnly || locked(active) ? undefined : () => start(active)}
        />
      )}
      <Dialog
        open={!!draft}
        onOpenChange={(v) => {
          if (!v) cancelEdit();
        }}
      >
        <DialogContent className="poi-editor max-h-[90dvh] overflow-y-auto">
          <DialogTitle>{tr(existing ? "编辑地点" : "添加地点")}</DialogTitle>
          {discard && (
            <div className="poi-discard" role="alert">
              {tr("放弃未保存的地点修改？")}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => askDiscard(false)}
              >
                {tr("继续编辑")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={close}
              >
                {tr("放弃修改")}
              </Button>
            </div>
          )}
          {draft && (
            <form
              className="place-form"
              onSubmit={(e) => {
                e.preventDefault();
                commit();
              }}
            >
              {(["name", "address", "note"] as const).map((k, i) => (
                <label key={k} className="grid w-full gap-1">
                  {tr(["地点名称", "地址", "地点备注"][i])}
                  <Input
                    autoFocus={!i}
                    required={!i}
                    maxLength={[120, 500, 2000][i]}
                    value={draft[k]}
                    onChange={(e) => edit({ ...draft, [k]: e.target.value })}
                  />
                </label>
              ))}
              <label className="grid gap-1">
                {tr("分类")}
                <Input
                  maxLength={120}
                  value={draft.category ?? ""}
                  onChange={(e) => edit({ ...draft, category: e.target.value })}
                />
              </label>
              <GeoStyle p={draft} layers={layers} edit={edit} />
              <small className="text-muted-foreground">
                {tr("未保存")} · {position(draft)} · WGS84
              </small>
              {!existing && places.length >= mapLimit && (
                <small>{tr("每张地图最多 1000 个地点")}</small>
              )}
              <div className="flex gap-2 justify-end">
                {existing && !locked(existing) && (
                  <Button
                    variant="ghost"
                    className="mr-auto text-red-500"
                    type="button"
                    onClick={() => {
                      if (remove) {
                        save({
                          places: places.filter((p) => p.id !== existing.id),
                        });
                        close();
                      } else confirm(true);
                    }}
                  >
                    <Trash2 />
                    {tr(
                      remove
                        ? "确认删除"
                        : openRecord
                          ? "清除位置"
                          : "删除地点",
                    )}
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={cancelEdit}>
                  {tr("取消")}
                </Button>
                <Button
                  disabled={
                    !!(existing && locked(existing)) ||
                    !valid?.success ||
                    (!existing && places.length >= mapLimit)
                  }
                  type="submit"
                >
                  {tr("保存")}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
