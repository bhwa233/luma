import { useRef, useState, type RefObject } from "react";
import Papa from "papaparse";
import { importPlaces, mergePlaces, type Place } from "@luma/contracts";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { tr } from "./i18n";
export function ImportPoints({
  inputRef,
  places,
  save,
}: {
  inputRef?: RefObject<HTMLInputElement>;
  places: Place[];
  save: (places: Place[]) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [preview, set] = useState<{
      places: Place[];
      skipped: number;
      base: string;
    }>(),
    [error, warn] = useState("");
  async function load(f: File) {
    warn("");
    try {
      if (f.size > 10 * 1024 * 1024) throw Error();
      if (/\.(geojson|json|gpx|kml)$/i.test(f.name)) {
        const items = await (await import("./geoFiles")).readGeography(f);
        set({
          ...mergePlaces(
            places,
            importPlaces.parse(items),
            crypto.randomUUID(),
          ),
          base: JSON.stringify(places),
        });
        return;
      }
      let matrix: string[][];
      if (/\.xlsx$/i.test(f.name)) {
        const { readExcel } = await import("@luma/contracts/migration");
        matrix = (await readExcel(new Uint8Array(await f.arrayBuffer())))[0]
          .rows;
      } else {
        const csv = Papa.parse<string[]>(await f.text(), {
          skipEmptyLines: "greedy",
        });
        if (csv.errors.length) throw Error();
        matrix = csv.data;
      }
      const headers = matrix.shift()!.map((s) => s.trim().toLowerCase());
      const input = matrix.map((row) => {
        const get = (...keys: string[]) =>
          row[headers.findIndex((v) => keys.includes(v))]?.trim() || "";
        const lat = get("lat", "latitude", "纬度"),
          lng = get("lng", "longitude", "经度", "lon");
        return {
          name: get("name", "名称", "地点名称", "餐厅名称"),
          address: get("address", "地址"),
          note: get("note", "备注", "地点备注"),
          category: get("category", "分类"),
          lat: lat ? Number(lat) : NaN,
          lng: lng ? Number(lng) : NaN,
        };
      });
      set({
        ...mergePlaces(places, importPlaces.parse(input), crypto.randomUUID()),
        base: JSON.stringify(places),
      });
    } catch (e) {
      warn(
        tr(
          e instanceof Error && e.message.includes("1000")
            ? e.message
            : "请检查首行名称、纬度、经度及数据，单次最多 1000 个地点",
        ),
      );
    }
  }
  return (
    <>
      <input
        hidden
        ref={inputRef ?? file}
        type="file"
        accept=".xlsx,.csv,.geojson,.json,.gpx,.kml"
        aria-label={tr("导入地点文件")}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = "";
        }}
      />
      {!inputRef && (
        <Button
          variant="ghost"
          size="sm"
          title={
            "GeoJSON · GPX · KML · " +
            tr(
              "CSV 或 Excel 首张表，包含名称、纬度、经度，可选地址、备注、分类",
            )
          }
          onClick={() => file.current?.click()}
        >
          {tr("导入地点")}
        </Button>
      )}
      {error && (
        <small className="order-last w-full text-destructive" role="alert">
          {error}
        </small>
      )}
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) set(undefined);
        }}
      >
        <DialogContent className="studio points-config sm:max-w-lg max-h-[88dvh] overflow-auto">
          <DialogTitle>{tr("导入地点")}</DialogTitle>
          {preview && (
            <>
              <div>
                {tr("新增")} {preview.places.length - places.length} ·{" "}
                {tr("跳过重复项")} {preview.skipped}
              </div>
              <div className="point-preview max-h-60 overflow-auto">
                {preview.places.slice(places.length).map((p) => (
                  <div key={p.id}>
                    <span>{p.name}</span>
                    <small>
                      {p.lat}, {p.lng}
                    </small>
                  </div>
                ))}
              </div>
              <Button
                disabled={
                  preview.places.length <= places.length ||
                  preview.base !== JSON.stringify(places)
                }
                onClick={() => {
                  save(preview.places);
                  set(undefined);
                }}
              >
                {tr("确认导入")}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
