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

const point = (p: Place): L.LatLngTuple => [p.lat, p.lng];
const position = (p: Place) => p.lat.toFixed(6) + ", " + p.lng.toFixed(6);
const config = (import.meta as ImportMeta & { env: Record<string, string> })
  .env;
const icon = (n: number, active = false) =>
  L.divIcon({
    className: "luma-pin" + (active ? " selected" : ""),
    html: "<b><span>" + (n || "+") + "</span></b>",
    iconSize: [30, 30],
    iconAnchor: [15, 34],
  });
function locate(map: L.Map, places: Place[]) {
  if (places.length)
    map.fitBounds(places.map(point), {
      paddingTopLeft: [44, 92],
      paddingBottomRight: [46, 38],
      maxZoom: 16,
      animate: false,
    });
  else map.setView([30.246, 120.142], 13);
}
function blank(lat: number, lng: number): Place {
  return { id: crypto.randomUUID(), lat, lng, name: "", note: "", address: "" };
}
type Props = { data: NoteMap; save: (attrs: Partial<NoteMap>) => void };
export default function MapPanel({ data, save }: Props) {
  const { title, places } = data;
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
  const [remove, confirm] = useState(false);
  const request = useRef<AbortController>();
  const existing = places.find((p) => p.id === draft?.id);
  const valid = draft && placeSchema.safeParse(draft);
  function jump(p: Place, zoom = false) {
    select(p.id);
    ref.current?.setView(
      point(p),
      zoom ? 16 : Math.max(14, ref.current.getZoom()),
      { animate: false },
    );
  }
  function start(p: Place) {
    cancelSearch();
    pick(false);
    confirm(false);
    edit(p);
  }
  useEffect(() => {
    const map = L.map(host.current!, {
      zoomControl: false,
      scrollWheelZoom: false,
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
    locate(map, places);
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
    const map = ref.current!;
    if (expanded) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    if (!expanded) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && !draft) expand(false);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [picking, expanded, draft]);
  const signature = JSON.stringify(places);
  useEffect(() => {
    const map = ref.current!,
      layer = L.layerGroup().addTo(map);
    places.forEach((p, i) => {
      if (draft?.id === p.id && (draft.lat !== p.lat || draft.lng !== p.lng))
        return;
      const marker = L.marker(point(p), {
        icon: icon(i + 1, selected === p.id),
        title: p.name,
        draggable: picking,
        autoPanOnFocus: false,
      }).addTo(layer);
      marker.on("click", () => start(p));
      marker.on("dragend", () => {
        const ll = marker.getLatLng().wrap();
        marker.setLatLng(point(p));
        start({
          ...p,
          lat: +ll.lat.toFixed(6),
          lng: +ll.lng.toFixed(6),
          osm: undefined,
        });
      });
    });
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
      layer.remove();
    };
  }, [signature, selected, picking, draft, candidate]);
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
  function close() {
    edit(undefined);
    confirm(false);
    select("");
  }
  function commit() {
    if (!valid?.success || (!existing && places.length >= 200)) return;
    const p = valid.data;
    save({
      places: existing
        ? places.map((x) => (x.id === p.id ? p : x))
        : [...places, p],
    });
    close();
    jump(p);
    setQuery("");
  }
  return (
    <div
      className={"place-card" + (expanded ? " is-wide" : "")}
      onKeyDown={(e) => e.stopPropagation()}
    >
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
          {places.length} {tr("个地点")}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("显示全部地点")}
          title={tr("显示全部地点")}
          onClick={() => {
            cancelSearch();
            select("");
            locate(ref.current!, places);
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
      </div>
      <div className="place-stage">
        <div
          ref={host}
          // Leaflet adds its own classes to this host. Keep className stable.
          className="place-surface"
          data-picking={picking}
          role="region"
          aria-label={tr("地图")}
        />
        <div className="place-bar">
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
          <Button
            variant="outline"
            size="sm"
            className="place-add"
            aria-pressed={picking}
            onClick={() => {
              cancelSearch();
              pick(!picking);
            }}
          >
            <MapPinPlus />
            {tr(picking ? "取消" : "标点")}
          </Button>
        </div>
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
      <div className="place-list">
        {!places.length && (
          <div className="py-3 px-4 text-muted-foreground">
            {tr("搜索后按回车，或选择标点后点击地图")}
          </div>
        )}
        {places.map((p, i) => (
          <div
            key={p.id}
            className={"place-row " + (selected === p.id ? "bg-muted" : "")}
          >
            <button
              className="flex items-center min-w-0 flex-1 gap-3 text-left"
              onClick={() => {
                cancelSearch();
                jump(p);
              }}
            >
              <span className="place-number">{i + 1}</span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.name}</span>
                <small className="block truncate text-muted-foreground">
                  {p.note || p.address || position(p)}
                </small>
              </span>
            </button>
            <Button
              aria-label={tr("编辑地点") + " " + p.name}
              variant="ghost"
              size="icon-sm"
              onClick={() => start(p)}
            >
              <Pencil />
            </Button>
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
        ))}
      </div>
      <Dialog
        open={!!draft}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <DialogContent>
          <DialogTitle>{tr(existing ? "编辑地点" : "添加地点")}</DialogTitle>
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
              <small className="text-muted-foreground">
                {position(draft)} · WGS84
              </small>
              {!existing && places.length >= 200 && (
                <small>{tr("每张地图最多 200 个地点")}</small>
              )}
              <div className="flex gap-2 justify-end">
                {existing && (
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
                    {tr(remove ? "确认删除" : "删除地点")}
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={close}>
                  {tr("取消")}
                </Button>
                <Button
                  disabled={
                    !valid?.success || (!existing && places.length >= 200)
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
