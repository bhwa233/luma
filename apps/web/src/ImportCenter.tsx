import { useMemo, useContext, useState, useEffect, useRef } from "react";
import {
  prepareImport,
  undoableImport,
  plainText,
  type Resource,
} from "@luma/contracts";
import type { Plan } from "@luma/contracts/migration";
import { Workspace } from "./References";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { FileText, Folder, Table2, Upload, Check } from "lucide-react";
import { download } from "./download";
import { prefix } from "./spaces";

export default function ImportCenter({
  target,
  commit,
  undo,
}: {
  target: string | null;
  commit: (plan: Plan) => Promise<void>;
  undo: (items: Resource[], batch: string) => Promise<boolean>;
}) {
  const { all, db } = useContext(Workspace);
  const [exporting, setExport] = useState(false),
    [format, changeFormat] = useState("xlsx");
  const [files, choose] = useState<File[]>([]),
    [parent, move] = useState(target),
    [raw, set] = useState<Plan>(),
    [incremental, update] = useState(false),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [focus, inspect] = useState(""),
    [excluded, skip] = useState<string[]>([]),
    [query, search] = useState("");
  const [last, remember] = useState(
    localStorage.getItem(prefix + "last-import") ?? "",
  );
  const [done, finish] = useState(0);
  const file = useRef<HTMLInputElement | null>(null),
    directory = useRef<HTMLInputElement | null>(null);
  const [source, pick] = useState("");
  const restored = useRef<{
    files: File[];
    paths: Set<string>;
    focus?: string;
  }>();
  useEffect(() => {
    if (!files.length) return;
    set(undefined);
    warn("");
    if (restored.current?.files !== files) {
      restored.current = { files, paths: new Set() };
      skip([]);
      search("");
    } else if (raw) {
      const selection = restored.current;
      selection.paths = new Set(
        raw.items
          .filter((i) => excluded.includes(i.id))
          .map((i) => i.importPath ?? i.id),
      );
      selection.focus = raw.items.find((i) => i.id === focus)?.importPath;
    }
    const worker = new Worker(new URL("./import.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }) => {
      if (data.error)
        warn(
          tr(
            data.error === "size"
              ? "导入内容超过限制"
              : "无法解析文件，请检查格式或目录",
          ),
        );
      else {
        const p: Plan = data.plan;
        set(p);
        const selected = restored.current;
        skip(
          p.items
            .filter((i) => selected?.paths.has(i.importPath ?? i.id))
            .map((i) => i.id),
        );
        inspect(
          p.items.find((i) => i.importPath && i.importPath === selected?.focus)
            ?.id ??
            p.items.find((r) => r.kind !== "folder")?.id ??
            "",
        );
      }
      worker.terminate();
    };
    worker.onerror = () => warn(tr("无法解析文件，请检查格式或目录"));
    worker.postMessage({
      files,
      paths: files.map((f) => f.webkitRelativePath || f.name),
      parent,
    });
    return () => worker.terminate();
  }, [files, parent]);
  const plan = useMemo(
    () =>
      raw ? { ...raw, ...prepareImport(raw, all, incremental) } : undefined,
    [raw, all, incremental],
  );
  const available = plan?.select() ?? [],
    rows = plan?.select(excluded) ?? [];
  const selectedAssets =
    plan?.assets.filter((a) =>
      rows.some((r) => plan.references[r.id]?.includes(a.id)),
    ) ?? [];
  const current = plan?.items.find((r) => r.id === focus);
  const previous = last ? undoableImport(all, last) : [];
  const folders = all.filter((r) => {
    if (r.kind !== "folder" || r.deleted) return false;
    let p = r.parent;
    while (p) {
      const f = all.find((x) => x.id === p);
      if (!f || f.deleted) return false;
      p = f.parent;
    }
    return true;
  });
  const path = (r: Resource): string =>
    r.parent
      ? path(all.find((a) => a.id === r.parent)!) + "/" + r.title
      : r.title;
  const input = (dir: boolean) => (
    <input
      hidden
      type="file"
      ref={(el) => {
        if (dir && el) el.setAttribute("webkitdirectory", "");
        (dir ? directory : file).current = el;
      }}
      multiple
      aria-label={tr(dir ? "选择 Markdown 目录" : "选择导入文件")}
      accept={dir ? undefined : source}
      onChange={(e) => {
        if (e.target.files?.length) choose([...Array.from(e.target.files)]);
        e.target.value = "";
      }}
    />
  );
  return (
    <div className="min-w-0 grid gap-4">
      {input(false)}
      {input(true)}
      <div className="flex gap-2 border-b border-border pb-2">
        {[false, true].map((v) => (
          <Button
            key={String(v)}
            size="sm"
            disabled={busy}
            variant={v === exporting ? "secondary" : "ghost"}
            onClick={() => {
              setExport(v);
              warn("");
              choose([]);
              set(undefined);
            }}
          >
            {tr(v ? "导出" : "导入")}
          </Button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {error && files.length > 0 && !plan && (
        <Button variant="outline" onClick={() => choose([...files])}>
          {tr("重试")}
        </Button>
      )}
      {exporting ? (
        <>
          <p>{tr("导出 Markdown、表格和附件，不包含回收站和版本历史。")}</p>
          <Picker
            label={tr("导出范围")}
            value={parent ?? ""}
            options={[
              { value: "", label: tr("整个工作区") },
              ...folders.map((r) => ({ value: r.id, label: path(r) })),
            ]}
            change={(v) => move(v || null)}
          />
          <Picker
            label={tr("表格格式")}
            value={format}
            options={[
              { value: "xlsx", label: "Excel (.xlsx)" },
              { value: "csv", label: "CSV" },
            ]}
            change={changeFormat}
          />
          <Button
            disabled={busy}
            onClick={async () => {
              lock(true);
              warn("");
              try {
                const { portable } = await import("@luma/contracts/migration");
                const zip = await portable(
                  all,
                  parent,
                  format === "xlsx" ? "xlsx" : "csv",
                  (id) => db.asset(id),
                  (await import("@luma/formula")).calculate,
                );
                download(
                  "Luma-export.zip",
                  new Uint8Array(zip),
                  "application/zip",
                );
              } catch {
                warn(tr("导出失败，请检查附件和导出大小"));
              } finally {
                lock(false);
              }
            }}
          >
            {tr("导出 ZIP")}
          </Button>
        </>
      ) : !files.length ? (
        <>
          <div className="grid sm:grid-cols-3 gap-3">
            {[
              [tr("Notion / Luma 导出包"), ".zip"],
              ["Excel", ".xlsx"],
              ["Markdown", ".md,.markdown"],
            ].map(([name, ext]) => (
              <Button
                key={name}
                className="h-24 flex-col"
                variant="outline"
                onClick={() => {
                  pick(ext);
                  file.current!.accept = ext;
                  file.current!.click();
                }}
              >
                <Upload />
                {name}
                <small>{ext}</small>
              </Button>
            ))}
          </div>
          <Button variant="ghost" onClick={() => directory.current?.click()}>
            <Folder />
            {tr("选择 Markdown 目录")}
          </Button>
          {done > 0 && (
            <p role="status">
              {tr("导入完成")} · {done}
            </p>
          )}
          {!!previous.length && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                lock(true);
                try {
                  if (await undo(previous, last)) {
                    remember("");
                    finish(0);
                    localStorage.removeItem(prefix + "last-import");
                  }
                } finally {
                  lock(false);
                }
              }}
            >
              {tr("撤销上次导入（仅未修改项）")} · {previous.length}
            </Button>
          )}
        </>
      ) : (
        <>
          {plan ? (
            <>
              <div className="text-sm flex gap-4 flex-wrap">
                <label className="flex gap-2 items-center">
                  <input
                    type="checkbox"
                    checked={incremental}
                    onChange={(e) => {
                      update(e.target.checked);
                      skip([]);
                      inspect("");
                    }}
                  />
                  {tr("增量导入")}
                </label>
                {tr("更新已有内容")} ·{" "}
                {rows.filter((r) => r.revision > 0).length}
                {tr("预览与配置")} · {rows.length} {tr("跳过重复项")} ·{" "}
                {plan.items.length - available.length} {tr("附件")} ·{" "}
                {selectedAssets.length}
              </div>
              {!!plan.conflicts.length && (
                <details className="text-amber-600">
                  <summary>
                    {tr("跳过冲突项")} · {plan.conflicts.length}
                  </summary>
                  {plan.conflicts.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </details>
              )}
              {!!plan.warnings.length && (
                <details className="text-amber-600">
                  <summary>
                    {tr("缺失引用或公式降级")} · {plan.warnings.length}
                  </summary>
                  {plan.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </details>
              )}
              <div className="grid sm:grid-cols-[36%_1fr] rounded-lg border border-border overflow-hidden">
                <div className="bg-muted p-2 max-h-[40vh] overflow-auto">
                  <Input
                    placeholder={tr("搜索")}
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {plan.items
                    .filter((r) =>
                      plan.paths[r.id]
                        .toLowerCase()
                        .includes(query.toLowerCase()),
                    )
                    .map((r) => {
                      const Icon =
                        r.kind === "folder"
                          ? Folder
                          : r.kind === "table"
                            ? Table2
                            : FileText;
                      return (
                        <div
                          key={r.id}
                          className="flex items-center"
                          style={{
                            paddingLeft:
                              Math.min(
                                5,
                                plan.paths[r.id].split("/").length - 1,
                              ) * 10,
                          }}
                        >
                          <Button
                            size="icon-xs"
                            variant="outline"
                            aria-label={tr("选择") + " " + r.title}
                            aria-pressed={rows.includes(r)}
                            disabled={!available.includes(r)}
                            onClick={() =>
                              skip(
                                excluded.includes(r.id)
                                  ? excluded.filter((k) => k !== r.id)
                                  : [...excluded, r.id],
                              )
                            }
                          >
                            {rows.includes(r) && <Check />}
                          </Button>
                          <Button
                            variant={focus === r.id ? "secondary" : "ghost"}
                            className="min-w-0 justify-start flex-1"
                            onClick={() => inspect(r.id)}
                          >
                            <Icon />
                            <span className="truncate">
                              {r.revision > 0 ? tr("更新已有内容") + " · " : ""}
                              {r.title}
                            </span>
                          </Button>
                        </div>
                      );
                    })}
                </div>
                <div className="p-5 overflow-auto max-h-[40vh]">
                  <h2 className="text-xl font-semibold mb-3">
                    {current?.title}
                  </h2>
                  {current?.kind === "note" ? (
                    <p className="whitespace-pre-wrap">
                      {plainText(current.doc)}
                    </p>
                  ) : current?.kind === "table" ? (
                    <>
                      <p>
                        {current.rows.length}
                        {tr("条记录")}
                      </p>
                      {current.fields?.map((f) => (
                        <div
                          key={f.id}
                          className="flex justify-between gap-3 py-2 border-b border-border"
                        >
                          <strong>{f.title}</strong>
                          <span className="truncate">
                            {f.type === "attachment"
                              ? ""
                              : current.rows[0]?.cells[f.id]}
                          </span>
                          <small>
                            {tr(
                              (
                                {
                                  text: "文本",
                                  number: "数字",
                                  date: "日期",
                                  url: "网址",
                                  attachment: "附件",
                                } as Record<string, string>
                              )[f.type] ?? f.type,
                            )}
                          </small>
                        </div>
                      ))}
                    </>
                  ) : (
                    current && plan.paths[current.id]
                  )}
                </div>
              </div>
              <Picker
                label={tr("导入位置")}
                value={parent ?? ""}
                options={[
                  { value: "", label: tr("根目录") },
                  ...folders.map((r) => ({ value: r.id, label: path(r) })),
                ]}
                change={(v) => move(v || null)}
              />
            </>
          ) : (
            !error && <p>{tr("正在解析…")}</p>
          )}
          <div className="flex gap-2 justify-end">
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => {
                choose([]);
                set(undefined);
                warn("");
              }}
            >
              {tr("上一步")}
            </Button>
            <Button
              disabled={!plan || busy || !rows.length}
              onClick={async () => {
                if (!plan) return;
                lock(true);
                try {
                  await commit({
                    ...plan,
                    items: rows,
                    assets: selectedAssets,
                  });
                  try {
                    localStorage.setItem(prefix + "last-import", plan.batch);
                  } catch {}
                  warn("");
                  remember(plan.batch);
                  finish(rows.length);
                  set(undefined);
                  choose([]);
                } catch {
                  warn(tr("导入失败，未写入任何内容"));
                } finally {
                  lock(false);
                }
              }}
            >
              {tr(error ? "重试" : "确认导入")} · {rows.length}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
