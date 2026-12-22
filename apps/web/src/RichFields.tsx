import { lazy, Suspense, useState, type CSSProperties } from "react";
import { placeSchema, type Field, type Place } from "@luma/contracts";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { tr } from "./i18n";
import { profile } from "./spaces";
const MapPanel = lazy(() => import("./MapPanel"));
export const ownerName = () => profile?.name || tr("我");
export function place(value: string) {
  try {
    return placeSchema.parse(JSON.parse(value));
  } catch {
    return undefined;
  }
}
export function richValue(f: Field, v: string) {
  if (f.system === "creator" || f.system === "modifier")
    return v ? ownerName() : "";
  if (f.type === "location") return place(v)?.name ?? "";
  if (f.type === "button")
    return (
      { play: "▶", bolt: "ϟ", check: "✓" }[f.buttonIcon ?? "play"] +
      "  " +
      (f.buttonLabel || tr("运行"))
    );
  if (!v || !f.display) return v;
  const n = Number(v);
  if (f.display === "progress" || f.display === "ring") return n + "%";
  const max = f.ratingMax ?? 5,
    filled = Math.min(max, Math.max(0, Math.floor(n) || 0));
  return (
    (f.display === "stars" ? "★" : "♥").repeat(filled) +
    (f.display === "stars" ? "☆" : "♡").repeat(max - filled)
  );
}
export function RichCell({
  field,
  value,
  anchor,
  save,
  close,
}: {
  field: Field;
  value: string;
  anchor?: CSSProperties;
  save: (s: string) => void;
  close?: () => void;
}) {
  const [open, set] = useState(!!anchor),
    [n, number] = useState(Number(value) || 0);
  function toggle(v: boolean) {
    set(v);
    if (!v) close?.();
  }
  function done(v: string) {
    save(v);
    toggle(false);
  }
  if (field.type === "location") {
    const current = place(value);
    return (
      <>
        {!anchor && (
          <Button variant="outline" onClick={() => toggle(true)}>
            {current?.name || tr("设置地点")}
          </Button>
        )}
        {open && (
          <Dialog open onOpenChange={toggle}>
            <DialogContent className="sm:max-w-3xl max-h-[90dvh] overflow-auto">
              <DialogTitle>{field.title}</DialogTitle>
              <Suspense fallback={null}>
                <MapPanel
                  data={{
                    block_id: field.id,
                    title: field.title,
                    places: current ? [current] : [],
                  }}
                  save={(patch) => {
                    if (patch.places)
                      done(
                        patch.places.length
                          ? JSON.stringify(patch.places.at(-1))
                          : "",
                      );
                  }}
                />
              </Suspense>
              <div className="text-xs text-muted-foreground">
                {tr("添加新地点将替换当前地点")}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </>
    );
  }
  const rating = field.display === "stars" || field.display === "hearts";
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger
        style={anchor}
        className={anchor ? "absolute opacity-0" : ""}
      >
        {richValue(field, value) || tr("未填写")}
      </PopoverTrigger>
      <PopoverContent className="w-fit max-w-[94vw]">
        <div className="flex items-center gap-1 flex-wrap">
          {rating ? (
            Array.from({ length: field.ratingMax ?? 5 }, (_, i) => (
              <Button
                variant="ghost"
                size="icon-sm"
                key={i}
                aria-label={String(i + 1)}
                className={i < n ? "text-amber-500" : "text-muted-foreground"}
                onClick={() => done(String(i + 1))}
              >
                {field.display === "stars" ? "★" : "♥"}
              </Button>
            ))
          ) : (
            <>
              <input
                type="range"
                aria-label={field.title}
                min={0}
                max={100}
                value={n}
                onChange={(e) => number(+e.target.value)}
              />
              {n}%
              <Button size="sm" onClick={() => done(String(n))}>
                {tr("保存")}
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={() => done("")}>
            {tr("清空")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
