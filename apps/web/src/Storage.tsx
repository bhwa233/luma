import { tr } from "./i18n";
import { CloudSettings } from "./Cloud";
import { Cloud, FileArchive, ChevronLeft, ChevronRight } from "lucide-react";
import { useState, useRef } from "react";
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
  const groups = [
    {
      title: tr("个人偏好"),
      entries: [{ id: "appearance", label: tr("外观"), icon: Palette }],
    },
    {
      title: tr("数据管理"),
      entries: [
        { id: "storage", label: tr("存储与备份"), icon: HardDrive },
        { id: "cloud", label: tr("云同步"), icon: Cloud },
      ],
    },
  ] as const;
  type Page = (typeof groups)[number]["entries"][number];
  const [current, select] = useState<Page>(groups[0].entries[0]);
  const last = useRef<HTMLButtonElement | null>(null),
    back = useRef<HTMLButtonElement | null>(null);
  const [detail, showDetail] = useState(false),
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
    <div className="preferences" data-detail={detail}>
      <nav aria-label={tr("个人设置")}>
        <h2>{tr("个人设置")}</h2>
        {groups.map((group) => (
          <div className="settings-group" key={group.title}>
            <h3>{group.title}</h3>
            {group.entries.map((entry) => {
              const Icon = entry.icon;
              return (
                <Button
                  variant="ghost"
                  key={entry.id}
                  aria-current={current.id === entry.id ? "page" : undefined}
                  onClick={(e) => {
                    last.current = e.currentTarget;
                    select(entry);
                    showDetail(true);
                    if (window.matchMedia("(max-width:639px)").matches)
                      requestAnimationFrame(() => back.current?.focus());
                  }}
                >
                  <Icon />
                  {entry.label}
                  <ChevronRight className="ml-auto sm:hidden" />
                </Button>
              );
            })}
          </div>
        ))}
      </nav>
      <section key={current.id}>
        <div className="settings-heading">
          <Button
            ref={back}
            size="icon"
            variant="ghost"
            className="sm:hidden"
            aria-label={tr("返回设置目录")}
            onClick={() => {
              showDetail(false);
              select(groups[0].entries[0]);
              requestAnimationFrame(() => last.current?.focus());
            }}
          >
            <ChevronLeft />
          </Button>
          <h2>{current.label}</h2>
        </div>
        {current.id === "cloud" ? (
          <CloudSettings
            items={items}
            disabled={disabled}
            db={db}
            state={cloud}
          />
        ) : current.id === "appearance" ? (
          <div>
            <p className="mb-3 font-medium">{tr("主题")}</p>
            {children}
          </div>
        ) : (
          <div className="grid gap-5">
            <div>
              <h3 className="font-medium mb-1">{tr("备份工作区")}</h3>
              <p className="settings-copy">
                {tr("备份此浏览器中的工作区、回收站与版本历史。")}
              </p>
              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="outline"
                  disabled={busy || disabled}
                  onClick={() =>
                    run(async () =>
                      download(
                        "Luma-" +
                          new Date().toISOString().slice(0, 10) +
                          ".luma",
                        await db.backup(),
                      ),
                    )
                  }
                >
                  <Download />
                  {tr("导出本地备份")}
                </Button>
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
                  <FileArchive />
                  {tr("导出工作区 ZIP")}
                </Button>
              </div>
            </div>
            <div className="border-t border-border pt-5">
              <h3 className="font-medium mb-1">{tr("恢复备份")}</h3>
              <p className="settings-copy">
                {tr("先校验备份文件，待你确认后再替换当前工作区。")}
              </p>
              <label className="backup-picker">
                <Upload />
                {tr("导入备份文件")}
                <span className="text-xs text-muted-foreground">
                  .luma · .zip · .json
                </span>
                <Input
                  className="sr-only"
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
                          const { unzipSync, strFromU8 } =
                            await import("fflate");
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
                          if (r.kind === "note")
                            schema.nodeFromJSON(r.doc).check();
                        inspect(data);
                      });
                  }}
                />
              </label>
            </div>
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
      </section>
    </div>
  );
}
