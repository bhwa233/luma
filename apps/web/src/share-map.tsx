import { FieldSelect } from "./BoardSelect";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, useMemo } from "react";
import L from "leaflet";
import {
  useMapWheel,
  paint,
  locate,
  point,
  position,
  color,
  PlaceList,
  filterPlaces,
} from "./mapLayer";
import type { PublicMap, MapPoint } from "@luma/contracts";
import "./share-map.css";
const en = document.documentElement.lang === "en";
export function SharedMap({
  data,
  focus,
  onPick,
  categoryPicker,
  compact = false,
}: {
  compact?: boolean;
  categoryPicker?: (
    categories: string[],
    value: string,
    change: (v: string) => void,
  ) => React.ReactNode;
  data: PublicMap;
  focus?: string;
  onPick?: (p: MapPoint) => void;
}) {
  const [reveal, setReveal] = useState(false);
  const [list, listOnly] = useState(false);
  const { title, places, options, style } = data;
  const [text, query] = useState(""),
    [category, pick] = useState(""),
    [selected, show] = useState<MapPoint>(),
    [wide, expand] = useState(false),
    [failed, fail] = useState(false),
    [copied, copy] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    ref = useRef<L.Map>();
  const visible = useMemo(
    () => filterPlaces(places, text, category),
    [places, text, category],
  );
  function jump(p: MapPoint) {
    listOnly(false);
    copy(false);
    show(p);
    onPick?.(p);
    ref.current?.setView(point(p), Math.max(15, ref.current.getZoom()), {
      animate: false,
    });
  }
  useEffect(() => {
    const map = L.map(host.current!, {
      scrollWheelZoom: false,
      zoomControl: false,
    });
    ref.current = map;
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      // Public pages default to no-referrer. OSM requires the site origin, never the share URL.
      referrerPolicy: "strict-origin",
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    })
      .on("tileerror", () => fail(true))
      .on("tileload", () => fail(false))
      .addTo(map);
    map.on("click", () => show(undefined));
    const observer = new ResizeObserver(() =>
      map.invalidateSize({ animate: false }),
    );
    observer.observe(host.current!);
    return () => {
      map.remove();
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    const map = ref.current!;
    show(undefined);
    if (style.center && !text && !category)
      map.setView([style.center[0], style.center[1]], style.center[2]);
    else if (visible.length || !places.length) locate(map, visible);
  }, [visible]);
  useEffect(
    () => paint(ref.current!, visible, style, selected?.id ?? "", jump),
    [visible, selected],
  );
  useMapWheel(ref, wide);
  useEffect(() => {
    if (!wide) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [wide]);
  useEffect(() => {
    const p = visible.find((p) => p.id === focus);
    if (p && p.id !== selected?.id) jump(p);
  }, [focus]);
  const categories = [
    ...new Set(places.map((p) => p.category).filter(Boolean)),
  ];
  return (
    <div
      className={
        "place-card" + (list ? " wb-list-only" : "") + (wide ? " is-wide" : "")
      }
    >
      <div className="place-heading">
        <strong>{title}</strong>
        <span>
          {visible.length} / {places.length}
        </span>
        <button onClick={() => locate(ref.current!, visible)}>
          {en ? "Fit" : "全览"}
        </button>
        {options.download && (
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(visible)], {
                  type: "application/json",
                }),
              );
              a.download = title + ".json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            }}
          >
            {en ? "Download" : "下载"}
          </button>
        )}
        {onPick && (
          <button onClick={() => listOnly(!list)}>
            {list ? (en ? "View map" : "查看地图") : en ? "Places" : "地点列表"}
          </button>
        )}
        <button onClick={() => expand(!wide)}>
          {wide ? (en ? "Exit" : "退出全屏") : en ? "Full screen" : "全屏"}
        </button>
      </div>
      <div className="place-filters">
        <input
          type="search"
          placeholder={en ? "Find places" : "搜索地点、地址、备注"}
          value={text}
          onChange={(e) => query(e.target.value)}
        />
        {!!categories.length &&
          (categoryPicker ? (
            categoryPicker(
              categories.filter((c): c is string => !!c),
              category,
              pick,
            )
          ) : (
            <FieldSelect
              aria-label={en ? "Category" : "分类"}
              value={category}
              change={(nextValue) => pick(nextValue)}
            >
              <option value="">{en ? "All" : "全部分类"}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </FieldSelect>
          ))}
      </div>
      <div
        className="place-stage"
        style={list ? { display: "none" } : undefined}
      >
        <div
          ref={host}
          className="place-surface"
          data-wheel-label={
            en
              ? "Click the map to zoom with the wheel"
              : "点击地图后可用滚轮缩放"
          }
        />
        {failed && !selected && (
          <div className="place-hint">
            {en
              ? "Tiles unavailable. See list below."
              : "底图加载失败，仍可查看地点列表"}
          </div>
        )}
      </div>
      {selected && !list && (
        <div className="public-poi">
          <button style={{ float: "right" }} onClick={() => show(undefined)}>
            {en ? "Close" : "关闭"}
          </button>
          <strong>{selected.name}</strong> · {selected.category}{" "}
          <div>{selected.address}</div>
          <div>{selected.note}</div>
          {selected.info?.map(([k, v], i) => (
            <div key={i}>
              {k} · {v}
            </div>
          ))}
          <div>{position(selected)}</div>
          <div className="poi-actions">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(position(selected));
                  copy(true);
                } catch {
                  window.prompt("WGS84", position(selected));
                }
              }}
            >
              {copied
                ? en
                  ? "Copied"
                  : "已复制"
                : en
                  ? "Copy coordinates"
                  : "复制坐标"}
            </button>
            {options.navigation !== false && (
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={
                  "https://www.google.com/maps/search/?api=1&query=" +
                  encodeURIComponent(position(selected))
                }
              >
                Google Maps ↗
              </a>
            )}
          </div>
        </div>
      )}
      {compact && !wide && !text && !category && (
        <button
          className="place-reveal"
          aria-expanded={reveal}
          onClick={() => setReveal(!reveal)}
        >
          {reveal
            ? en
              ? "Hide places"
              : "收起地点列表"
            : en
              ? "Show places"
              : "查看地点列表"}{" "}
          · {visible.length}
        </button>
      )}
      {(!compact || wide || reveal || text || category) && (
        <PlaceList
          selected={selected?.id ?? ""}
          places={visible}
          empty={
            <div className="place-row">{en ? "No places" : "暂无匹配地点"}</div>
          }
          render={(p, i) => (
            <button
              className="place-row"
              key={p.id}
              aria-pressed={p === selected}
              onClick={() => jump(p)}
            >
              <span
                className="place-number"
                style={{ background: color(p.category) }}
              >
                {i + 1}
              </span>
              <span>
                {p.name}
                <small>
                  {[p.category, p.address || p.note || position(p)]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </button>
          )}
        />
      )}
    </div>
  );
}
for (const el of document.querySelectorAll<HTMLElement>(
  ".published-map[data-places]",
)) {
  const data = JSON.parse(el.dataset.places!);
  el.removeAttribute("data-places");
  createRoot(el).render(
    <SharedMap data={data} compact={!!el.closest(".with-grids")} />,
  );
}
