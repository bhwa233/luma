import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from "react";
import {
  MousePointer2,
  Waypoints,
  Square,
  Circle,
  Pentagon,
  Type,
  Route,
  Ruler,
  Undo2,
  Redo2,
  Download,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  Trash2,
  Plus,
  PanelRightClose,
  Layers,
} from "lucide-react";
import {
  anchor,
  geometry,
  analyzePlace,
  planRoute,
  type XY,
  type Place,
  type GeoLayers,
  type MapPoint,
} from "@luma/contracts";
import { shapeLayer, position } from "./mapLayer";
import { BoardSelect } from "./BoardSelect";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import { exportGeography } from "./geoFiles";
import "./geo.css";

const tools = [
  ["选择", MousePointer2],
  ["折线", Waypoints],
  ["区域", Pentagon],
  ["矩形", Square],
  ["圆形", Circle],
  ["文字", Type],
  ["路线", Route],
  ["测距", Ruler],
] as const;
const shapes = {
  折线: "Line",
  区域: "Polygon",
  矩形: "Rectangle",
  圆形: "Circle",
  文字: "Marker",
  测距: "Line",
} as const;
type Mode = (typeof tools)[number][0] | "编辑节点";
type Layer = GeoLayers[number];
type Road = Awaited<ReturnType<typeof planRoute>>;
const endpoint = (import.meta as ImportMeta & { env: Record<string, string> })
  .env.VITE_VALHALLA_URL;

