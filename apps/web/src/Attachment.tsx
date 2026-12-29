import { NoteFile } from "./NoteFile";
import { FieldSelect } from "./BoardSelect";
import { imageStyleSchema, type ImageStyle } from "@luma/contracts";
import { useRef, useEffect, useState, useContext, lazy, Suspense } from "react";
import {
  Eye,
  SlidersHorizontal,
  Paperclip,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  assetBytes,
  readSheet,
  type Resource,
  type Block,
} from "@luma/contracts";
import { urlOf } from "./asset-url";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogTitle, DialogContent } from "./ui/dialog";
import { Workspace } from "./workspace-context";
import { api, files } from "./sync";
import { tr } from "./i18n";
import { online, prefix } from "./spaces";
const Pdf = lazy(() => import("./PdfReader"));
export function useFile(id: string) {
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
  if (file.type.startsWith("audio/"))
    return thumb ? (
      <Paperclip />
    ) : (
      <audio
        controls
        preload="metadata"
        src={file.url}
        aria-label={file.name}
      />
    );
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
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLMediaElement
        )
          return;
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
function NoteImage({
  file,
  style,
  edit,
  preview,
  settings,
}: {
  file: ReturnType<typeof urlOf>;
  style?: ImageStyle;
  edit?: (attrs: Record<string, unknown>) => void;
  preview: () => void;
  settings: (width: number) => void;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSmall(width < 110 || height < 100);
    });
    observer.observe(image.current!);
    return () => observer.disconnect();
  }, []);
  const drag = useRef<{
    id: number;
    x: number;
    percent: number;
    scale: number;
  }>();
  const [draft, resize] = useState<number>();
  const width = draft ?? style?.width;
  const align = style?.align ?? "center";
  function measure() {
    const el = frame.current!;
    const available = Math.max(1, el.parentElement!.clientWidth);
    return {
      available,
      percent: (el.getBoundingClientRect().width * 100) / available,
    };
  }
  function clamp(value: number) {
    return Math.min(100, Math.max(10, Math.round(value)));
  }
  function save(value: number) {
    edit?.({
      imageStyle: { align, caption: style?.caption ?? "", width: clamp(value) },
    });
  }
  return (
    <span
      ref={frame}
      className="note-image block max-w-full"
      style={{
        width: width ? width + "%" : "fit-content",
        minWidth: width ? undefined : "min(100%, 96px)",
        marginLeft: align === "left" ? 0 : "auto",
        marginRight: align === "right" ? 0 : "auto",
      }}
    >
      <span
        className="relative block"
        data-small={small || undefined}
        data-align={align}
        data-resizing={draft !== undefined || undefined}
      >
        <button
          type="button"
          className="block w-full cursor-zoom-in"
          onClick={preview}
        >
          <img
            ref={image}
            alt={file.name}
            src={file.url}
            draggable={false}
            className={
              "block mx-auto max-w-full h-auto rounded-sm select-none " +
              (width ? "w-full" : "max-h-[75vh]")
            }
          />
        </button>
        <span className="note-image-tools absolute top-3 right-3 flex gap-0.5 p-1 rounded-xl bg-neutral-900/85 text-white backdrop-blur-md">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={tr("预览")}
            title={tr("预览")}
            onClick={preview}
          >
            <Eye />
          </Button>
          {edit && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={tr("图片设置")}
              title={tr("图片设置")}
              onClick={() => settings(style?.width ?? clamp(measure().percent))}
            >
              <SlidersHorizontal />
            </Button>
          )}
        </span>
        {edit &&
          ([-1, 1] as const).map((side) => (
            <span
              key={side}
              role="separator"
              aria-label={tr("调整图片宽度")}
              aria-orientation="vertical"
              aria-valuemin={10}
              aria-valuemax={100}
              aria-valuenow={width}
              tabIndex={0}
              className={
                "note-image-grip absolute top-1/2 -translate-y-1/2 w-5 h-12 cursor-ew-resize touch-none place-items-center " +
                (side === -1 ? "left-0" : "right-0")
              }
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
                  return;
                e.preventDefault();
                e.stopPropagation();
                save(
                  e.key === "Home"
                    ? 10
                    : e.key === "End"
                      ? 100
                      : measure().percent +
                        (e.key === "ArrowRight" ? 5 : -5) * side,
                );
              }}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                const { percent, available } = measure();
                drag.current = {
                  id: e.pointerId,
                  x: e.clientX,
                  percent,
                  scale: (side * (align === "center" ? 200 : 100)) / available,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (d?.id === e.pointerId)
                  resize(clamp(d.percent + (e.clientX - d.x) * d.scale));
              }}
              onPointerUp={(e) => {
                const d = drag.current;
                if (d?.id === e.pointerId && e.clientX !== d.x)
                  save(d.percent + (e.clientX - d.x) * d.scale);
              }}
              onLostPointerCapture={() => {
                drag.current = undefined;
                resize(undefined);
              }}
            >
              <span className="w-1.5 h-10 rounded-full border border-white/70 bg-black/60" />
            </span>
          ))}
      </span>
      {style?.caption && (
        <small
          className="mt-3 block text-muted-foreground break-words"
          style={{ textAlign: align }}
        >
          {style.caption}
        </small>
      )}
    </span>
  );
}

export function AssetLink({
  id,
  title,
  imageStyle,
  inNote = false,
  imageEditor,
  gallery: source = [id],
}: {
  id: string;
  title: string;
  imageStyle?: unknown;
  inNote?: boolean;
  imageEditor?: (attrs: Record<string, unknown>) => void;
  gallery?: string[] | (() => string[]);
}) {
  const { db } = useContext(Workspace);
  const [saving, wait] = useState(false);
  const [settings, configure] = useState(false);
  const [initialWidth, setInitialWidth] = useState(100);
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
  const photo = image && inNote;
  return (
    <span
      className={
        inNote
          ? "block min-w-0"
          : "inline-flex flex-wrap items-center gap-1 min-w-0"
      }
    >
      {photo ? (
        <NoteImage
          file={file}
          style={style}
          edit={imageEditor}
          preview={launch}
          settings={(width) => {
            setInitialWidth(width);
            fail("");
            configure(true);
          }}
        />
      ) : inNote ? (
        <NoteFile
          file={file}
          title={title}
          preview={preview ? launch : undefined}
        />
      ) : (
        <>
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
        </>
      )}
      {photo && imageEditor && (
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
                    !/^image\/(png|jpeg|gif|webp|avif)$/.test(replacement.type)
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
                  defaultValue={initialWidth}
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
