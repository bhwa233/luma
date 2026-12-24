import { FieldSelect } from "./BoardSelect";
import { imageStyleSchema } from "@luma/contracts";
import { useRef, useEffect, useState, useContext, lazy, Suspense } from "react";
import { Eye, Paperclip, ChevronLeft, ChevronRight } from "lucide-react";
import {
  assetBytes,
  partLength,
  readSheet,
  type Resource,
  type Block,
} from "@luma/contracts";
import type { Asset } from "@luma/repository";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogTitle, DialogContent } from "./ui/dialog";
import { Workspace } from "./workspace-context";
import { api, files } from "./sync";
import { tr } from "./i18n";
import { online, prefix } from "./spaces";
const Pdf = lazy(() => import("./PdfReader"));
function urlOf(a: Asset) {
  const data = a.data.replace(/^data:[^,]+,/, ""),
    parts: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < data.length; i += partLength) {
    const raw = atob(data.slice(i, i + partLength)),
      bytes = new Uint8Array(raw.length);
    for (let n = 0; n < bytes.length; n++) bytes[n] = raw.charCodeAt(n);
    parts.push(bytes);
  }
  const type =
    /^(image\/(png|gif|jpeg|webp|avif)|video\/(mp4|webm|ogg|quicktime)|application\/pdf)$/.test(
      a.type,
    )
      ? a.type
      : "application/octet-stream";
  return {
    url: URL.createObjectURL(new Blob(parts, { type })),
    type,
    name: a.name,
  };
}
function useFile(id: string) {
  const { db } = useContext(Workspace);
  const [file, set] = useState<ReturnType<typeof urlOf>>();
  const [version, refresh] = useState(0);
  useEffect(() => {
    const load = () => refresh((n) => n + 1);
    window.addEventListener("luma-asset", load);
    return () => window.removeEventListener("luma-asset", load);
  }, []);
  useEffect(() => {
    let live = true,
      url = "";
    set(undefined);
    db.asset(id)
      .then((a) => {
        if (live && a) {
          const f = urlOf(a);
          url = f.url;
          set(f);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, db, version]);
  return file;
}
function Media({
  file,
  thumb = false,
}: {
  file: ReturnType<typeof urlOf>;
  thumb?: boolean;
}) {
  const [large, grow] = useState(false);
  if (file.type.startsWith("video/"))
    return (
      <video
        controls={!thumb}
        muted={thumb}
        playsInline
        preload="metadata"
        src={file.url + "#t=0.1"}
        className={
          thumb ? "w-14 h-10 object-cover rounded" : "mx-auto max-h-[70vh]"
        }
      />
    );
  if (file.type === "application/pdf")
    return (
      <Suspense fallback="…">
        <Pdf url={file.url} thumb={thumb} />
      </Suspense>
    );
  if (file.type.startsWith("image/"))
    return (
      <img
        alt={file.name}
        src={file.url}
        onClick={thumb ? undefined : () => grow(!large)}
        className={
          thumb
            ? "max-h-40 max-w-full rounded-lg"
            : large
              ? "max-w-none cursor-zoom-out"
              : "mx-auto max-h-[70vh] object-contain cursor-zoom-in"
        }
      />
    );
  return <Paperclip />;
}
function Preview({
  ids,
  index,
  change,
}: {
  ids: string[];
  index: number;
  change: (n: number) => void;
}) {
  const file = useFile(ids[index]);
  const { db } = useContext(Workspace);
  const serial = useRef(0);
  async function move(n: number) {
    const token = ++serial.current;
    for (let step = 1; step < ids.length; step++) {
      const next = (index + n * step + ids.length) % ids.length;
      const found = await db.asset(ids[next]).catch(() => undefined);
      if (token !== serial.current) return;
      if (found) {
        change(next);
        return;
      }
    }
  }
  return (
    <DialogContent
      className="sm:max-w-4xl"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === "ArrowLeft") move(-1);
        if (e.key === "ArrowRight") move(1);
      }}
    >
      <DialogTitle className="pr-8 truncate">
        {file?.name ?? tr("预览")}
      </DialogTitle>
      <div className="min-w-0 overflow-auto max-h-[78vh]">
        {file && <Media key={file.url} file={file} />}
      </div>
      <div className="flex items-center justify-center gap-3">
        {ids.length > 1 && (
          <>
            <Button variant="outline" size="icon-sm" onClick={() => move(-1)}>
              <ChevronLeft />
            </Button>
            {index + 1} / {ids.length}
            <Button variant="outline" size="icon-sm" onClick={() => move(1)}>
              <ChevronRight />
            </Button>
          </>
        )}
        {file && (
          <a className="underline" href={file.url} download={file.name}>
            {tr("下载")}
          </a>
        )}
      </div>
    </DialogContent>
  );
}
export function AssetLink({
  id,
  title,
  imageStyle,
  imageEditor,
  gallery: source = [id],
}: {
  id: string;
  title: string;
  imageStyle?: unknown;
  imageEditor?: (attrs: Record<string, unknown>) => void;
  gallery?: string[] | (() => string[]);
}) {
  const { db } = useContext(Workspace);
  const [saving, wait] = useState(false);
  const [settings, configure] = useState(false);
  const [error, fail] = useState("");
  const file = useFile(id),
    [index, change] = useState(-1);
  if (!file)
    return (
      <small>
        {tr("附件不可用 ·")}
        {title}
      </small>
    );
  const gallery =
    typeof source === "function" ? (index < 0 ? [id] : source()) : source;
  function launch() {
    const list = typeof source === "function" ? source() : source;
    change(Math.max(0, list.indexOf(id)));
  }
  const preview = file.type !== "application/octet-stream";
  const image = file.type.startsWith("image/");
  const style = imageStyleSchema.safeParse(imageStyle).data;
  const outer =
    style && image
      ? {
          width: style.width + "%",
          marginLeft: style.align === "left" ? 0 : "auto",
          marginRight: style.align === "right" ? 0 : "auto",
        }
      : undefined;
  return (
    <span
      style={outer}
      className={
        outer
          ? "block min-w-0 [&_img]:w-full [&_img]:max-h-none [&>a]:w-full"
          : "inline-flex flex-wrap items-center gap-1 min-w-0"
      }
    >
      <a
        className="inline-flex items-center gap-1 min-w-0"
        href={file.url}
        download={title || file.name}
        onClick={(e) => {
          if (preview) {
            e.preventDefault();
            launch();
          }
        }}
      >
        <Media thumb file={file} />
        {!file.type.startsWith("image/") && (
          <span className="truncate">{title || file.name}</span>
        )}
      </a>
      {preview && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={tr("预览")}
          onClick={() => launch()}
        >
          <Eye />
        </Button>
      )}
      {image && imageEditor && (
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              fail("");
              configure(true);
            }}
          >
            {tr("图片设置")}
          </Button>
          <Dialog open={settings} onOpenChange={configure}>
            <DialogContent>
              <DialogTitle>{tr("图片设置")}</DialogTitle>
              <form
                className="grid gap-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (saving) return;
                  wait(true);
                  fail("");
                  const fields = new FormData(e.currentTarget);
                  const replacement = fields.get("file") as File;
                  try {
                    const updated = imageStyleSchema.parse({
                      align: fields.get("align"),
                      caption: fields.get("caption"),
                      width: Number(fields.get("width")),
                    });
                    if (
                      replacement.size &&
                      !/^image\/(png|jpeg|gif|webp|avif)$/.test(
                        replacement.type,
                      )
                    )
                      throw Error("图片格式不支持");
                    const asset = replacement.size
                      ? await db.putAsset(replacement)
                      : null;
                    imageEditor({
                      imageStyle: updated,
                      ...(asset
                        ? { asset: asset.id, title: replacement.name }
                        : {}),
                    });
                    configure(false);
                    fail("");
                  } catch (err) {
                    fail(tr((err as Error).message));
                  } finally {
                    wait(false);
                  }
                }}
              >
                <label>
                  {tr("图片对齐")}
                  <FieldSelect
                    className="ml-3"
                    name="align"
                    defaultValue={style?.align ?? "center"}
                  >
                    {["left", "center", "right"].map((v, i) => (
                      <option value={v} key={v}>
                        {tr(["左对齐", "居中", "右对齐"][i])}
                      </option>
                    ))}
                  </FieldSelect>
                </label>
                <label>
                  {tr("图片宽度 (%)")}
                  <Input
                    type="number"
                    min={10}
                    max={100}
                    name="width"
                    required
                    defaultValue={style?.width ?? 100}
                  />
                </label>
                <label>
                  {tr("图片说明")}
                  <Input
                    maxLength={1000}
                    name="caption"
                    defaultValue={style?.caption ?? ""}
                  />
                </label>
                <label>
                  {tr("替换图片")}
                  <Input
                    type="file"
                    name="file"
                    accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <Button type="submit" disabled={saving}>
                  {tr("保存")}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </>
      )}
      {image && style?.caption && (
        <small
          className="block text-muted-foreground break-words"
          style={{ textAlign: style.align }}
        >
          {style.caption}
        </small>
      )}
      <Dialog
        open={index >= 0}
        onOpenChange={(o) => {
          if (!o) change(-1);
        }}
      >
        {index >= 0 && (
          <Preview
            ids={gallery.includes(id) ? gallery : [id]}
            index={index}
            change={change}
          />
        )}
      </Dialog>
    </span>
  );
}
export function fileRefsFromDoc(doc: Block) {
  const ids = new Set<string>();
  function visit(b: Block) {
    if (b.type === "resourceEmbed" && typeof b.attrs?.asset === "string")
      ids.add(b.attrs.asset);
    b.content?.forEach(visit);
  }
  visit(doc);
  return [...ids];
}
function fileRefs(r: Resource) {
  if (r.kind === "note") return fileRefsFromDoc(r.doc);
  const ids = new Set<string>();
  if (r.kind === "table") {
    const table = readSheet(r);
    for (const f of table.fields ?? [])
      if (f.type === "attachment")
        for (const row of table.rows) {
          try {
            const list = JSON.parse(row.cells[f.id] || "[]");
            for (let i = 0; i < list.length; i += 2) ids.add(list[i]);
          } catch {}
        }
  }
  return [...ids];
}
type Info = {
  missing?: boolean;
  id: string;
  name: string;
  size: number;
  createdAt?: number;
  refs: Resource[];
};
export function AttachmentManager() {
  const { db, all: items, open } = useContext(Workspace);
  const [error, warn] = useState(""),
    [revision, refresh] = useState(0);
  async function repair(id: string, file?: File) {
    try {
      warn("");
      if (file) await db.putAsset(file, id);
      else {
        const [asset] = await files([id]);
        await db.repairAsset(asset);
      }
      refresh((n) => n + 1);
      window.dispatchEvent(new Event("luma-asset"));
      window.dispatchEvent(new Event("luma-sync"));
    } catch {
      warn(tr("恢复失败，请检查网络或选择相同的原文件"));
    }
  }
  const [shown, show] = useState(false),
    [rows, set] = useState<Info[]>([]),
    [query, search] = useState(""),
    [unused, filter] = useState(false),
    [cloud, synced] = useState<Set<string>>(),
    [index, change] = useState(-1);
  useEffect(() => {
    if (!shown) return;
    let live = true;
    synced(undefined);
    if (online)
      api<{ assets: string[] }>("pull?since=9007199254740991")
        .then((r) => {
          if (live) synced(new Set(r.assets));
        })
        .catch(() => {});
    async function load() {
      const refs = new Map<string, Resource[]>();
      for (const r of items.filter((r) => !r.deleted && !r.purged))
        for (const id of fileRefs(r))
          refs.set(id, [...(refs.get(id) ?? []), r]);
      const list: Info[] = [];
      for (const id of await db.assetIds()) {
        const a = await db.asset(id);
        if (!live) return;
        if (a)
          list.push({
            id,
            name: a.name,
            size: assetBytes(a.data.slice(a.data.indexOf(",") + 1)),
            createdAt: a.createdAt,
            refs: refs.get(id) ?? [],
          });
      }
      const known = new Set(list.map((r) => r.id));
      for (const [id, targets] of refs)
        if (!known.has(id))
          list.push({
            id,
            name: tr("附件缺失") + " · " + id.slice(0, 12),
            refs: targets,
            size: 0,
            missing: true,
          });
      if (live)
        set(list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)));
    }
    void load();
    return () => {
      live = false;
    };
  }, [shown, db, items, revision]);
  const visible = rows.filter(
    (r) =>
      (!unused || !r.refs.length) &&
      r.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="settings-row mb-5">
      <h2>{tr("工作区附件")}</h2>
      <Button
        data-search={tr("附件管理")}
        variant="outline"
        onClick={() => show(true)}
      >
        {tr("附件管理")}
      </Button>
      <Dialog open={shown} onOpenChange={show}>
        <DialogContent className="sm:max-w-3xl">
          <DialogTitle>
            {tr("工作区附件")} · {rows.length}
          </DialogTitle>
          <div className="flex gap-2">
            <Input
              placeholder={tr("搜索附件")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <Button
              aria-pressed={unused}
              variant={unused ? "default" : "outline"}
              onClick={() => filter(!unused)}
            >
              {tr("未引用")}
            </Button>
          </div>
          <div className="overflow-auto max-h-[60vh] divide-y divide-border">
            {error && <p role="alert">{error}</p>}
            {visible.map((r, i) => (
              <div key={r.id} className="flex items-center gap-3 py-3">
                <Paperclip className="size-4" />
                <div className="min-w-0 flex-1">
                  <button
                    className="block truncate max-w-full font-medium"
                    disabled={r.missing}
                    onClick={() => change(i)}
                  >
                    {r.name}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {(r.size / 1048576).toFixed(2)} MB ·{" "}
                    {r.createdAt ? new Date(r.createdAt).toLocaleString() : "—"}{" "}
                    ·{" "}
                    {cloud
                      ? cloud.has(r.id)
                        ? tr("已同步")
                        : tr("待同步")
                      : online
                        ? tr("状态未知")
                        : tr("仅本地")}
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {r.refs.length
                      ? r.refs.map((x) => (
                          <button
                            key={x.id}
                            className="underline"
                            onClick={() => {
                              show(false);
                              const owner = items.find(
                                (t) => t.id === x.detailOf?.table,
                              );
                              if (x.detailOf && owner) {
                                sessionStorage.setItem(
                                  prefix + "reminder-row:" + owner.id,
                                  x.detailOf.row,
                                );
                                open(owner);
                                window.dispatchEvent(new Event("luma-record"));
                              } else open(x);
                            }}
                          >
                            {x.title || tr("未命名")}
                          </button>
                        ))
                      : tr("未引用")}
                  </div>
                </div>
                {r.missing ? (
                  <div className="grid gap-1 text-xs">
                    {online && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => repair(r.id)}
                      >
                        {tr("从云端补回")}
                      </Button>
                    )}
                    <label>
                      {tr("补回原文件")}
                      <Input
                        type="file"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void repair(r.id, file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => change(i)}>
                    {tr("预览")}
                  </Button>
                )}
              </div>
            ))}
            {!visible.length && (
              <p className="p-8 text-center text-muted-foreground">
                {tr("没有匹配结果")}
              </p>
            )}
          </div>
          <Dialog
            open={index >= 0}
            onOpenChange={(o) => {
              if (!o) change(-1);
            }}
          >
            {visible[index] && (
              <Preview
                index={index}
                change={change}
                ids={visible.map((r) => r.id)}
              />
            )}
          </Dialog>
        </DialogContent>
      </Dialog>
    </div>
  );
}
