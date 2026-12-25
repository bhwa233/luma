import { useLayoutEffect, useRef } from "react";
import { prefix } from "./spaces";
import { tr } from "./i18n";

// Same separator semantics as the embedded grid. Keep pointer moves outside
// React so dragging doesn't rerender markers or write to the note.
export function MapResize({
  id,
  axis,
}: {
  id: string;
  axis: "width" | "height";
}) {
  const grip = useRef<HTMLDivElement>(null);
  const horizontal = axis === "width";
  const key = prefix + "map-size:" + id + ":" + axis;
  const property = "--map-" + axis;
  const min = horizontal ? 50 : 220,
    max = horizontal ? 100 : 1200;
  const unit = horizontal ? "%" : "px";
  const drag = useRef<{
    pointer: number;
    start: number;
    size: number;
    available: number;
  }>();
  function measure() {
    const card = grip.current!.parentElement!;
    const parent = card.parentElement!;
    const style = getComputedStyle(parent);
    const available = Math.max(
      1,
      parent.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight),
    );
    const size = horizontal
      ? (card.getBoundingClientRect().width / available) * 100
      : card.querySelector(".place-stage")!.getBoundingClientRect().height;
    return { size, available };
  }
  function change(value?: number) {
    const el = grip.current!;
    if (value === undefined) el.parentElement!.style.removeProperty(property);
    else
      el.parentElement!.style.setProperty(
        property,
        Math.min(max, Math.max(min, value)) + unit,
      );
  }
  function persist() {
    const current =
      grip.current!.parentElement!.style.getPropertyValue(property);
    try {
      if (current) localStorage.setItem(key, current);
      else localStorage.removeItem(key);
    } catch {
      /* Storage may be unavailable. */
    }
  }
  function reset() {
    change();
    persist();
  }
  useLayoutEffect(() => {
    const el = grip.current!,
      card = el.parentElement!;
    try {
      const saved = localStorage.getItem(key);
      if (saved?.endsWith(unit) && Number.isFinite(parseFloat(saved)))
        change(parseFloat(saved));
    } catch {
      /* Use responsive defaults. */
    }
    const update = () => {
      const value = Math.round(measure().size);
      el.setAttribute("aria-valuenow", String(value));
      el.setAttribute("aria-valuetext", value + unit);
      el.dataset.size = value + unit;
    };
    const observer = new ResizeObserver(update);
    observer.observe(horizontal ? card : card.querySelector(".place-stage")!);
    if (horizontal) observer.observe(card.parentElement!);
    update();
    return () => {
      observer.disconnect();
      card.style.removeProperty(property);
    };
  }, [key]);
  return (
    <div
      ref={grip}
      role="separator"
      tabIndex={0}
      className={"map-resize map-resize-" + axis}
      aria-label={horizontal ? tr("调整地图宽度") : tr("调整地图高度")}
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-valuemin={min}
      aria-valuemax={max}
      data-hint={
        horizontal
          ? tr("左右拖动调整地图宽度，双击恢复默认")
          : tr("上下拖动调整地图高度，双击恢复默认")
      }
      onDoubleClick={reset}
      onKeyDown={(e) => {
        const step = horizontal ? 5 : 32;
        const smaller = horizontal ? "ArrowLeft" : "ArrowUp",
          larger = horizontal ? "ArrowRight" : "ArrowDown";
        if (![smaller, larger, "Home", "End", "Enter"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "Enter") return reset();
        change(
          e.key === "Home"
            ? min
            : e.key === "End"
              ? max
              : measure().size + (e.key === smaller ? -step : step),
        );
        persist();
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          pointer: e.pointerId,
          start: horizontal ? e.clientX : e.clientY,
          ...measure(),
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        const delta = (horizontal ? e.clientX : e.clientY) - d.start;
        if (!delta && !e.currentTarget.dataset.dragging) return;
        e.currentTarget.dataset.dragging = "true";
        change(d.size + (horizontal ? (delta / d.available) * 100 : delta));
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.pointer !== e.pointerId) return;
        drag.current = undefined;
        delete e.currentTarget.dataset.dragging;
        persist();
      }}
    />
  );
}
