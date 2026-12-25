import { useContext, useMemo, useRef, useState, useEffect } from "react";
import { Combobox } from "@base-ui/react/combobox";
import {
  FileText,
  Link2,
  Network,
  Scan,
  Plus,
  Minus,
  ArrowUpRight,
  Trash2,
} from "lucide-react";
import {
  cachedNoteLinkParts,
  isOrdinaryNote,
  noteTargets,
  noteLibrary,
  tagPath,
  relationshipGraph,
  setNoteRelation,
  visibleNoteIds,
  noteTagIds,
  noteMeta,
  type NoteEdge,
  type Resource,
  type NoteRelationshipSource,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { ComboboxContent } from "./ui/combobox";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "./ui/select";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog";
import { tr } from "./i18n";
import { jumpToNote } from "./NoteLinks";
import "./note-links.css";

type Candidate = ReturnType<typeof noteTargets>[number];
function NoteSelect({
  candidates,
  label,
  value,
  select,
}: {
  candidates: Candidate[];
  label: string;
  value?: string;
  select: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  return (
    <Combobox.Root
      items={candidates}
      itemToStringLabel={(c: Candidate) =>
        c.note.title +
        " · " +
        c.path +
        " · " +
        (noteMeta(c.note).aliases ?? []).join(" ")
      }
      value={null}
      onInputValueChange={setQuery}
      onValueChange={(c: Candidate | null) => {
        if (c) {
          select(c.note.id);
          setQuery("");
        }
      }}
    >
      <div className="note-map-locate">
        <FileText size={14} />
        <Combobox.Input
          placeholder={label}
          aria-label={label}
          value={query}
          title={candidates.find((x) => x.note.id === value)?.note.title}
        />
      </div>
      <ComboboxContent>
        <Combobox.Empty className="p-2 text-sm">{tr("无结果")}</Combobox.Empty>
        <Combobox.List className="max-h-72 overflow-auto p-1">
          {(c: Candidate) => (
            <Combobox.Item
              key={c.note.id}
              value={c}
              className="grid min-w-0 p-2 text-sm cursor-pointer rounded data-highlighted:bg-muted"
            >
              <strong className="truncate font-medium">
                {c.note.title || tr("未命名")}
              </strong>
              <small className="truncate text-muted-foreground">
                {c.path || tr("根目录")} · {c.note.id.slice(-8)}
              </small>
            </Combobox.Item>
          )}
        </Combobox.List>
      </ComboboxContent>
    </Combobox.Root>
  );
}

const W = 192,
  H = 92,
  GAP_X = 90,
  GAP_Y = 30;
type Graph = ReturnType<typeof relationshipGraph>;
function graphLayout(graph: Graph, center: string) {
  const columns = new Map<number, Graph["nodes"]>();
  const sides = new Map<string, number>([[center, 0]]);
  for (const n of graph.nodes) {
    if (!n.depth) continue;
    const toCenter = graph.edges.some(
      (e) => e.source === n.id && e.target === center,
    );
    const fromCenter = graph.edges.some(
      (e) => e.target === n.id && e.source === center,
    );
    const neighbor = graph.edges.find(
      (e) =>
        (e.source === n.id && sides.has(e.target)) ||
        (e.target === n.id && sides.has(e.source)),
    );
    const side =
      n.depth === 1
        ? toCenter && !fromCenter
          ? -1
          : 1
        : neighbor
          ? sides.get(
              neighbor.source === n.id ? neighbor.target : neighbor.source,
            ) || 1
          : 1;
    sides.set(n.id, side);
  }
  for (const n of graph.nodes) {
    const col = n.depth * (sides.get(n.id) ?? 1);
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col)!.push(n);
  }
  const max = Math.max(0, ...columns.keys()),
    min = Math.min(0, ...columns.keys());
  const height = Math.max(
    340,
    Math.max(1, ...[...columns.values()].map((nodes) => nodes.length)) *
      (H + GAP_Y) +
      60,
  );
  const width = (max - min + 1) * (W + GAP_X) - GAP_X + 100;
  const positions = new Map<string, { x: number; y: number }>();
  for (const [col, nodes] of columns) {
    const x = 50 + (col - min) * (W + GAP_X);
    for (const [i, node] of nodes.entries())
      positions.set(node.id, {
        x,
        y: (height - nodes.length * (H + GAP_Y) + GAP_Y) / 2 + i * (H + GAP_Y),
      });
  }
  return { width, height, positions };
}

export function NoteRelationshipGraph({
  initialCenter,
  resources,
}: {
  initialCenter?: string;
  resources: Resource[];
}) {
  const { all, guest, ready, save } = useContext(Workspace);
  const available = useMemo(
    () => (all.length ? all : resources),
    [all, resources],
  );
  const locked = !!guest || !ready;
  const visible = useMemo(() => visibleNoteIds(available), [available]);
  const candidates = useMemo(
    () => noteTargets(available, "", undefined, 20000),
    [available],
  );
  const [center, setCenter] = useState(
    initialCenter || candidates[0]?.note.id || "",
  );
  useEffect(() => {
    if (initialCenter && visible.has(initialCenter)) setCenter(initialCenter);
    else if (!visible.has(center)) setCenter(candidates[0]?.note.id ?? "");
  }, [initialCenter, visible, center, candidates]);
  const [hops, setHops] = useState<1 | 2>(1);
  const [source, setSource] = useState<NoteRelationshipSource>("all");
  const [tag, setTag] = useState("all");
  const config = useMemo(() => noteLibrary(available), [available]);
  const allEdges = useMemo(
    () =>
      available.flatMap((r) =>
        isOrdinaryNote(r) && visible.has(r.id)
          ? cachedNoteLinkParts(r).edges
          : [],
      ),
    [available, visible],
  );
  const graph = useMemo(
    () =>
      relationshipGraph(
        available,
        center,
        allEdges,
        hops,
        source,
        tag === "all" ? undefined : tag,
      ),
    [available, allEdges, center, source, hops, tag],
  );
  const layout = useMemo(() => graphLayout(graph, center), [graph, center]);
  const byId = useMemo(
    () => new Map(available.map((r) => [r.id, r])),
    [available],
  );
  const centerNote = byId.get(center);
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<"add" | "delete">();
  const [target, setTarget] = useState("");
  const [remove, setRemove] = useState<NoteEdge>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [selected, setSelected] = useState<NoteEdge>();
  const selectedEdge =
    selected &&
    graph.edges.find(
      (e) =>
        e.kind === "manual" &&
        e.source === selected.source &&
        e.target === selected.target,
    );
  function fit() {
    const el = viewport.current;
    if (!el) return;
    setZoom(
      Math.max(
        0.35,
        Math.min(
          1.4,
          el.clientWidth / layout.width,
          el.clientHeight / layout.height,
        ),
      ),
    );
    el.scrollTo(0, 0);
  }
  function focusCenter() {
    setZoom(1);
    requestAnimationFrame(() => {
      const el = viewport.current,
        p = layout.positions.get(center);
      if (el && p)
        el.scrollTo(
          Math.max(0, p.x + W / 2 - el.clientWidth / 2),
          Math.max(0, p.y + H / 2 - el.clientHeight / 2),
        );
    });
  }
  useEffect(focusCenter, [center, layout.width, layout.height]);
  async function change(adding: boolean) {
    if (busy || locked) return;
    const from = adding ? center : remove?.source;
    const to = adding ? target : remove?.target;
    const note = from && byId.get(from),
      targetNote = to && byId.get(to);
    if (!note || !to || (adding && (!targetNote || !visible.has(to)))) return;
    setBusy(true);
    setError("");
    try {
      const next = setNoteRelation(note, targetNote || undefined, to, adding);
      const ok = await save(next, {
        op: "command",
        label: tr("设置笔记语义关联"),
      });
      if (ok !== true) throw Error();
      setDialog(undefined);
      setSelected(undefined);
    } catch {
      setError(tr("关系未保存，请刷新后重试"));
    } finally {
      setBusy(false);
    }
  }
  const choose = (id: string) => {
    setCenter(id);
    setSelected(undefined);
    if (location.hash.startsWith("#/note-map/relationships/"))
      location.hash = "/note-map/relationships/" + id;
  };
  return (
    <div className="note-semantic-map" aria-label={tr("局部关系图")}>
      <div className="note-map-toolbar">
        <span className="text-xs text-muted-foreground">
          {tr("中心笔记")}:{" "}
          <strong className="text-foreground">
            {centerNote?.title || tr("未命名")}
          </strong>
        </span>
        <NoteSelect
          candidates={candidates}
          label={tr("搜索中心笔记")}
          value={center}
          select={choose}
        />
        <div className="flex border border-border rounded-md p-0.5">
          {([1, 2] as const).map((v) => (
            <Button
              key={v}
              size="xs"
              variant={hops === v ? "secondary" : "ghost"}
              aria-pressed={hops === v}
              onClick={() => setHops(v)}
            >
              {tr(v === 1 ? "一跳" : "两跳")}
            </Button>
          ))}
        </div>
        <Select
          value={source}
          onValueChange={(v) => v && setSource(v as NoteRelationshipSource)}
        >
          <SelectTrigger aria-label={tr("关系来源")} size="sm">
            <SelectValue>
              {tr(
                source === "all"
                  ? "全部来源"
                  : source === "body"
                    ? "正文引用"
                    : "手工关联",
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("全部来源")}</SelectItem>
            <SelectItem value="body">{tr("正文引用")}</SelectItem>
            <SelectItem value="manual">{tr("手工关联")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={tag} onValueChange={(v) => setTag(v ?? "all")}>
          <SelectTrigger aria-label={tr("关系标签筛选")} size="sm">
            <SelectValue>
              {tag === "all" ? tr("全部标签") : tagPath(config.tags ?? [], tag)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("全部标签")}</SelectItem>
            {(config.tags ?? [])
              .filter((t) => !t.mergedInto)
              .map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {tagPath(config.tags ?? [], t.id)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          disabled={
            locked ||
            !isOrdinaryNote(centerNote) ||
            !!centerNote.pageStyle?.locked
          }
          onClick={() => {
            setTarget("");
            setError("");
            setDialog("add");
          }}
        >
          <Link2 /> {tr("添加手工关联")}
        </Button>
        <Button variant="ghost" size="sm" onClick={fit}>
          <Scan /> {tr("适应屏幕")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {graph.nodes.length} {tr("个关联节点")}
          {graph.truncated ? " · " + tr("仅显示局部结果") : ""}
        </span>
      </div>
      {selectedEdge && (
        <div className="note-semantic-selection">
          <span>
            {byId.get(selectedEdge.source)?.title} →{" "}
            {byId.get(selectedEdge.target)?.title} ·{" "}
            {tr("手工关联，不改变目录")}
          </span>
          <Button
            variant="destructive"
            size="sm"
            disabled={
              locked ||
              !!(
                byId.get(selectedEdge.source) as Extract<
                  Resource,
                  { kind: "note" }
                >
              )?.pageStyle?.locked
            }
            onClick={() => {
              setRemove(selectedEdge);
              setError("");
              setDialog("delete");
            }}
          >
            <Trash2 /> {tr("移除手工关联")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelected(undefined)}
          >
            {tr("取消")}
          </Button>
        </div>
      )}
      <div className="note-semantic-viewport" ref={viewport}>
        <div
          className="note-semantic-world"
          style={{ width: layout.width * zoom, height: layout.height * zoom }}
        >
          <div
            className="note-semantic-inner"
            style={{
              width: layout.width,
              height: layout.height,
              transform: "scale(" + zoom + ")",
              left: "max(0px, calc(50% - " + (layout.width * zoom) / 2 + "px))",
              top: "max(0px, calc(50% - " + (layout.height * zoom) / 2 + "px))",
            }}
          >
            <svg
              className="note-semantic-edges"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="note-rel-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M0 0 L10 5 L0 10 Z" fill="#3974ed" />
                </marker>
              </defs>
              {graph.edges.map((edge, i) => {
                const a = layout.positions.get(edge.source),
                  b = layout.positions.get(edge.target);
                if (!a || !b) return null;
                const right = a.x <= b.x;
                const x = a.x + (right ? W : 0),
                  y = a.y + H / 2,
                  ex = b.x + (right ? 0 : W),
                  ey = b.y + H / 2;
                const middle = a.x === b.x ? x + 65 : x + (ex - x) / 2;
                const manual = edge.kind === "manual";
                const d =
                  "M" +
                  x +
                  " " +
                  y +
                  " C" +
                  middle +
                  " " +
                  y +
                  " " +
                  middle +
                  " " +
                  ey +
                  " " +
                  ex +
                  " " +
                  ey;
                return (
                  <g key={edge.source + ":" + edge.target + ":" + i}>
                    {manual && (
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={18}
                        pointerEvents="stroke"
                        style={{ cursor: "pointer" }}
                        onClick={() => setSelected(edge)}
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={manual ? "#9b67e8" : "#3974ed"}
                      strokeWidth={
                        selectedEdge?.source === edge.source &&
                        selectedEdge?.target === edge.target &&
                        manual
                          ? 4
                          : 2
                      }
                      strokeDasharray={manual ? "7 5" : undefined}
                      markerEnd={!manual ? "url(#note-rel-arrow)" : undefined}
                      pointerEvents="none"
                    />
                  </g>
                );
              })}
            </svg>
            {graph.nodes.map((node) => {
              const p = layout.positions.get(node.id)!;
              const r = byId.get(node.id)!;
              const tags = noteTagIds(r, config)
                .slice(0, 2)
                .map((id) => tagPath(config.tags ?? [], id));
              return (
                <div
                  key={node.id}
                  className={
                    "note-semantic-card" + (!node.depth ? " center" : "")
                  }
                  style={{ left: p.x, top: p.y, width: W, height: H }}
                  data-note-relation-id={node.id}
                >
                  <button
                    type="button"
                    className="flex items-center gap-1.5 text-left w-full min-w-0"
                    onClick={() => jumpToNote(node.id)}
                  >
                    <FileText className="shrink-0" size={14} />
                    <strong className="truncate">
                      {node.title || tr("未命名")}
                    </strong>
                    <ArrowUpRight size={13} className="shrink-0 ml-auto" />
                  </button>
                  <small className="truncate text-muted-foreground">
                    {node.path || tr("根目录")}
                  </small>
                  <div className="flex gap-1 items-center justify-between">
                    <small className="truncate text-muted-foreground">
                      {!node.depth
                        ? tr("当前中心")
                        : tags.length
                          ? tags.map((t) => "#" + t).join(" · ")
                          : tr(node.depth === 1 ? "一跳邻居" : "两跳邻居")}
                    </small>
                    {!!node.depth && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={tr("设为中心") + " · " + node.title}
                        onClick={() => choose(node.id)}
                      >
                        <Network />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {!graph.nodes.length && (
              <p className="p-4 text-sm text-muted-foreground">
                {tr("暂无笔记")}
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="note-map-toolbar text-xs">
        <span className="note-semantic-legend body">{tr("正文引用")}</span>
        <span className="note-semantic-legend manual">
          {tr("手工关联，不改变目录")}
        </span>
        {graph.edges
          .filter((e) => e.kind === "manual")
          .map((e) => (
            <Button
              size="xs"
              variant="ghost"
              key={e.source + ":" + e.target}
              onClick={() => setSelected(e)}
              aria-label={
                tr("选择手工关联") +
                " · " +
                byId.get(e.source)?.title +
                " → " +
                byId.get(e.target)?.title
              }
            >
              {byId.get(e.source)?.title} → {byId.get(e.target)?.title}
            </Button>
          ))}
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon-xs"
            variant="outline"
            aria-label={tr("缩小")}
            onClick={() => setZoom((v) => Math.max(0.35, v - 0.15))}
          >
            <Minus />
          </Button>
          {Math.round(zoom * 100)}%
          <Button
            size="icon-xs"
            variant="outline"
            aria-label={tr("放大")}
            onClick={() => setZoom((v) => Math.min(2, v + 0.15))}
          >
            <Plus />
          </Button>
        </div>
      </div>
      <Dialog
        open={!!dialog}
        onOpenChange={(open) => !open && !busy && setDialog(undefined)}
      >
        <DialogContent>
          <DialogTitle>
            {tr(dialog === "delete" ? "移除手工关联" : "添加手工关联")}
          </DialogTitle>
          <DialogDescription>{tr("手工关联，不改变目录")}</DialogDescription>
          {dialog === "add" ? (
            <>
              <strong>
                {centerNote?.title} →{" "}
                {target ? byId.get(target)?.title : tr("选择目标笔记")}
              </strong>
              <NoteSelect
                candidates={candidates.filter(
                  (c) =>
                    c.note.id !== center &&
                    !(
                      isOrdinaryNote(centerNote) &&
                      centerNote.noteRelations?.includes(c.note.id)
                    ),
                )}
                label={tr("选择目标笔记")}
                select={setTarget}
              />
            </>
          ) : (
            <p>
              {byId.get(remove?.source ?? "")?.title} →{" "}
              {byId.get(remove?.target ?? "")?.title}
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setDialog(undefined)}
            >
              {tr("取消")}
            </Button>
            <Button
              variant={dialog === "delete" ? "destructive" : "default"}
              disabled={busy || (dialog === "add" ? !target : !remove)}
              onClick={() => void change(dialog === "add")}
            >
              {tr(dialog === "delete" ? "确认移除" : "确认添加")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
