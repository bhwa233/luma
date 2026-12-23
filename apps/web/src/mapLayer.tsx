import L from "leaflet";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MapPoint, MapStyle } from "@luma/contracts";
import "leaflet/dist/leaflet.css";
import "./map.css";
// Bind after Leaflet mounts. Capture clicks on markers and controls too.
export function useMapWheel(
  ref: { readonly current?: L.Map | null },
  expanded: boolean,
) {
  useEffect(() => {
    const map = ref.current!;
    const host = map.getContainer();
    let timer: number | undefined;
    function clearHint() {
      window.clearTimeout(timer);
      delete host.dataset.wheelHint;
    }
    function activate() {
      clearHint();
      map.scrollWheelZoom.enable();
    }
    function reset() {
      clearHint();
      map.scrollWheelZoom.disable();
    }
    function hint() {
      if (map.scrollWheelZoom.enabled()) return;
      host.dataset.wheelHint = "true";
      window.clearTimeout(timer);
      timer = window.setTimeout(clearHint, 1400);
    }
    if (expanded) {
      activate();
      return reset;
    }
    host.addEventListener("click", activate, true);
    host.addEventListener("mouseleave", reset);
    host.addEventListener("wheel", hint, { passive: true });
    return () => {
      reset();
      host.removeEventListener("click", activate, true);
      host.removeEventListener("mouseleave", reset);
      host.removeEventListener("wheel", hint);
    };
  }, [ref, expanded]);
}

export const point = (p: MapPoint): L.LatLngTuple => [p.lat, p.lng];
export const position = (p: MapPoint) =>
  p.lat.toFixed(6) + ", " + p.lng.toFixed(6);
export function locate(map: L.Map, ps: MapPoint[]) {
  if (ps.length)
    map.fitBounds(ps.map(point), {
      paddingTopLeft: [44, 92],
      paddingBottomRight: [46, 38],
      maxZoom: 16,
      animate: false,
    });
  else map.setView([30.246, 120.142], 13);
}
export function color(category?: string) {
  let hash = 0;
  for (const c of category ?? "") hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return category ? "hsl(" + (hash % 360) + " 64% 41%)" : "var(--blue)";
}
export function icon(
  n: number,
  active = false,
  p?: MapPoint,
  style?: MapStyle,
) {
  const label = !n
    ? "+"
    : style?.icon === "star"
      ? "★"
      : style?.icon === "dot"
        ? "●"
        : n;
  return L.divIcon({
    className: "luma-pin" + (active ? " selected" : ""),
    html:
      '<b style="background:' +
      color(p?.category) +
      '"><span>' +
      label +
      "</span></b>",
    iconSize: [32, 32],
    iconAnchor: [16, 34],
  });
}
export function paint(
  map: L.Map,
  places: MapPoint[],
  style: MapStyle,
  selected: string,
  click: (p: MapPoint) => void,
  drag?: (p: MapPoint) => void,
) {
  const layer = L.layerGroup().addTo(map);
  function draw() {
    layer.clearLayers();
    const bounds = map.getBounds().pad(0.12),
      buckets = new Map<string, MapPoint[]>();
    for (const p of places) {
      if (!bounds.contains(point(p))) continue;
      const { x, y } = map.project(point(p));
      const key =
        style.cluster === false || map.getZoom() >= 19 || p.id === selected
          ? "p" + p.id
          : Math.floor(x / 54) + ":" + Math.floor(y / 54);
      const list = buckets.get(key) ?? [];
      list.push(p);
      buckets.set(key, list);
    }
    for (const group of buckets.values()) {
      const p = group[0];
      if (group.length > 1) {
        const box = L.latLngBounds(group.map(point));
        L.marker(box.getCenter(), {
          icon: L.divIcon({
            className: "map-cluster",
            html: String(group.length),
            iconSize: [40, 40],
          }),
        })
          .addTo(layer)
          .on("click", () =>
            map.setView(box.getCenter(), Math.min(19, map.getZoom() + 2)),
          );
        continue;
      }
      const marker = L.marker(point(p), {
        icon: icon(places.indexOf(p) + 1, selected === p.id, p, style),
        title: p.name,
        draggable: !!drag,
        autoPanOnFocus: false,
        zIndexOffset: p.id === selected ? 1000 : 0,
      }).addTo(layer);
      marker.on("click", () => click(p));
      if (drag)
        marker.on("dragend", () => {
          const ll = marker.getLatLng().wrap();
          marker.setLatLng(point(p));
          drag({
            ...p,
            lat: +ll.lat.toFixed(6),
            lng: +ll.lng.toFixed(6),
            osm: undefined,
          });
        });
    }
  }
  draw();
  map.on("moveend resize", draw);
  return () => {
    map.off("moveend resize", draw);
    layer.remove();
  };
}
export function PlaceList({
  places,
  selected,
  render,
  empty,
}: {
  places: MapPoint[];
  selected: string;
  render: (p: MapPoint, i: number) => ReactNode;
  empty?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [start, set] = useState(0);
  useEffect(() => {
    const i = places.findIndex((p) => p.id === selected);
    if (ref.current) ref.current.scrollTop = Math.max(0, i - 1) * 58;
  }, [selected, places.length]);
  const first = Math.max(0, Math.min(places.length - 10, start - 3));
  return (
    <div
      className="place-list"
      ref={ref}
      onScroll={(e) => set(Math.floor(e.currentTarget.scrollTop / 58))}
    >
      {!places.length && empty}
      <div
        style={{
          paddingTop: first * 58,
          paddingBottom: Math.max(0, places.length - first - 16) * 58,
        }}
      >
        {places.slice(first, first + 16).map((p, i) => render(p, i + first))}
      </div>
    </div>
  );
}
export function filterPlaces(
  places: MapPoint[],
  text: string,
  category: string,
) {
  const q = text.trim().toLowerCase();
  return places.filter(
    (p) =>
      (!category || p.category === category) &&
      [
        p.name,
        p.address,
        p.note,
        p.category,
        ...(p.info ?? []).map((a) => a[1]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
}
