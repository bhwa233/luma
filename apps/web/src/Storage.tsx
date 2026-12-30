import { ShareLinks } from "./ShareLinks";
import { Snapshots } from "./Recovery";
import { AISettings } from "./AISettings";
import { AttachmentManager } from "./Attachment";
import { profile } from "./spaces";
import { AccountSettings } from "./Account";
import { tr, locale, language } from "./i18n";
import { CloudSettings } from "./Cloud";
import { SettingsLayout } from "./SettingsLayout";
import { useState } from "react";
import { Download, Upload, FileArchive } from "lucide-react";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "./ui/select";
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
import { download } from "./download";
export { download } from "./download";
export function Settings({
  exchange,
  startAuth,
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
  startAuth: "" | "login" | "logout" | "return";
  exchange: () => void;
}) {
  const languages = [
    { value: "zh-CN", label: "简体中文" },
    { value: "en", label: "English" },
  ];
  const [preview, inspect] = useState<Backup>(),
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
    <SettingsLayout>
      <>
        <AccountSettings
          status={cloud}
          startAuth={startAuth}
          db={db}
          disabled={disabled || busy}
          connected={!!cloud && cloud !== tr("请重新登录")}
        />
        <section
          id="setting-appearance"
          tabIndex={-1}
          data-keywords={tr("主题")}
        >
          <h2>{tr("外观")}</h2>
          <p className="settings-copy">{tr("选择 Luma 的界面主题")}</p>
          {children}
        </section>
        <section id="setting-language" tabIndex={-1} className="settings-row">
          <div>
            <h2>{tr("语言")}</h2>
            <p className="settings-copy">{tr("设置界面显示语言")}</p>
          </div>
          <Select
            items={languages}
            value={locale}
            onValueChange={(v) => {
              if (v) language(v);
            }}
            disabled={disabled}
          >
            <SelectTrigger
              className="min-w-32"
              aria-label={tr("语言")}
              data-search={tr("语言")}
              data-keywords="简体中文 English language"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {languages.map((l) => (
                <SelectItem key={l.value} value={l.value}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>
        <AISettings />
        <section id="setting-storage" tabIndex={-1}>
          <AttachmentManager />
          <div className="settings-row mb-5">
            <div>
              <h2>{tr("导入与导出")}</h2>
              <p className="settings-copy">
                {tr(
                  "从 Notion、Excel 或 Markdown 迁入，或导出笔记、表格和附件。",
                )}
              </p>
            </div>
            <Button
              variant="outline"
              data-search={tr("导入与导出")}
              data-keywords="Notion Excel Markdown ZIP"
              disabled={busy || disabled}
              onClick={exchange}
            >
              {tr("导入与导出")}
            </Button>
          </div>
          <div className="settings-row">
            <div>
              <h2>{tr("存储与备份")}</h2>
              <p className="settings-copy">
                {tr("备份此浏览器中的工作区、回收站与版本历史。")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                data-search={tr("导出备份")}
                data-keywords={tr("导出本地备份")}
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
                {tr("导出备份")}
              </Button>
              <Button
                title={tr("导出工作区 ZIP")}
                aria-label={tr("导出工作区 ZIP")}
                data-search={tr("导出工作区 ZIP")}
                variant="outline"
                size="icon"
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
              </Button>
              <label
                title={
                  profile ? tr("请先切换到本地工作区再导入备份。") : undefined
                }
                className="backup-picker"
                data-search={tr("导入备份")}
                data-keywords={tr("恢复备份") + " .zip .json .luma"}
              >
                <Upload />
                {tr("导入备份")}
                <Input
                  className="sr-only"
                  aria-label={tr("导入备份文件")}
                  disabled={!!profile || disabled || busy}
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
          </div>
          {profile && (
            <div className="settings-row my-4">
              <p className="settings-copy">{tr("清除本机账号数据，保留云端内容")}</p>
              <Button variant="outline" disabled={busy || disabled} data-search={tr("清除本机数据")}
                onClick={() => window.dispatchEvent(new Event("luma-clear-local"))}>
                {tr("清除本机数据")}
              </Button>
            </div>
          )}
          <Snapshots db={db} disabled={busy || disabled} preview={inspect} />
          {profile && (
            <p className="settings-copy">
              {tr("请先切换到本地工作区再导入备份。")}
            </p>
          )}
          <div className="storage-feedback">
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
        </section>
        <section
          id="setting-sharing"
          tabIndex={-1}
          data-keywords="分享管理 链接 访问权限"
        >
          <h2>分享管理</h2>
          <p className="settings-copy">
            管理公开的笔记、表格和工作台。匿名编辑会直接修改原内容。
          </p>
          {cloud && cloud !== tr("请重新登录") ? (
            <ShareLinks items={items} synced={cloud === tr("已同步")} />
          ) : (
            <p>连接云同步后可管理分享链接。</p>
          )}
        </section>
        <CloudSettings db={db} disabled={disabled} state={cloud} />
      </>
    </SettingsLayout>
  );
}
