import { tr } from "./i18n";
import { CloudSettings } from "./Cloud";
import { Cloud } from "lucide-react";
import { useState } from "react";
import { Download, Upload, HardDrive, Palette } from "lucide-react";
import {
  type LocalRepository,
  readBackup,
  type Backup,
} from "@luma/repository";
import { type Resource } from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { getSchema } from "@tiptap/react";
import { extensions } from "./data";
export function download(
  name: string,
  content: BlobPart,
  type = "application/json",
) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Settings({
  db,
  items,
  disabled,
  children,
  cloud,
}: {
  db: LocalRepository;
  items: Resource[];
  disabled: boolean;
  children: React.ReactNode;
  cloud: string;
}) {
  const [storage, set] = useState(false),
    [account, manage] = useState(false),
    [preview, inspect] = useState<Backup>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  async function run(fn: () => Promise<void>) {
    warn("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      warn(e instanceof Error ? tr(e.message) : tr("操作失败"));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="grid gap-5 sm:grid-cols-[125px_1fr]">
      <div className="flex gap-1 sm:flex-col sm:border-r sm:pr-3 border-border">
        <Button
          variant={storage ? "ghost" : "secondary"}
          onClick={() => {
            manage(false);
            set(false);
          }}
          className="justify-start"
        >
          <Palette />
          {tr("外观")}
        </Button>
        <Button
          variant={storage ? "secondary" : "ghost"}
          onClick={() => {
            manage(false);
            set(true);
          }}
          className="justify-start"
        >
          <HardDrive />
          {tr("存储与备份")}
        </Button>
        <Button
          variant={account ? "secondary" : "ghost"}
          className="justify-start"
          onClick={() => manage(true)}
        >
          <Cloud />
          {tr("云同步")}
        </Button>
      </div>
      {account ? (
        <CloudSettings
          items={items}
          disabled={disabled}
          db={db}
          state={cloud}
        />
      ) : !storage ? (
        <div>
          <p className="mb-3 font-medium">{tr("主题")}</p>
          {children}
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="flex items-center justify-between gap-2">
            <p>{tr("备份此浏览器中的工作区、回收站与版本历史。")}</p>
            <Button
              variant="outline"
              disabled={busy || disabled}
              onClick={() =>
                run(async () =>
                  download(
                    "Luma-" + new Date().toISOString().slice(0, 10) + ".luma",
                    await db.backup(),
                  ),
                )
              }
            >
              <Download />
              {tr("导出本地备份")}
            </Button>
          </div>
          <Button
            variant="outline"
            disabled={busy || disabled}
            onClick={() =>
              run(async () => {
                const { zipSync, strToU8 } = await import("fflate");
                const archive = zipSync({
                  "workspace.luma": strToU8(await db.backup()),
                });
                download(
                  "Luma-workspace.zip",
                  new Uint8Array(archive),
                  "application/zip",
                );
              })
            }
          >
            {tr("导出工作区 ZIP")}
          </Button>
          <label className="grid gap-2">
            {tr("导入备份文件")}
            <Input
              aria-label={tr("导入备份文件")}
              disabled={disabled || busy}
              type="file"
              accept=".json,.luma,.zip"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                inspect(undefined);
                if (file)
                  run(async () => {
                    let raw: string;
                    if (file.name.toLowerCase().endsWith(".zip")) {
                      const { unzipSync, strFromU8 } = await import("fflate");
                      const files = unzipSync(
                        new Uint8Array(await file.arrayBuffer()),
                        {
                          filter: (e) =>
                            e.name === "workspace.luma" &&
                            e.originalSize < 268435456,
                        },
                      );
                      if (!files["workspace.luma"])
                        throw Error(
                          tr("ZIP 中缺少工作区文件或文件超过 256 MB"),
                        );
                      raw = strFromU8(files["workspace.luma"]);
                    } else raw = await file.text();
                    const data = readBackup(raw);
                    const schema = getSchema(extensions);
                    for (const r of data.resources)
                      if (r.kind === "note") schema.nodeFromJSON(r.doc).check();
                    inspect(data);
                  });
              }}
            />
          </label>
          {preview && (
            <>
              <div className="rounded-md border border-border p-3 text-sm">
                <p>
                  {preview.resources.filter((r) => r.kind === "note").length}{" "}
                  {tr("篇笔记 ·")}{" "}
                  {preview.resources.filter((r) => r.kind === "table").length}{" "}
                  {tr("张表格 ·")}
                  {preview.assets.length}
                  {tr("个附件 ·")} {preview.history.length}
                  {tr("条历史记录")}
                </p>
                <p className="text-muted-foreground">
                  {tr("校验通过 · SHA-256")}
                  {preview.checksum.slice(0, 12)}…
                </p>
              </div>
              <p>
                {tr("导入将覆盖当前工作区的")}
                {items.length}{" "}
                {tr("项资源、历史及待同步修改。建议先导出本地备份。")}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => inspect(undefined)}>
                  {tr("取消")}
                </Button>
                <Button
                  disabled={disabled || busy}
                  onClick={() =>
                    run(async () => {
                      await db.restore(preview, items);
                      localStorage.removeItem("cloud");
                      location.reload();
                    })
                  }
                >
                  <Upload />
                  {tr("确认导入")}
                </Button>
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
