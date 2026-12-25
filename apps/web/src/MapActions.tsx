import { useRef, useState } from "react";
import { Download, Ellipsis, Settings, Table2, Upload } from "lucide-react";
import Papa from "papaparse";
import type { NoteMap } from "@luma/contracts";
import { download } from "./download";
import { locale, tr } from "./i18n";
import { ImportPoints } from "./ImportPoints";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

function exportPlaces({ title, places }: NoteMap) {
  const fields =
    locale === "en"
      ? ["Name", "Latitude", "Longitude", "Address", "Note", "Category"]
      : ["名称", "纬度", "经度", "地址", "备注", "分类"];
  const csv = Papa.unparse(
    {
      fields,
      data: places.map((p) => [
        p.name,
        p.lat,
        p.lng,
        p.address,
        p.note,
        p.category ?? "",
      ]),
    },
    { escapeFormulae: true },
  );
  download(title + ".csv", "\uFEFF" + csv, "text/csv;charset=utf-8");
}

export function MapActions({
  data,
  save,
  convert,
}: {
  data: NoteMap;
  save: (attrs: Partial<NoteMap>) => void;
  convert: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [panel, open] = useState<"settings" | "convert" | null>(null);
  const [title, rename] = useState("");
  const [cluster, group] = useState(true);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("地图操作")}
              title={tr("地图操作")}
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem
            onClick={() => file.current?.click()}
            title={
              "GeoJSON · GPX · KML · " +
              tr(
                "CSV 或 Excel 首张表，包含名称、纬度、经度，可选地址、备注、分类",
              )
            }
          >
            <Upload />
            {tr("导入地点")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!data.places.length}
            onClick={() => exportPlaces(data)}
          >
            <Download />
            {tr("导出地点")}
            <span className="ml-auto pl-3 text-xs text-muted-foreground">
              CSV · {data.places.length}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => open("convert")}>
            <Table2 />
            {tr("转为多维表格")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              rename(data.title);
              group(data.cluster !== false);
              open("settings");
            }}
          >
            <Settings />
            {tr("地图设置")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportPoints
        inputRef={file}
        places={data.places}
        save={(places) => save({ places })}
      />
      <Dialog
        open={panel !== null}
        onOpenChange={(v) => {
          if (!v) open(null);
        }}
      >
        <DialogContent>
          {panel === "convert" ? (
            <>
              <DialogTitle>{tr("转为多维表格")}</DialogTitle>
              <DialogDescription>
                {tr("将在原位置嵌入新表的地图视图，保留全部地点。确认转换？")}
              </DialogDescription>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => open(null)}>
                  {tr("取消")}
                </Button>
                <Button
                  onClick={() => {
                    open(null);
                    convert();
                  }}
                >
                  {tr("确认转换")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogTitle>{tr("地图设置")}</DialogTitle>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!title.trim()) return;
                  save({ title: title.trim(), cluster });
                  open(null);
                }}
              >
                <label className="grid gap-1">
                  {tr("地图名称")}
                  <Input
                    value={title}
                    maxLength={120}
                    required
                    onChange={(e) => rename(e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={cluster}
                    onChange={(e) => group(e.target.checked)}
                  />
                  {tr("聚合")}
                </label>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => open(null)}
                  >
                    {tr("取消")}
                  </Button>
                  <Button type="submit" disabled={!title.trim()}>
                    {tr("保存")}
                  </Button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
