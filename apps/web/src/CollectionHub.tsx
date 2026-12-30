import {CollectionPreview} from "./CollectionPreview";
import { useContext, useEffect, useMemo, useState } from "react";
import {
  Copy,
  ChevronDown,
  Link2,
  MoreHorizontal,
  Share2,
  FileText,
  Image as Photo,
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
  clipLinks,
  clipSite,
  clipCodes,
  cleanClipLink,
  editedClipDoc,
  isClip,
  type Clip,
  type Block,
  type Resource,
  type CollectionMeta,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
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
function Picture({ id, full = false }: { id: string; full?: boolean }) {
  const file = useFile(id);
  const [large, zoom] = useState(false);
  if (!file?.type.startsWith("image/")) return null;
  const img = <img src={file.url} alt={file.name} />;
  return full ? (
    <div className="clip-photo">
      <button onClick={() => zoom(true)} aria-label={tr("查看大图")}>
        {img}
      </button>
      <a href={file.url} download={file.name}>
        {tr("保存图片")}
      </a>
      <Dialog open={large} onOpenChange={zoom}>
        <DialogContent className="clip-large">
          <DialogTitle>{file.name}</DialogTitle>
          {img}
        </DialogContent>
      </Dialog>
    </div>
  ) : (
    img
  );
}
function displayTitle(item: Clip) {
  const { body, links } = clipLinks(item.title);
  return body || (links.length ? clipSite(links[0]) : item.title);
}
function preview(item: Clip) {
  const text = clipText(item.doc).trim(),
    { body, links } = clipLinks(text),
    url = links[0],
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
  return {
    item,
    text,
    body,
    links,
    url,
    host,
    images,
    kind,
    time,
    origin: url ? clipSite(url) : item.collection.source,
  };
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
  const [tagText, setTags] = useState(""),
    [linkText, setLinks] = useState("");
  const [photo, attach] = useState<File>(),
    [append, setAppend] = useState(false),
    [target, choose] = useState(""),
    [archive, setArchive] = useState(true);
  const [busy, wait] = useState(false),
    [err, warn] = useState(""),
    [notice, notify] = useState(""),
    [undoArchive, setUndoArchive] = useState<{
      id: string;
      archived: boolean;
    } | null>(null);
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
      [
        r.text,
        r.item.title,
        c.memo,
        c.source,
        c.folder,
        ...(c.tags ?? []),
      ].some((t) => t.toLowerCase().includes(q.trim().toLowerCase()))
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
    setTags("");
    setLinks("");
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
    const timer = setTimeout(
      () => {
        notify("");
        setUndoArchive(null);
      },
      undoArchive ? 4000 : 3000,
    );
    return () => clearTimeout(timer);
  }, [notice, undoArchive]);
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
  function update(
    item: Clip,
    patch: Partial<CollectionMeta>,
    withUndo = true,
  ) {
    return run(async () => {
      check(
        await save(
          { ...item, collection: { ...item.collection, ...patch } },
          { op: "command", label: tr("整理收集") },
        ),
      );
      if ("archived" in patch || "trashed" in patch) setDetail(false);
      if ("archived" in patch && typeof patch.archived === "boolean") {
        if (withUndo) {
          setUndoArchive({ id: item.id, archived: !patch.archived });
          notify(tr(patch.archived ? "已归档" : "已取消归档"));
        } else {
          setUndoArchive(null);
          notify("");
        }
      }
    });
  }
  function revertArchive() {
    if (!undoArchive) return;
    const target = all.find(
      (r): r is Clip => isClip(r) && !r.deleted && r.id === undoArchive.id,
    );
    if (!target) {
      setUndoArchive(null);
      notify("");
      return;
    }
    return update(target, { archived: undoArchive.archived }, false);
  }
  function submit() {
    return run(async () => {
      const tags = [...new Set(tagText.split(/[,，、#\s]+/).filter(Boolean))];
      if (
        dialog !== "convert" &&
        (tags.length > 12 || tags.some((t) => t.length > 32))
      )
        throw Error("最多 12 个标签，每个最多 32 字");
      if (dialog === "new") {
        const text = body.trim();
        if (!text && !photo) throw Error("请填写内容或选择图片");
        const {
          body: plain,
          links: [url],
        } = clipLinks(text);
        const heading =
          plain.trim().split("\n")[0] ||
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
            tags,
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
        const raw = clipText(source.doc).trim(),
          prev = clipLinks(raw);
        const urls = linkText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
        if (urls.some((u) => clipLinks(u).links[0] !== u))
          throw Error("请每行填写一个有效的 HTTP 或 HTTPS 链接");
        const changed =
          prev.body !== body || prev.links.join("\n") !== urls.join("\n");
        const text = changed
          ? [body.trim(), ...urls].filter(Boolean).join("\n")
          : raw;
        const doc = editedClipDoc(source.doc, text, paragraph);
        check(
          await save(
            {
              ...source,
              title: title.trim(),
              doc,
              collection: {
                ...source.collection,
                memo,
                tags,
                folder: dest.trim(),
                ...(changed
                  ? { original: source.collection.original ?? raw }
                  : {}),
              },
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
  function actions(item: Clip, includeArchive = true) {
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
          title={tr(c.starred ? "取消星标" : "添加星标")}
          disabled={busy}
          onClick={() => update(item, { starred: !c.starred })}
        >
          <Star fill={c.starred ? "#f1a02b" : "none"} />
        </Button>
        {includeArchive && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={tr(c.archived ? "取消归档" : "归档")}
            title={tr(c.archived ? "取消归档" : "归档")}
            disabled={busy}
            onClick={() => update(item, { archived: !c.archived })}
          >
            {c.archived ? <ArchiveRestore /> : <Archive />}
          </Button>
        )}
      </>
    );
  }
  function edit(item: Clip, mode: "edit" | "convert") {
    setSource(item);
    note(item.collection.memo);
    const part = clipLinks(clipText(item.doc).trim());
    write(part.body);
    setLinks(part.links.join("\n"));
    setTags(item.collection.tags?.join(" ") ?? "");
    move(item.collection.folder);
    rename(item.title);
    choose("");
    setArchive(true);
    setAppend(false);
    warn("");
    show(mode);
  }
  const src = selected?.item;
  async function copy(text: string) {
    warn("");
    try {
      await navigator.clipboard.writeText(text);
      setUndoArchive(null);
      notify(tr("已复制"));
    } catch {
      warn(tr("无法写入剪贴板，请长按或选中文字复制"));
    }
  }
  function copies(url?: string) {
    if (!src || !selected) return null;
    const choices = [
      ...(url ? [["复制链接", url]] : []),
      ["复制正文", selected.body],
      ["复制全部", src.collection.original ?? selected.text],
      ...(url
        ? [
            [
              "复制 Markdown",
              "[" +
                displayTitle(src).replace(/([\[\]\\])/g, "\\$1") +
                "](<" +
                url +
                ">)",
            ],
            ["复制纯净链接", cleanClipLink(url)],
          ]
        : []),
    ];
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button size="icon" variant="ghost" aria-label={tr("复制为")} />
          }
        >
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {choices
            .filter(([, v]) => v)
            .map(([label, v]) => (
              <DropdownMenuItem key={label} onClick={() => copy(v)}>
                {tr(label)}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  async function share() {
    if (!selected) return;
    try {
      await navigator.share({
        title: displayTitle(selected.item),
        text: selected.text,
      });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        warn(tr("分享失败"));
    }
  }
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
            .map(({ item, body, url, origin, images, time, links }) => (
              <article key={item.id} className={src === item ? "chosen" : ""}>
                <button
                  className="collect-row"
                  onClick={() => {
                    pick(item.id);
                    setDetail(true);
                  }}
                >
                  <i className="clip-source" data-site={origin}>
                    {url ? (
                      <Link2 size={16} />
                    ) : images.length ? (
                      <Photo size={16} />
                    ) : (
                      <FileText size={16} />
                    )}
                  </i>
                  <span>
                    <strong>{displayTitle(item)}</strong>
                    <span className="collect-excerpt">
                      {item.collection.memo ||
                        body.trim().replace(item.title, "")}
                    </span>
                    <small>
                      {origin} · {time}
                      {links.length > 1
                        ? " · " + links.length + tr(" 个链接")
                        : ""}
                    </small>
                  </span>
                  {images[0] && <Picture id={images[0]} />}
                </button>
                {(!item.collection.trashed || url || body) && (
                  <div className="clip-quick-actions">
                    {!item.collection.trashed && (
                      <Button
                        className="clip-quick clip-quick-archive"
                        size="icon"
                        variant="ghost"
                        aria-label={tr(
                          item.collection.archived ? "取消归档" : "归档",
                        )}
                        title={tr(
                          item.collection.archived ? "取消归档" : "归档",
                        )}
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          update(item, { archived: !item.collection.archived });
                        }}
                      >
                        {item.collection.archived ? (
                          <ArchiveRestore />
                        ) : (
                          <Archive />
                        )}
                      </Button>
                    )}
                    {(url || body) && (
                      <Button
                        className="clip-quick"
                        size="icon"
                        variant="ghost"
                        aria-label={tr(url ? "复制链接" : "复制正文")}
                        title={tr(url ? "复制链接" : "复制正文")}
                        onClick={(e) => {
                          e.stopPropagation();
                          copy(url || body);
                        }}
                      >
                        <Copy />
                      </Button>
                    )}
                  </div>
                )}
                <div className="collect-mobile-actions">
                  {actions(item, false)}
                </div>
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
              title={tr("返回")}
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
                title={tr("编辑")}
                onClick={() => edit(src, "edit")}
              >
                <Pencil />
              </Button>
            )}
            {actions(src)}
            {!src.collection.trashed && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tr("更多操作")}
                        title={tr("更多操作")}
                      />
                    }
                  >
                    <MoreHorizontal />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {typeof navigator.share === "function" && (
                      <DropdownMenuItem onClick={share}>
                        <Share2 />
                        {tr("分享")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => update(src, { trashed: true })}
                    >
                      <Trash2 />
                      {tr("移到回收站")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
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
            <h2>{displayTitle(src)}</h2>
            <small>
              {[
                selected.origin,
                selected.time,

                src.collection.folder,
                ...(src.collection.tags ?? []).map((tag) => "#" + tag),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {selected.url?.startsWith("https://") && !src.collection.trashed && !/(^|\.)weixin\.qq\.com$/.test(new URL(selected.url).hostname) && <CollectionPreview key={src.id+selected.url} id={src.id} url={selected.url} title={displayTitle(src)} body={selected.body} onCopy={() => copy(selected.url!)}/>}
            {selected.images.map((id, i) => (
              <Picture key={i} id={id} full />
            ))}
            {selected.body && (
              <div className="clip-body">
                <p>{selected.body}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => copy(selected.body)}
                >
                  <Copy />
                  {tr("复制正文")}
                </Button>
                {!selected.url && copies()}
              </div>
            )}
            {selected.links.length > 1 && (
              <Button
                variant="ghost"
                onClick={() => copy(selected.links.join("\n"))}
              >
                {tr("全部复制")} · {selected.links.length}
              </Button>
            )}
            {selected.links.map((link) => {
              const u = new URL(link);
              return (
                <div className="clip-link" key={link}>
                  <i className="clip-source" data-site={clipSite(link)}>
                    <Link2 size={18} />
                  </i>
                  <a
                    href={link}
                    title={link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <strong>{u.host}</strong>
                    <small>{u.pathname + u.search + u.hash}</small>
                  </a>
                  <div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copy(link)}
                    >
                      <Copy />
                      {tr("复制链接")}
                    </Button>
                    {copies(link)}
                  </div>
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={tr("打开链接")}
                  >
                    <ExternalLink size={16} />
                  </a>
                </div>
              );
            })}
            {clipCodes(selected.text, selected.links).map((code) => (
              <Button
                key={code}
                size="sm"
                variant="outline"
                onClick={() => copy(code)}
              >
                <Copy />
                {code}
              </Button>
            ))}
            <div className="clip-memo">
              <strong>{tr("备注")}</strong>
              <p>{src.collection.memo || "—"}</p>
            </div>
            <details className="clip-original">
              <summary>{tr("查看原始内容")}</summary>
              <p>{src.collection.original ?? selected.text}</p>
              <Button
                variant="outline"
                onClick={() => copy(src.collection.original ?? selected.text)}
              >
                {tr("复制全部")}
              </Button>
            </details>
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
          <span>{err || notice}</span>
          {!err && undoArchive && (
            <button
              type="button"
              className="collect-undo"
              disabled={busy}
              onClick={revertArchive}
            >
              {tr("撤销")}
            </button>
          )}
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
            <>
              <label>
                {tr("标题")}
                <Input
                  aria-label={tr("标题")}
                  value={title}
                  maxLength={500}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                {tr("正文")}
                <textarea
                  aria-label={tr("正文")}
                  className="collect-input"
                  value={body}
                  maxLength={100000}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <label>
                {tr("原文链接")}
                <textarea
                  className="collect-input clip-edit-links"
                  aria-label={tr("原文链接")}
                  placeholder={tr("每行一个链接")}
                  value={linkText}
                  onChange={(e) => setLinks(e.target.value)}
                />
              </label>
            </>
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
              <div className="clip-memo">
                {source?.title}
                <p>{source?.collection.memo}</p>
              </div>
              <label className="collect-switch">
                {tr("转存后归档原条目")}
                <Switch checked={archive} onCheckedChange={setArchive} />
              </label>
            </>
          ) : (
            <>
              <label>
                {tr("标签")}
                <Input
                  placeholder={tr("空格或逗号分隔")}
                  value={tagText}
                  onChange={(e) => setTags(e.target.value)}
                />
              </label>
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
