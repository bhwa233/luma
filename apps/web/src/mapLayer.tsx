import { Button } from "./ui/button";
import L from "leaflet";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MapPoint, MapStyle } from "@luma/contracts";
import "leaflet/dist/leaflet.css";
import "./map.css";
// Bind after Leaflet mounts. Capture clicks on markers and controls too.
export function useMapGestures(
  ref: { readonly current?: L.Map | null },
  expanded: boolean,
  embedded = false,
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
    map.dragging.enable();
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

  // Only a note needs a reading mode. Set touch-action before contact;
  // changing it after pointerdown cannot redirect an in-flight gesture.
  useEffect(() => {
    if (!embedded || expanded) return;
    const map = ref.current!;
    const host = map.getContainer();
    let start: PointerEvent | undefined;
    let timer: number | undefined;
    let hinted = false;
    function clear() {
      start = undefined;
      clearTimeout(timer);
      delete host.dataset.touchHint;
    }
    function outside(e: PointerEvent) {
      if (e.composedPath().includes(host)) return;
      clear();
      host.dataset.reading = "true";
    }
    function begin(e: PointerEvent) {
      if (!host.dataset.reading) return;
      if (e.pointerType !== "touch") {
        map.dragging.enable();
        clear();
        return;
      }
      map.dragging.disable();
      if (e.isPrimary) start = e;
      else clear();
    }
    function move(e: PointerEvent) {
      if (
        !start ||
        hinted ||
        start.pointerId !== e.pointerId ||
        Math.abs(e.clientY - start.clientY) < 6
      )
        return;
      hinted = true;
      host.dataset.touchHint = "true";
      timer = window.setTimeout(clear, 1600);
    }
    function tap() {
      if (!start) return;
      clear();
      delete host.dataset.reading;
      map.dragging.enable();
    }
    host.dataset.reading = "true";
    document.addEventListener("pointerdown", outside, true);
    host.addEventListener("pointerdown", begin, true);
    host.addEventListener("pointermove", move, true);
    host.addEventListener("click", tap, true);
    return () => {
      clear();
      delete host.dataset.reading;
      document.removeEventListener("pointerdown", outside, true);
      host.removeEventListener("pointerdown", begin, true);
      host.removeEventListener("pointermove", move, true);
      host.removeEventListener("click", tap, true);
      if (ref.current === map) map.dragging.enable();
    };
  }, [ref, expanded, embedded]);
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
type View = { center: L.LatLng; zoom: number };
const en = () => document.documentElement.lang === "en";
function bucketKey(map: L.Map, p: MapPoint, style: MapStyle, zoom: number) {
  if (style.cluster === false && zoom < 19) return p.lat + ":" + p.lng;
  const { x, y } = map.project(point(p), zoom),
    cell = zoom >= 19 ? 24 : 54;
  return Math.floor(x / cell) + ":" + Math.floor(y / cell);
}
export function focusPlace(
  map: L.Map,
  p: MapPoint,
  places: MapPoint[],
  style: MapStyle,
) {
  const zoom = map.getZoom(),
    limit = Math.min(19, map.getMaxZoom());
  const key = bucketKey(map, p, style, zoom);
  let nearby = places.filter(
    (q) =>
      (q.lat !== p.lat || q.lng !== p.lng) &&
      bucketKey(map, q, style, zoom) === key,
  );
  for (let z = zoom + 1; nearby.length && z <= limit; z++) {
    const next = bucketKey(map, p, style, z);
    nearby = nearby.filter((q) => bucketKey(map, q, style, z) === next);
    if (!nearby.length) {
      map.setView(point(p), z, { animate: false });
      return;
    }
  }

  const xy = map.latLngToContainerPoint(point(p)),
    size = map.getSize();
  if (xy.x < 32 || xy.x > size.x - 32 || xy.y < 78 || xy.y > size.y - 36)
    map.panTo(point(p), { animate: false });
}
export function usePoi(
  ref: { readonly current?: L.Map },
  scope: string,
  selected: string,
  choose: (p?: MapPoint) => void,
  wide: boolean,
  exit: () => void,
  blocked = false,
) {
  const [history, remember] = useState<View[]>([]);
  const [group, setGroup] = useState<MapPoint[]>([]);
  const [more, expand] = useState(false);
  const current = useRef({ choose, exit });
  current.current = { choose, exit };
  useEffect(() => {
    remember([]);
    setGroup([]);
  }, [scope]);
  useEffect(() => {
    expand(false);
  }, [selected]);
  function close() {
    const host = ref.current?.getContainer();
    const card = host?.closest(".place-card");
    if (
      card?.contains(document.activeElement) &&
      document.activeElement?.closest(".poi-group,.poi-detail")
    ) {
      const el = card.querySelector<HTMLElement>(
        ".luma-pin.selected,.map-cluster.selected",
      );
      host?.focus({ preventScroll: true });
      if (el) {
        const label = el.getAttribute("aria-label");
        requestAnimationFrame(() => {
          Array.from(
            card.querySelectorAll<HTMLElement>(".luma-pin,.map-cluster"),
          )
            .find((el) => el.getAttribute("aria-label") === label)
            ?.focus({ preventScroll: true });
        });
      }
    }
    setGroup([]);
    current.current.choose();
  }
  useEffect(() => {
    const map = ref.current!,
      host = map.getContainer().closest(".place-card")!;
    function clear() {
      if (!blocked) close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || blocked || e.defaultPrevented) return;
      if (
        !wide &&
        !host.matches(":hover") &&
        !host.contains(document.activeElement)
      )
        return;
      if (document.querySelector(".place-card.is-wide") && !wide) return;
      if (host.querySelector(".poi-hover:not([hidden])")) {
        host.dispatchEvent(new Event("poi-hide"));
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (more) expand(false);
      else if (group.length || selected) clear();
      else if (wide) current.current.exit();
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    map.on("click", clear);
    window.addEventListener("keydown", escape, true);
    return () => {
      map.off("click", clear);
      window.removeEventListener("keydown", escape, true);
    };
  }, [selected, wide, blocked, group.length, more]);
  function cluster(items: MapPoint[]) {
    const map = ref.current!,
      bounds = L.latLngBounds(items.map(point)),
      zoom = map.getZoom();
    const limit = Math.min(map.getMaxZoom(), 19);
    // Stop at the first scale where the group separates, not a fixed zoom increment.
    let z = zoom;
    const a = bounds.getNorthWest(),
      b = bounds.getSouthEast();
    while (z < limit && map.project(a, z).distanceTo(map.project(b, z)) < 76)
      z++;
    current.current.choose();
    if (
      map.project(a, z).distanceTo(map.project(b, z)) < 36 ||
      (z === zoom && zoom >= limit)
    ) {
      setGroup(items);
      return;
    }
    setGroup([]);
    remember((h) => [...h.slice(-19), { center: map.getCenter(), zoom }]);
    map.setView(bounds.getCenter(), Math.min(limit, Math.max(zoom + 1, z)), {
      animate: false,
    });
  }
  const back = history.at(-1);
  return {
    cluster,
    close,
    more,
    expand,
    reset: () => {
      close();
      remember([]);
    },
    dismissGroup: () => setGroup([]),
    overlay: group.length ? (
      <div
        className="poi-group"
        role="dialog"
        aria-label={en() ? "Nearby places" : "附近地点"}
      >
        <div>
          <strong>
            {group.length} {en() ? "places" : "个地点"}
          </strong>
          <Button size="sm" variant="ghost" onClick={() => setGroup([])}>
            {en() ? "Close" : "关闭"}
          </Button>
        </div>
        {group.map((p) => (
          <Button
            key={p.id}
            variant="ghost"
            onClick={() => {
              setGroup([]);
              current.current.choose(p);
            }}
          >
            <b>{p.name}</b>
            <small>{p.category || p.address}</small>
          </Button>
        ))}
      </div>
    ) : back ? (
      <Button
        className="poi-back"
        variant="outline"
        size="sm"
        onClick={() => {
          close();
          remember((h) => h.slice(0, -1));
          ref.current?.setView(back.center, back.zoom, { animate: false });
        }}
      >
        {en() ? "← Previous area" : "← 返回上一范围"}
      </Button>
    ) : null,
  };
}

export function paint(
  map: L.Map,
  places: MapPoint[],
  style: MapStyle,
  selected: string,
  click: (p: MapPoint) => void,
  cluster: (items: MapPoint[]) => void,
  drag?: (p: MapPoint) => void,
) {
  const layer = L.layerGroup().addTo(map),
    host = map.getContainer(),
    stage = host.parentElement!,
    card = stage.parentElement!;
  const preview = document.createElement("div");
  preview.id = "poi-preview-" + L.Util.stamp(host);
  preview.className = "poi-hover";
  preview.hidden = true;
  preview.role = "tooltip";
  stage.appendChild(preview);
  const numbers = new Map(places.map((p, i) => [p.id, i + 1]));
  const markers = new Map<string, HTMLElement>();
  let timer: number | undefined,
    active: HTMLElement | undefined,
    row: HTMLElement | undefined;
  function hide() {
    clearTimeout(timer);
    preview.hidden = true;
    active?.removeAttribute("aria-describedby");
    active?.classList.remove("poi-hot");
    row?.classList.remove("poi-hot");
    active = row = undefined;
  }
  function leave() {
    clearTimeout(timer);
    timer = window.setTimeout(hide, 150);
  }
  preview.onmouseenter = () => clearTimeout(timer);
  preview.onmouseleave = leave;
  function enter(el: HTMLElement, items: MapPoint[], instant: boolean) {
    hide();
    active = el;
    el.classList.add("poi-hot");
    const p = items[0];
    if (items.length === 1) {
      row =
        card.querySelector<HTMLElement>(
          '[data-place-index="' + numbers.get(p.id) + '"]',
        ) ?? undefined;
      row?.classList.add("poi-hot");
    }
    if (selected || drag || stage.querySelector(".poi-group")) return;
    function show() {
      preview.replaceChildren();
      function line(tag: string, value?: string) {
        if (!value) return;
        const part = document.createElement(tag);
        part.textContent = value;
        preview.appendChild(part);
      }
      if (items.length === 1) {
        line("strong", p.name);
        line("small", p.category);
        line("div", p.address);
        line("div", p.note || p.info?.find(([, v]) => v)?.join(" · "));
      } else {
        line("strong", items.length + (en() ? " places" : " 个地点"));
        items.slice(0, 4).forEach((x) => line("div", x.name));
        if (items.length > 4)
          line(
            "small",
            en()
              ? "+" + (items.length - 4) + " more"
              : "还有 " + (items.length - 4) + " 个地点",
          );
        line("small", en() ? "Click to expand" : "点击展开");
      }
      preview.hidden = false;
      el.setAttribute("aria-describedby", preview.id);
      const rect = el.getBoundingClientRect(),
        base = stage.getBoundingClientRect(),
        x = rect.left - base.left,
        y = rect.top - base.top;
      const w = preview.offsetWidth,
        h = preview.offsetHeight;
      const left =
        x + rect.width + 6 + w < base.width ? x + rect.width + 6 : x - w - 6;
      preview.style.left =
        Math.max(6, Math.min(base.width - w - 6, left)) + "px";
      preview.style.top =
        Math.max(
          6,
          Math.min(
            base.height - h - 6,
            y +
              (left < 0 && x < w
                ? y > h
                  ? -h - 6
                  : rect.height + 6
                : -h / 2 + 14),
          ),
        ) + "px";
    }
    if (instant) show();
    else timer = window.setTimeout(show, 200);
  }
  function highlight(e: Event) {
    const item = (e.target as Element).closest<HTMLElement>(
      "[data-place-index]",
    );
    if (!item) return;
    hide();
    active = markers.get(places[Number(item.dataset.placeIndex) - 1]?.id);
    active?.classList.add("poi-hot");
  }
  function out(e: Event) {
    if ((e.target as Element).closest("[data-place-index]")) hide();
  }
  function draw() {
    hide();
    markers.clear();
    layer.clearLayers();
    const bounds = map.getBounds().pad(0.12),
      buckets = new Map<string, MapPoint[]>();
    for (const p of places) {
      if (!bounds.contains(point(p))) continue;
      const key = bucketKey(map, p, style, map.getZoom());
      const items = buckets.get(key) ?? [];
      items.push(p);
      buckets.set(key, items);
    }
    let first = true;
    for (const items of buckets.values()) {
      const p = items[0],
        many = items.length > 1,
        activeGroup = items.some((v) => v.id === selected);
      const marker = L.marker(
        many ? L.latLngBounds(items.map(point)).getCenter() : point(p),
        {
          icon: many
            ? L.divIcon({
                className: "map-cluster" + (activeGroup ? " selected" : ""),
                html: String(items.length),
                iconSize: [40, 40],
              })
            : icon(numbers.get(p.id)!, activeGroup, p, style),
          draggable: !many && !!drag,
          autoPanOnFocus: false,
          zIndexOffset: activeGroup ? 1000 : 0,
        },
      ).addTo(layer);
      const el = marker.getElement()!;
      items.forEach((v) => markers.set(v.id, el));
      el.setAttribute(
        "aria-label",
        many ? items.length + (en() ? " places" : " 个地点") : p.name,
      );
      el.tabIndex = first ? 0 : -1;
      first = false;
      el.onkeydown = (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.stopPropagation();
          e.preventDefault();
          const pins = Array.from(
            host.querySelectorAll<HTMLElement>(
              ".luma-pin[role=button],.map-cluster[role=button]",
            ),
          );
          const next =
            pins[
              (pins.indexOf(el) +
                (e.key === "ArrowLeft" ? -1 : 1) +
                pins.length) %
                pins.length
            ];
          if (next) {
            el.tabIndex = -1;
            next.tabIndex = 0;
            next.focus({ preventScroll: true });
          }
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          marker.fire("click");
          requestAnimationFrame(() => {
            const target = card.querySelector<HTMLElement>(
              ".poi-group button,.poi-title button:last-child,.poi-back",
            );
            target?.focus({ preventScroll: true });
          });
        }
      };
      el.onpointerenter = (e) => {
        if (e.pointerType !== "touch" && !e.buttons) enter(el, items, false);
      };
      el.onpointerleave = leave;
      el.onfocus = () => {
        if (el.matches(":focus-visible")) enter(el, items, true);
      };
      el.onblur = leave;
      marker.on("click", () => {
        hide();
        if (many) cluster(items);
        else click(p);
      });
      if (drag && !many)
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
  map.on("movestart zoomstart", hide);
  map.on("moveend resize", draw);
  card.addEventListener("poi-hide", hide);
  card.addEventListener("mouseover", highlight);
  card.addEventListener("mouseout", out);
  card.addEventListener("focusin", highlight);
  card.addEventListener("focusout", out);
  return () => {
    hide();
    preview.remove();
    card.removeEventListener("poi-hide", hide);
    card.removeEventListener("mouseover", highlight);
    card.removeEventListener("mouseout", out);
    card.removeEventListener("focusin", highlight);
    card.removeEventListener("focusout", out);
    map.off("movestart zoomstart", hide);
    map.off("moveend resize", draw);
    layer.remove();
  };
}
export function PoiDetail({
  p,
  ui,
  navigation = true,
  edit,
  open,
  locate,
}: {
  p: MapPoint;
  ui: ReturnType<typeof usePoi>;
  navigation?: boolean;
  edit?: () => void;
  open?: () => void;
  locate: () => void;
}) {
  const [copied, set] = useState(""),
    touch = useRef<number>();
  const english = en();
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      set(value);
    } catch {
      window.prompt(english ? "Copy" : "复制", value);
    }
  };
  const label = (zh: string, eng: string) => (english ? eng : zh);
  return (
    <section
      className={"public-poi poi-detail" + (ui.more ? " poi-more" : "")}
      aria-label={label("地点详情", "Place details")}
      onTouchStart={(e) => {
        touch.current =
          e.currentTarget.scrollTop <= 0 && e.touches.length === 1
            ? e.touches[0].clientY
            : undefined;
      }}
      onTouchEnd={(e) => {
        if (touch.current === undefined) return;
        const d = e.changedTouches[0].clientY - touch.current;
        if (d < -46) ui.expand(true);
        if (d > 56) {
          if (ui.more) ui.expand(false);
          else ui.close();
        }
        touch.current = undefined;
      }}
    >
      <div className="poi-title">
        <strong
          onClick={() => {
            if (matchMedia("(max-width:760px)").matches) ui.expand(!ui.more);
          }}
        >
          {p.name}
        </strong>
        <small>{p.category}</small>
        <Button
          variant="ghost"
          size="sm"
          className="poi-toggle"
          aria-expanded={ui.more}
          onClick={() => ui.expand(!ui.more)}
        >
          {ui.more ? label("收起", "Collapse") : label("详情", "Details")}
        </Button>
        <Button variant="ghost" size="sm" onClick={ui.close}>
          {label("关闭", "Close")}
        </Button>
      </div>
      {p.address && <div>{p.address}</div>}
      {p.note && <div className="poi-note">{p.note}</div>}
      <div className="poi-info">
        {p.info
          ?.filter(([, v]) => v)
          .map(([k, v], i) => (
            <div key={i}>
              {k} · {v}
            </div>
          ))}
        <small>{position(p)}</small>
      </div>
      <div className="poi-actions">
        {navigation && (
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              encodeURIComponent(position(p))
            }
          >
            {label("导航", "Navigate")} ↗
          </a>
        )}
        {p.address && (
          <Button size="sm" variant="ghost" onClick={() => copy(p.address)}>
            {copied === p.address
              ? label("已复制", "Copied")
              : label("复制地址", "Copy address")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => copy(position(p))}>
          {copied === position(p)
            ? label("已复制", "Copied")
            : label("复制坐标", "Copy coordinates")}
        </Button>
        <Button variant="ghost" size="sm" onClick={locate}>
          {label("定位", "Locate")}
        </Button>
        {open && (
          <Button size="sm" variant="outline" onClick={open}>
            {label("查看记录", "View record")}
          </Button>
        )}
        {edit && (
          <Button size="sm" variant="outline" onClick={edit}>
            {label("编辑", "Edit")}
          </Button>
        )}
      </div>
    </section>
  );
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
    const el = ref.current;
    if (!el) return;
    if (i < 0) {
      if (!selected && el.scrollTop > places.length * 58) el.scrollTop = 0;
      return;
    }
    if (i * 58 < el.scrollTop || (i + 1) * 58 > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, i - 1) * 58;
  }, [selected, places.length]);
  const [size, resize] = useState(16);
  useEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() =>
      resize(Math.max(16, Math.ceil(el.clientHeight / 58) + 6)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const first = Math.max(0, Math.min(places.length - 10, start - 3));
  return (
    <div
      className="place-list"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const el = e.currentTarget,
          index = Number(
            (e.target as Element).closest<HTMLElement>("[data-place-index]")
              ?.dataset.placeIndex,
          );
        if (!index) return;
        e.preventDefault();
        e.stopPropagation();
        const next = index + (e.key === "ArrowDown" ? 1 : -1);
        if (next < 1 || next > places.length) return;
        const top = (next - 1) * 58;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (top + 58 > el.scrollTop + el.clientHeight)
          el.scrollTop = top + 58 - el.clientHeight;
        const row = el.querySelector<HTMLElement>(
          '[data-place-index="' + next + '"]',
        );
        (row?.matches("button") ? row : row?.querySelector("button"))?.focus({
          preventScroll: true,
        });
      }}
      onScroll={(e) => set(Math.floor(e.currentTarget.scrollTop / 58))}
    >
      {!places.length && empty}
      <div
        style={{
          paddingTop: first * 58,
          paddingBottom: Math.max(0, places.length - first - size) * 58,
        }}
      >
        {places.slice(first, first + size).map((p, i) => render(p, i + first))}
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