function extract(layer: L.Layer) {
  if (layer instanceof L.Circle) {
    const { lat, lng } = layer.getLatLng().wrap();
    return { lat, lng, radius: layer.getRadius() };
  }
  if (!(layer instanceof L.Polyline || layer instanceof L.Marker))
    throw Error();
  const g = geometry.parse(layer.toGeoJSON(false).geometry);
  const [lng, lat] = anchor(g);
  return { lng, lat, geometry: g.type === "Point" ? undefined : g };
}
function metrics(p: Place, others: Place[]) {
  const { km, squareMeters, inside } = analyzePlace(p, others);
  if (p.route)
    return (
      p.route.km.toFixed(2) +
      " km · " +
      Math.ceil(p.route.seconds / 60) +
      " 分钟"
    );
  if (km != null) return km.toFixed(3) + " km";
  if (squareMeters != null)
    return (
      (squareMeters > 1e6
        ? (squareMeters / 1e6).toFixed(2) + " km²"
        : Math.round(squareMeters) + " m²") +
      " · " +
      inside?.length +
      " 个地点"
    );
  return position(p);
}
export function useGeoEditor(
  ref: RefObject<L.Map | undefined>,
  start: (p: Place) => void,
  reset: () => void,
) {
  const [mode, set] = useState<Mode>("选择"),
    [message, say] = useState(""),
    [tab, show] = useState("数据"),
    [open, toggle] = useState(true);
  const [target, edit] = useState<Place>(),
    layer = useRef<L.Circle | L.Polyline>();
  const [steps, change] = useState<XY[]>([]),
    [future, stash] = useState<XY[]>([]),
    [road, result] = useState<Road>(),
    [travel, ride] = useState<Road["route"]["mode"]>("auto"),
    [busy, wait] = useState(false);
  const version = useRef(0),
    save = useRef(start);
  save.current = start;
  function replace(next: XY[], redo: XY[] = []) {
    version.current++;
    result(undefined);
    say("");
    change(next);
    stash(redo);
  }
  function choose(next: Mode, p?: Place) {
    if (next !== "选择" && !p) reset();
    replace([]);
    edit(p);
    set(next);
    if (next === "路线") {
      show("属性");
      toggle(true);
    }
  }
  function finish(attrs: Partial<Place>) {
    const p = {
      id: crypto.randomUUID(),
      name: mode === "文字" ? "" : mode,
      address: "",
      note: "",
      lat: 0,
      lng: 0,
      ...attrs,
    };
    choose("选择");
    if (mode === "测距") {
      say("距离 · " + metrics(p, []));
      return;
    }
    save.current(p);
  }
  const drawing = mode !== "选择";
  useEffect(() => {
    if (!drawing) return;
    const map = ref.current!;
    map.pm.setLang("zh");
    const onCreate: L.PM.CreateEventHandler = (e) => {
      e.layer.remove();
      try {
        finish({ ...extract(e.layer), label: mode === "文字" || undefined });
      } catch {
        choose("选择");
        say("图形超出范围或节点过多");
      }
    };
    function add(e: L.LeafletMouseEvent) {
      const { lat, lng } = e.latlng.wrap();
      if (Math.abs(lat) > 90) return;
      change((old) => (old.length < 20 ? [...old, [lng, lat]] : old));
      stash([]);
      result(undefined);
      version.current++;
      say("");
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        choose("选择");
        e.stopPropagation();
      }
    }
    window.addEventListener("keydown", escape, true);
    map.on("pm:create", onCreate);
    if (mode === "路线") map.on("click", add);
    else if (mode === "编辑节点" && target) {
      const copy = shapeLayer(target, true);
      const path = copy instanceof L.GeoJSON ? copy.getLayers()[0] : copy;
      if (path instanceof L.Circle || path instanceof L.Polyline) {
        layer.current = path.addTo(map);
        path.pm.enable({ allowSelfIntersection: false, snappable: false });
      }
    } else if (mode in shapes) {
      const shape = shapes[mode as keyof typeof shapes];
      map.pm.enableDraw(shape, {
        allowSelfIntersection: false,
        continueDrawing: false,
        snappable: false,
        ...(shape === "Line" ? { finishOn: "dblclick" as const } : {}),
        markerStyle: { icon: L.divIcon({ className: "geo-text", html: "T" }) },
      });
    }
    return () => {
      window.removeEventListener("keydown", escape, true);
      map.off("pm:create", onCreate);
      map.off("click", add);
      map.pm.disableDraw();
      if (layer.current) {
        layer.current.pm.disable();
        layer.current.remove();
        layer.current = undefined;
      }
    };
  }, [mode, target]);
  useEffect(() => {
    if (mode !== "路线") return;
    const group = L.layerGroup().addTo(ref.current!);
    if (road) L.geoJSON(road.geometry, { interactive: false }).addTo(group);
    steps.forEach(([x, y], i) =>
      L.marker([y, x], {
        interactive: false,
        icon: L.divIcon({
          className: "geo-stop",
          iconSize: [24, 24],
          html: String(i + 1),
        }),
      }).addTo(group),
    );
    return () => {
      group.remove();
    };
  }, [mode, steps, road]);
  async function plan() {
    const run = ++version.current;
    wait(true);
    say("");
    try {
      const r = await planRoute(steps, travel, endpoint);
      if (run === version.current) result(r);
    } catch {
      if (run === version.current) say("未能规划路线，请调整途经点或稍后再试");
    } finally {
      wait(false);
    }
  }
  function toolbar(
    title: string,
    visible: Place[],
    history: { undo?: () => void; redo?: () => void },
  ) {
    return (
      <div className="geo-tools">
        {tools.map(([name, Icon]) => (
          <Button
            key={name}
            size="sm"
            variant={mode === name ? "secondary" : "ghost"}
            aria-pressed={mode === name}
            onClick={() => choose(mode === name ? "选择" : name)}
          >
            <Icon />
            {name}
          </Button>
        ))}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="撤销绘制"
          disabled={mode === "路线" ? !steps.length : drawing || !history.undo}
          onClick={
            mode === "路线"
              ? () => replace(steps.slice(0, -1), [steps.at(-1)!, ...future])
              : history.undo
          }
        >
          <Undo2 />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="重做绘制"
          disabled={mode === "路线" ? !future.length : drawing || !history.redo}
          onClick={
            mode === "路线"
              ? () => replace([...steps, future[0]], future.slice(1))
              : history.redo
          }
        >
          <Redo2 />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" variant="ghost" />}>
            <Download />
            导出
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {["geojson", "kml", "gpx"].map((f) => (
              <DropdownMenuItem
                key={f}
                onClick={() =>
                  void exportGeography(title, visible, f).catch(() =>
                    say("导出失败"),
                  )
                }
              >
                {f === "geojson" ? "GeoJSON" : f.toUpperCase()}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }
  const status = (drawing || message) && (
    <div className="geo-status">
      {message ||
        (mode === "路线"
          ? "点击地图或从数据中添加途经点"
          : mode === "编辑节点"
            ? "拖动节点调整形状"
            : mode === "折线" || mode === "测距"
              ? "点击添加节点，双击或点击末端完成"
              : mode === "区域"
                ? "依次点击，回到起点闭合"
                : "在地图上绘制" + mode)}
      {target && (
        <Button
          size="sm"
          onClick={() => {
            try {
              finish({
                ...target,
                ...extract(layer.current!),
                route: undefined,
              });
            } catch {
              say("图形无效，请调整节点");
            }
          }}
        >
          保存节点
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => choose("选择")}>
        {drawing ? "取消" : "关闭"}
      </Button>
    </div>
  );
  function route(places: Place[]) {
    return (
      <div className="geo-stack">
        <strong>路线规划</strong>
        <div className="flex">
          {(["auto", "pedestrian", "bicycle"] as const).map((m, i) => (
            <Button
              key={m}
              size="sm"
              variant={travel === m ? "secondary" : "ghost"}
              onClick={() => {
                replace(steps);
                ride(m);
              }}
            >
              {["驾车", "步行", "骑行"][i]}
            </Button>
          ))}
        </div>
        {steps.map(([lng, lat], i) => (
          <div className="flex items-center gap-1" key={i}>
            {i + 1} ·{" "}
            <span className="flex-1 truncate">
              {places.find((p) => p.lat === lat && p.lng === lng)?.name ??
                position({ lat, lng } as Place)}
            </span>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="移除途经点"
              onClick={() => replace(steps.filter((_, n) => i !== n))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {steps.length < 20 && (
          <BoardSelect
            value=""
            label="已有地点"
            options={[
              { value: "", label: "从已有地点添加" },
              ...places.map((p) => ({ value: p.id, label: p.name })),
            ]}
            change={(id) => {
              const p = places.find((v) => v.id === id);
              if (p) replace([...steps, [p.lng, p.lat]]);
            }}
          />
        )}
        <small>
          {endpoint
            ? new URL(endpoint, location.href).host
            : "Valhalla 公共演示 · 仅供试用"}{" "}
          · © OpenStreetMap
          <br />
          点击规划会向该服务发送所选坐标和出行方式。
        </small>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => replace([])}>
            清空
          </Button>
          <Button size="sm" disabled={busy || steps.length < 2} onClick={plan}>
            {busy ? "规划中…" : "规划"}
          </Button>
        </div>
        {road && (
          <>
            <strong>
              {road.route.km.toFixed(2)} km ·{" "}
              {Math.ceil(road.route.seconds / 60)} 分钟
            </strong>
            <Button
              onClick={() => {
                const [lng, lat] = anchor(road.geometry);
                finish({ ...road, lng, lat });
              }}
            >
              保存路线
            </Button>
          </>
        )}
      </div>
    );
  }
  return {
    mode,
    choose,
    drawing,
    toolbar,
    status,
    route,
    tab,
    show,
    open,
    toggle,
  };
}

export function GeoStyle({
  p,
  layers,
  edit,
}: {
  p: Place;
  layers: GeoLayers;
  edit: (p: Place) => void;
}) {
  const layer = layers.find((l) => l.id === p.layerId);
  const shape = !!(p.geometry || p.radius);
  return (
    <>
      {layers.length > 0 && (
        <BoardSelect
          value={layer?.id ?? ""}
          label="所属图层"
          options={[
            { value: "", label: "默认图层" },
            ...layers.map((l) => ({
              value: l.id,
              label: l.title,
              disabled: l.locked,
              tint: l.color,
            })),
          ]}
          change={(v) => edit({ ...p, layerId: v || undefined })}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label>
          颜色{" "}
          <input
            type="color"
            value={p.color ?? layer?.color ?? "#3478eb"}
            onChange={(e) => edit({ ...p, color: e.target.value })}
          />
        </label>
        {p.color && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => edit({ ...p, color: undefined })}
          >
            跟随图层
          </Button>
        )}
        {shape ? (
          <>
            <label>
              线宽{" "}
              <input
                aria-label="线宽"
                className="w-20"
                type="range"
                min="1"
                max="12"
                value={p.weight ?? 3}
                onChange={(e) => edit({ ...p, weight: +e.target.value })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!p.dashed}
                onChange={(e) => edit({ ...p, dashed: e.target.checked })}
              />{" "}
              虚线
            </label>
            {(p.radius || p.geometry?.type.includes("Polygon")) && (
              <label>
                填充{" "}
                <input
                  className="w-20"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={p.opacity ?? 0.18}
                  onChange={(e) => edit({ ...p, opacity: +e.target.value })}
                />
              </label>
            )}
          </>
        ) : (
          <BoardSelect
            label="标记图标"
            value={p.icon ?? ""}
            options={["", "number", "star", "dot"].map((value, i) => ({
              value,
              label: ["默认图标", "编号", "★", "●"][i],
            }))}
            change={(s) =>
              edit({ ...p, icon: (s || undefined) as Place["icon"] })
            }
          />
        )}
      </div>
    </>
  );
}

function LayerRow({
  l,
  update,
  raise,
  remove,
}: {
  l: Layer;
  update?: (p: Partial<Layer>) => void;
  raise?: () => void;
  remove: () => void;
}) {
  const [title, set] = useState(l.title);
  useEffect(() => set(l.title), [l.title]);
  return (
    <div className="flex items-center gap-1">
      <input
        aria-label="图层颜色"
        type="color"
        disabled={!update}
        value={l.color}
        onChange={(e) => update?.({ color: e.target.value })}
      />
      <Input
        className="min-w-0 flex-1"
        aria-label="图层名称"
        value={title}
        disabled={!update}
        maxLength={80}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => {
          if (title.trim() && title.trim() !== l.title)
            update?.({ title: title.trim() });
          else set(l.title);
        }}
      />
      {update && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={l.hidden ? "显示图层" : "隐藏图层"}
            onClick={() => update({ hidden: !l.hidden })}
          >
            {l.hidden ? <EyeOff /> : <Eye />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={l.locked ? "解锁图层" : "锁定图层"}
            onClick={() => update({ locked: !l.locked })}
          >
            {l.locked ? <Lock /> : <Unlock />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上移图层"
            disabled={!raise}
            onClick={raise}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="删除图层"
            disabled={l.locked}
            onClick={remove}
          >
            <Trash2 />
          </Button>
        </>
      )}
    </div>
  );
}
export function GeoPanel({
  editor,
  places,
  active,
  children,
  layers,
  update,
  edit,
  map,
}: {
  editor: ReturnType<typeof useGeoEditor>;
  places: MapPoint[];
  active?: MapPoint;
  children: (points: MapPoint[]) => ReactNode;
  layers: GeoLayers;
  update?: (layers: GeoLayers) => void;
  edit?: (p: Place) => void;
  map: RefObject<L.Map | undefined>;
}) {
  const { open, toggle, tab, show } = editor;
  const [scope, filter] = useState(false),
    [bounds, view] = useState<L.LatLngBounds>(),
    [region, inside] = useState<string>();
  useEffect(() => {
    const m = map.current;
    if (!scope || !m) return;
    function refresh() {
      view(m!.getBounds());
    }
    refresh();
    m.on("moveend", refresh);
    return () => {
      m.off("moveend", refresh);
    };
  }, [scope, map]);
  const area = places.find((p) => p.id === region);
  const ids = area ? new Set(analyzePlace(area, places).inside) : undefined;
  const list = places.filter(
    (p) =>
      (!ids || ids.has(p.id)) &&
      (!scope || !bounds || bounds.contains([p.lat, p.lng])),
  );
  const locked = layers.find((l) => l.id === active?.layerId)?.locked;
  const [width, size] = useState(346),
    [height, level] = useState(1);
  const panel = useRef<HTMLElement>(null);
  const route = editor.mode === "路线";
  if (!open)
    return (
      <Button
        className="geo-reopen"
        size="sm"
        variant="secondary"
        onClick={() => toggle(true)}
      >
        <Layers />
        地点列表 · {places.length}
      </Button>
    );
  return (
    <section
      className="geo-panel"
      ref={panel}
      style={{ width }}
      data-height={height}
    >
      <div
        className="geo-divider"
        role="separator"
        aria-label="地点列表宽度"
        tabIndex={0}
        aria-valuenow={width}
        aria-valuemin={300}
        aria-valuemax={510}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            size(
              Math.max(
                300,
                Math.min(510, width + (e.key === "ArrowLeft" ? 16 : -16)),
              ),
            );
        }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            size(
              Math.min(
                510,
                Math.max(
                  300,
                  panel.current!.getBoundingClientRect().right - e.clientX,
                ),
              ),
            );
        }}
      />
      <div className="geo-inner">
        <button
          className="geo-handle"
          aria-label="调整地点列表高度"
          onClick={(e) => {
            if (!e.detail) level((height + 1) % 3);
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.dataset.y = String(e.clientY);
          }}
          onPointerUp={(e) => {
            const d = Number(e.currentTarget.dataset.y) - e.clientY;
            if (Math.abs(d) <= 18) level((height + 1) % 3);
            else {
              level(Math.max(0, Math.min(2, height + Math.sign(d))));
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
        />
        <div className="geo-tabs">
          {["图层", "数据", "属性"].map((t) => (
            <Button
              key={t}
              variant={tab === t ? "secondary" : "ghost"}
              disabled={route && t !== "属性"}
              size="sm"
              onClick={() => show(t)}
            >
              {t}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="收起地点列表"
            onClick={() => toggle(false)}
          >
            <PanelRightClose />
          </Button>
        </div>
        {route ? (
          editor.route(places)
        ) : tab === "图层" ? (
          <div className="geo-stack">
            <strong>默认图层</strong>
            {layers.map((l, i) => (
              <LayerRow
                key={l.id}
                l={l}
                update={
                  update
                    ? (p) =>
                        update(
                          layers.map((v) => (v === l ? { ...v, ...p } : v)),
                        )
                    : undefined
                }
                raise={
                  i
                    ? () => {
                        const next = layers.slice();
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        update?.(next);
                      }
                    : undefined
                }
                remove={() => {
                  if (
                    window.confirm(
                      "删除图层后，图形将归入默认图层并显示。继续吗？",
                    )
                  )
                    update?.(layers.filter((v) => v !== l));
                }}
              />
            ))}
            {update && (
              <Button
                size="sm"
                variant="outline"
                disabled={layers.length >= 64}
                onClick={() =>
                  update([
                    ...layers,
                    {
                      id: crypto.randomUUID(),
                      title: "图层 " + (layers.length + 1),
                      color: "#2288dd",
                    },
                  ])
                }
              >
                <Plus />
                新建图层
              </Button>
            )}
          </div>
        ) : tab === "属性" ? (
          <div className="geo-stack">
            {active ? (
              <>
                <strong>{active.name}</strong>
                <span>{active.note || active.address}</span>
                <span>{metrics(active, places)}</span>
                {analyzePlace(active, places).inside && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      inside(active.id);
                      show("数据");
                    }}
                  >
                    查看区域内地点
                  </Button>
                )}
                {locked
                  ? "图层已锁定"
                  : edit && (
                      <>
                        <Button size="sm" onClick={() => edit(active)}>
                          编辑属性
                        </Button>
                        {(active.geometry || active.radius) &&
                          !active.route && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => editor.choose("编辑节点", active)}
                            >
                              编辑节点
                            </Button>
                          )}
                      </>
                    )}
              </>
            ) : (
              "在地图上选择地点或图形"
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between px-3 py-2">
              <span>地点列表 · {list.length}</span>
              <label>
                <input
                  type="checkbox"
                  checked={scope}
                  onChange={(e) => filter(e.target.checked)}
                />{" "}
                仅当前范围
              </label>
            </div>
            {area && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => inside(undefined)}
              >
                取消区域筛选 · {area.name}
              </Button>
            )}
            {children(list)}
          </>
        )}
      </div>
    </section>
  );
}
