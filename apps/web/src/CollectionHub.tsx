import { useContext, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ExternalLink,
  FilePlus2,
  ImagePlus,
  Inbox,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  clipText,
  clipURL,
  isClip,
  type Clip,
  type Block,
  type Resource,
  type CollectionMeta,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Dialog, DialogContent, DialogTitle, DialogFooter } from "./ui/dialog";
import { BoardSelect } from "./BoardSelect";
import { useFile } from "./Attachment";
import { tr, locale } from "./i18n";
import "./collection.css";

type Note = Extract<Resource, { kind: "note" }>;
type Props = {
  captureRequest?: { key: number; selection: string; draft?: string };
  onCaptureOpened: () => void;
  convert: (
    clip: Clip,
    note: Note,
    archive: boolean,
  ) => Promise<boolean | void> | undefined;
};
function paragraph(text: string): Block {
  return {
    type: "paragraph",
    attrs: { block_id: crypto.randomUUID() },
    ...(text ? { content: [{ type: "text", text }] } : {}),
  };
}
function imageIds(item: Clip) {
  return (item.doc.content ?? []).flatMap((b) =>
    typeof b.attrs?.asset === "string" ? [b.attrs.asset] : [],
  );
}
function Picture({ id }: { id: string }) {
  const file = useFile(id);
  return file?.type.startsWith("image/") ? (
    <img src={file.url} alt={file.name} />
  ) : null;
}
function preview(item: Clip) {
  const text = clipText(item.doc).trim(),
    url = clipURL(text),
    host = url ? new URL(url).hostname : "",
    images = imageIds(item);
  const kind = images.length
    ? "图片"
    : url
      ? /(^|\.)(bilibili\.com|youtube\.com|youtu\.be|douyin\.com|vimeo\.com)$/i.test(
          host,
        ) || /\.(mp4|webm)(\?|$)/i.test(url)
        ? "视频"
        : "网页"
      : "文字";
  const date = new Date(item.collection.capturedAt);
  const time = date.toLocaleString(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return { item, text, url, host, images, kind, time };
}
const views = ["收集箱", "星标", "已归档", "回收站"];
const types = ["全部", "网页", "图片", "文字", "视频"];
export default function CollectionHub({
  captureRequest,
  onCaptureOpened,
  convert,
}: Props) {
  const { all, ready, save, db, items } = useContext(Workspace);
  const [view, setView] = useState(0),
    [kind, setKind] = useState("全部"),
    [q, search] = useState(""),
    [folder, filter] = useState("");
  const [picked, pick] = useState(""),
    [detail, setDetail] = useState(false),
    [limit, more] = useState(60);
  const [dialog, show] = useState<"new" | "edit" | "convert">(),
    [source, setSource] = useState<Clip>();
  const [body, write] = useState(""),
    [memo, note] = useState(""),
    [dest, move] = useState(""),
    [title, rename] = useState("");
  const [photo, attach] = useState<File>(),
    [append, setAppend] = useState(false),
    [target, choose] = useState(""),
    [archive, setArchive] = useState(true);
  const [busy, wait] = useState(false),
    [err, warn] = useState(""),
    [notice, notify] = useState("");
  const data = useMemo(
    () =>
      all
        .filter(isClip)
        .filter((x) => !x.deleted)
        .sort(
          (a, b) =>
            Date.parse(b.collection.capturedAt) -
            Date.parse(a.collection.capturedAt),
        )
        .map(preview),
    [all],
  );
  const folders = Array.from(
    new Set([
      "稍后读",
      "灵感",
      ...data.map((r) => r.item.collection.folder).filter(Boolean),
    ]),
  );
  const rows = data.filter((r) => {
    const c = r.item.collection;
    return (
      (view === 3
        ? c.trashed
        : !c.trashed &&
          (view === 1 ? c.starred : view === 2 ? c.archived : !c.archived)) &&
      (!folder || c.folder === folder) &&
      (kind === "全部" || r.kind === kind) &&
      [r.text, r.item.title, c.memo, c.source, c.folder, ...(c.tags ?? [])].some((t) =>
        t.toLowerCase().includes(q.trim().toLowerCase()),
      )
    );
  });
  const selected = rows.find((r) => r.item.id === picked) ?? rows[0];
  const existing = items.filter(
    (r): r is Note =>
      r.kind === "note" &&
      !r.pageStyle?.locked &&
      !r.pageStyle?.board &&
      !r.pageStyle?.noteMap,
  );
  const parents = all.filter((r) => r.kind === "folder" && !r.deleted);
  function start(text: string) {
    setSource(undefined);
    write(text);
    note("");
    move(folder);
    attach(undefined);
    warn("");
    show("new");
  }
  useEffect(() => {
    if (captureRequest) {
      start(captureRequest.draft || captureRequest.selection);
      onCaptureOpened();
    }
  }, [captureRequest]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  function reset() {
    setDetail(false);
    more(60);
    pick("");
  }
  async function run(job: () => Promise<void>) {
    if (busy || !ready) return;
    wait(true);
    warn("");
    try {
      await job();
    } catch (e) {
      warn(e instanceof Error ? tr(e.message) : tr("保存失败"));
    } finally {
      wait(false);
    }
  }
  function check(ok: boolean | void | undefined) {
    if (!ok) throw Error("视图已更新，请重新打开");
  }
  function update(item: Clip, patch: Partial<CollectionMeta>) {
    return run(async () => {
      check(
        await save(
          { ...item, collection: { ...item.collection, ...patch } },
          { op: "command", label: tr("整理收集") },
        ),
      );
      if ("archived" in patch || "trashed" in patch) setDetail(false);
    });
  }
  function submit() {
    return run(async () => {
      if (dialog === "new") {
        const text = body.trim();
        if (!text && !photo) throw Error("请填写内容或选择图片");
        const url = clipURL(text);
        const heading =
          text
            .replace(url || "", "")
            .trim()
            .split("\n")[0] ||
          (url && new URL(url).hostname) ||
          photo?.name ||
          tr("图片");
        const blocks: Block[] = text.split("\n").map(paragraph);
        if (photo) {
          const asset = await db.putAsset(photo);
          blocks.push({
            type: "resourceEmbed",
            attrs: {
              block_id: crypto.randomUUID(),
              asset: asset.id,
              title: photo.name,
            },
          });
        }
        const item: Clip = {
          id: crypto.randomUUID(),
          title: heading.slice(0, 500),
          parent: null,
          revision: 0,
          kind: "note",
          doc: { type: "doc", content: blocks },
          collection: {
            capturedAt: new Date().toISOString(),
            source: "Luma",
            folder: dest.trim(),
            memo,
            archived: false,
            starred: false,
            trashed: false,
          },
        };
        check(await save(item, { op: "create", initial: item }));
        setView(0);
        filter("");
        search("");
        setKind("全部");
        pick(item.id);
        setDetail(false);
        notify(tr("已收集"));
      } else if (source && dialog === "edit") {
        check(
          await save(
            {
              ...source,
              title: title.trim(),
              collection: { ...source.collection, memo, folder: dest.trim() },
            },
            { op: "command", label: tr("整理收集") },
          ),
        );
        notify(tr("已保存"));
      } else if (source && dialog === "convert") {
        const old = existing.find((r) => r.id === target);
        if (append && !old) throw Error("请选择笔记");
        const blocks = structuredClone(source.doc.content ?? []);
        for (const b of blocks)
          b.attrs = { ...b.attrs, block_id: crypto.randomUUID() };
        if (source.collection.memo)
          blocks.push(paragraph(tr("备注") + " · " + source.collection.memo));
        const result: Note =
          append && old
            ? {
                ...old,
                doc: {
                  ...old.doc,
                  content: [
                    ...(old.doc.content ?? []),
                    paragraph(source.title),
                    ...blocks,
                  ],
                },
              }
            : {
                id: crypto.randomUUID(),
                title: title.trim(),
                kind: "note",
                revision: 0,
                parent: target || null,
                doc: { type: "doc", content: blocks },
              };
        check(await convert(source, result, archive));
        notify(tr("已转为笔记"));
        setDetail(false);
      }
      show(undefined);
    });
  }
  function actions(item: Clip) {
    const c = item.collection;
    if (c.trashed)
      return (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => update(item, { trashed: false })}
        >
          <Undo2 />
          {tr("恢复")}
        </Button>
      );
    return (
      <>
        <Button
          variant="ghost"
          size="icon"
          aria-label={tr(c.starred ? "取消星标" : "添加星标")}
          disabled={busy}
          onClick={() => update(item, { starred: !c.starred })}
        >
          <Star fill={c.starred ? "#f1a02b" : "none"} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={tr(c.archived ? "取消归档" : "归档")}
          disabled={busy}
          onClick={() => update(item, { archived: !c.archived })}
        >
          {c.archived ? <ArchiveRestore /> : <Archive />}
        </Button>
      </>
    );
  }
  function edit(item: Clip, mode: "edit" | "convert") {
    setSource(item);
    note(item.collection.memo);
    move(item.collection.folder);
    rename(item.title);
    choose("");
    setArchive(true);
    setAppend(false);
    warn("");
    show(mode);
  }
  const src = selected?.item;
  return (
    <section
      aria-label={tr("收集箱")}
      className={"collections" + (detail && selected ? " show-detail" : "")}
    >
      <div className="collect-list">
        <div className="collect-head">
          <h1>{tr("收集箱")}</h1>
          <Button
            disabled={!ready}
            size="icon"
            className="collect-primary"
            aria-label={tr("快速收集")}
            onClick={() => start("")}
          >
            <Plus />
          </Button>
        </div>
        <div className="collect-search">
          <Search size={16} />
          <Input
            value={q}
            aria-label={tr("搜索收集内容")}
            placeholder={tr("搜索收集内容、来源或摘要…")}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        </div>
        <div className="collect-tabs">
          {views.map((v, i) => (
            <Button
              key={v}
              variant="ghost"
              size="sm"
              aria-pressed={view === i}
              onClick={() => {
                setView(i);
                reset();
              }}
            >
              {tr(v)}
            </Button>
          ))}
        </div>
        <div className="collect-types">
          {types.map((t) => (
            <Button
              key={t}
              size="sm"
              variant="ghost"
              aria-pressed={kind === t}
              onClick={() => {
                setKind(t);
                reset();
              }}
            >
              {tr(t)}
            </Button>
          ))}
        </div>
        <div className="collect-folders">
          <span>{tr("收藏夹")}</span>
          {["", ...folders].map((f) => (
            <Button
              key={f}
              size="xs"
              variant="ghost"
              aria-pressed={folder === f}
              onClick={() => {
                filter(f);
                reset();
              }}
            >
              {f || tr("全部")}
            </Button>
          ))}
        </div>
        <div className="collect-scroll">
          {rows
            .slice(0, limit)
            .map(({ item, text, url, host, images, time }) => (
              <article key={item.id} className={src === item ? "chosen" : ""}>
                <button
                  className="collect-row"
                  onClick={() => {
                    pick(item.id);
                    setDetail(true);
                  }}
                >
                  <span>
                    <strong>{item.title}</strong>
                    <span className="collect-excerpt">
                      {item.collection.memo ||
                        text
                          .replace(url || "", "")
                          .trim()
                          .replace(item.title, "")}
                    </span>
                    <small>
                      {host || item.collection.source} · {time}
                    </small>
                  </span>
                  {images[0] && <Picture id={images[0]} />}
                </button>
                <div className="collect-mobile-actions">{actions(item)}</div>
              </article>
            ))}
          {!rows.length && (
            <p className="collect-empty">
              {!ready
                ? tr("加载中…")
                : q || folder || kind !== "全部"
                  ? tr("没有匹配的内容")
                  : view
                    ? tr("暂无内容")
                    : tr("点 + 收集链接、文字或图片")}
            </p>
          )}
          {rows.length > limit && (
            <Button variant="ghost" onClick={() => more(limit + 60)}>
              {tr("加载更多")}
            </Button>
          )}
        </div>
      </div>
      {src && selected ? (
        <div className="collect-detail" key={src.id}>
          <div className="collect-tools">
            <Button
              className="collect-back"
              variant="ghost"
              size="icon"
              aria-label={tr("返回")}
              onClick={() => setDetail(false)}
            >
              <ArrowLeft />
            </Button>
            {selected.url && (
              <a href={selected.url} target="_blank" rel="noopener noreferrer">
                {tr("打开原文")}
                <ExternalLink size={14} />
              </a>
            )}
            <span style={{ flex: 1 }} />
            {!src.collection.trashed && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={tr("编辑")}
                onClick={() => edit(src, "edit")}
              >
                <Pencil />
              </Button>
            )}
            {actions(src)}
            {!src.collection.trashed && (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={tr("移到回收站")}
                  onClick={() => update(src, { trashed: true })}
                >
                  <Trash2 />
                </Button>
                <Button
                  className="collect-primary"
                  onClick={() => edit(src, "convert")}
                >
                  <FilePlus2 />
                  {tr("转为笔记")}
                </Button>
              </>
            )}
          </div>
          <div className="collect-reader">
            <h2>{src.title}</h2>
            <small>
              {[
                src.collection.source,
                selected.time,
                selected.host,
                src.collection.folder,
                ...(src.collection.tags ?? []).map((tag) => "#" + tag),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {selected.images.map((id, i) => (
              <Picture key={i} id={id} />
            ))}
            {selected.url && (
              <a href={selected.url} target="_blank" rel="noopener noreferrer">
                {selected.url}
              </a>
            )}
            <p>{selected.text.replace(selected.url || "", "").trim()}</p>
            <aside>
              <strong>{tr("备注")}</strong>
              <p>{src.collection.memo || "—"}</p>
            </aside>
          </div>
        </div>
      ) : (
        <div className="collect-detail collect-empty">
          <Inbox size={36} />
          {tr("选择一条收集查看详情")}
        </div>
      )}
      {!dialog && (err || notice) && (
        <div className="collect-status" role="status">
          {err || notice}
        </div>
      )}
      <Dialog
        open={!!dialog}
        onOpenChange={(v) => {
          if (!v && !busy) {
            show(undefined);
            warn("");
          }
        }}
      >
        <DialogContent className="collect-dialog">
          <DialogTitle>
            {tr(
              dialog === "convert"
                ? "转为笔记"
                : dialog === "edit"
                  ? "编辑收集"
                  : "保存到收集箱",
            )}
          </DialogTitle>
          {dialog === "new" ? (
            <>
              <textarea
                className="collect-input"
                aria-label={tr("记录内容")}
                placeholder={tr("记点什么，或粘贴链接…")}
                value={body}
                maxLength={100000}
                onChange={(e) => write(e.target.value)}
              />
              <label className="collect-upload">
                <ImagePlus size={18} />
                {photo?.name || tr("添加图片")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,image/avif"
                  onChange={(e) => attach(e.target.files?.[0])}
                />
              </label>
            </>
          ) : dialog === "edit" ? (
            <Input
              aria-label={tr("标题")}
              value={title}
              maxLength={500}
              onChange={(e) => rename(e.target.value)}
            />
          ) : null}
          {dialog === "convert" ? (
            <>
              <div className="collect-tabs">
                {["新建笔记", "追加到已有笔记"].map((label, i) => (
                  <Button
                    key={i}
                    variant="ghost"
                    aria-pressed={append === !!i}
                    onClick={() => {
                      setAppend(!!i);
                      choose("");
                    }}
                  >
                    {tr(label)}
                  </Button>
                ))}
              </div>
              {!append && (
                <label>
                  {tr("笔记标题")}
                  <Input
                    value={title}
                    maxLength={500}
                    onChange={(e) => rename(e.target.value)}
                  />
                </label>
              )}
              <BoardSelect
                label={tr("保存位置")}
                value={target}
                change={choose}
                options={[
                  { value: "", label: tr(append ? "请选择笔记" : "个人空间") },
                  ...(append ? existing : parents).map((x) => ({
                    value: x.id,
                    label: x.title,
                  })),
                ]}
              />
              <aside>
                {source?.title}
                <p>{source?.collection.memo}</p>
              </aside>
              <label className="collect-switch">
                {tr("转存后归档原条目")}
                <Switch checked={archive} onCheckedChange={setArchive} />
              </label>
            </>
          ) : (
            <>
              <label>
                {tr("备注")}
                <Input
                  maxLength={5000}
                  value={memo}
                  onChange={(e) => note(e.target.value)}
                />
              </label>
              <label>
                {tr("收藏夹")}
                <Input
                  value={dest}
                  placeholder={tr("收集箱")}
                  maxLength={80}
                  onChange={(e) => move(e.target.value)}
                />
              </label>
              <div className="collect-types">
                {["", ...folders].map((f) => (
                  <Button
                    key={f}
                    variant="ghost"
                    aria-pressed={f === dest}
                    onClick={() => move(f)}
                  >
                    {f || tr("收集箱")}
                  </Button>
                ))}
              </div>
            </>
          )}
          {err && <p role="alert">{err}</p>}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                show(undefined);
                warn("");
              }}
            >
              {tr("取消")}
            </Button>
            <Button
              className="collect-primary"
              disabled={
                busy ||
                !ready ||
                (dialog === "new"
                  ? !body.trim() && !photo
                  : append
                    ? !target
                    : !title.trim())
              }
              onClick={submit}
            >
              {tr(
                dialog === "new"
                  ? "收集"
                  : dialog === "edit"
                    ? "保存"
                    : append
                      ? archive
                        ? "追加并归档"
                        : "追加"
                      : archive
                        ? "创建并归档"
                        : "创建",
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
