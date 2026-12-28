import {PageIcon} from "./PageIcon";
import { useContext, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  ArrowUpRight,
  Link2,
  Network,
  ArrowLeft,
} from "lucide-react";
import {
  noteTargets,
  noteBlockTargets,
  noteConnections,
  isOrdinaryNote,
  libraryPath,
  visibleNoteIds,
  findNoteBlock,
  type Resource,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { tr } from "./i18n";
import "./note-links.css";

export type WikiChoice = {
  target: string;
  targetBlock?: string;
  label: string;
};
export type WikiPosition = {
  from: number;
  to: number;
  query: string;
  x: number;
  y: number;
  above?: boolean;
};
export function wikiRange(editor: import("@tiptap/react").Editor) {
  const { empty, $from } = editor.state.selection;
  if (!empty || $from.parent.type.name === "codeBlock") return;
  const prefix = $from.parent.textBetween(0, $from.parentOffset, "", (leaf) =>
    leaf.type.name === "hardBreak" ? "\n" : "\ufffc",
  );
  const match = prefix.match(/\[\[([^\[\]\n]{0,100})$/);
  if (match)
    return {
      from: $from.pos - match[0].length,
      to: $from.pos,
      query: match[1],
    };
}
export const noteHref = (id: string, block?: string) =>
  id + (block ? "/block/" + block : "");
export function jumpToNote(id: string, block?: string) {
  location.hash = noteHref(id, block);
}

export function WikiPicker({
  resources,
  exclude,
  position,
  selected,
  blockTarget,
  setBlockTarget,
  select,
  index,
  setIndex,
}: {
  resources: Resource[];
  exclude: string;
  position: WikiPosition;
  selected: (choice: WikiChoice) => void;
  blockTarget?: string;
  setBlockTarget: (target?: string) => void;
  select: (index: number) => void;
  index: number;
  setIndex: (index: number) => void;
}) {
  const choices = noteTargets(resources, position.query, exclude);
  const target = choices.find((c) => c.note.id === blockTarget)?.note;
  const blocks = target ? noteBlockTargets(target) : [];
  return (
    <div
      className="wiki-picker"
      style={{
        left: position.x,
        ...(position.above
          ? { bottom: Math.max(8, innerHeight - position.y) }
          : { top: position.y }),
      }}
      data-testid="wiki-picker"
      aria-label={tr("链接笔记")}
    >
      <div className="wiki-picker-head">
        {target && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={tr("返回笔记选择")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setBlockTarget(undefined);
              setIndex(0);
            }}
          >
            <ArrowLeft />
          </Button>
        )}
        <span>
          {target ? target.title + " · " + tr("选择内容块") : tr("选择笔记")}
        </span>
        <kbd>Esc</kbd>
      </div>
      {target ? (
        <div
          role="listbox"
          aria-label={tr("选择内容块")}
          className="wiki-picker-results"
        >
          {!blocks.length && (
            <p className="p-2 text-xs text-muted-foreground">
              {tr("暂无可引用内容块")}
            </p>
          )}
          {blocks.map((b, i) => (
            <Button
              key={b.id}
              role="option"
              aria-selected={i === index}
              variant="ghost"
              className="wiki-option"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                selected({
                  target: target.id,
                  targetBlock: b.id,
                  label: target.title + " · " + b.title.slice(0, 48),
                })
              }
            >
              <span className="truncate"># {b.title}</span>
            </Button>
          ))}
        </div>
      ) : (
        <div
          role="listbox"
          aria-label={tr("选择笔记")}
          className="wiki-picker-results"
        >
          {!choices.length && (
            <p className="p-2 text-xs text-muted-foreground">{tr("无结果")}</p>
          )}
          {choices.map(({ note, path, alias }, i) => (
            <div
              key={note.id}
              className={"wiki-row" + (i === index ? " active" : "")}
            >
              <Button
                variant="ghost"
                role="option"
                aria-selected={i === index}
                className="wiki-option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  selected({
                    target: note.id,
                    label: note.title || tr("未命名"),
                  })
                }
              >
                <PageIcon item={note} size={14} fallback={<FileText size={14} className="shrink-0 text-muted-foreground"/>}/>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-medium">
                    {note.title || tr("未命名")}
                  </span>
                  <small className="block truncate text-muted-foreground">
                    {path || tr("根目录")}
                    {alias ? " · " + tr("别名") + "：" + alias : ""} ·{" "}
                    {note.id.slice(-8)}
                  </small>
                </span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("选择内容块") + " · " + note.title}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  select(i);
                  setBlockTarget(note.id);
                  setIndex(0);
                }}
              >
                <ChevronRight />
              </Button>
            </div>
          ))}
        </div>
      )}
      <small className="wiki-picker-foot">
        ↑↓ {tr("选择")} · → {tr("选择内容块")} · Enter {tr("插入")} · Esc{" "}
        {tr("关闭")}
      </small>
    </div>
  );
}

export function NoteRelationships({
  note,
  expanded,
  setExpanded,
}: {
  note: Extract<Resource, { kind: "note" }>;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
}) {
  const { items, all, guest, open } = useContext(Workspace);
  const [tab, setTab] = useState("incoming");
  const [limit, setLimit] = useState(30);
  const relevant = useMemo(
    () =>
      expanded && !guest && isOrdinaryNote(note)
        ? noteConnections(all, note.id)
        : undefined,
    [all, note.id, expanded, guest],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const visible = useMemo(() => visibleNoteIds(all), [all]);
  if (guest || !isOrdinaryNote(note)) return null;
  const tableBacks = expanded
    ? items.filter(
        (r) =>
          r.kind === "table" &&
          r.rows.some((row) => Object.values(row.cells).includes(note.id)),
      )
    : [];
  return (
    <section
      id="note-relationships"
      className="luma-note-relationships"
      aria-label={tr("笔记关系")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          aria-label={tr("展开笔记关系")}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />} {tr("笔记关系")}
        </Button>
        {expanded && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              location.hash = "/note-map/relationships/" + note.id;
            }}
          >
            <Network /> {tr("局部关系图")}
          </Button>
        )}
      </div>
      {expanded && relevant && (
        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v);
            setLimit(30);
          }}
          className="min-w-0"
        >
          <TabsList className="max-w-full">
            <TabsTrigger value="outgoing">
              {tr("出链")} ({relevant.outgoing.length})
            </TabsTrigger>
            <TabsTrigger value="incoming">
              {tr("反链")} ({relevant.incoming.length + tableBacks.length})
            </TabsTrigger>
            <TabsTrigger value="mentions">
              {tr("未链接提及")} ({relevant.mentions.length})
            </TabsTrigger>
          </TabsList>
          {(["outgoing", "incoming", "mentions"] as const).map((direction) => (
            <TabsContent value={direction} key={direction}>
              <div className="grid gap-1.5">
                {relevant[direction].slice(0, limit).map((e, i) => {
                  const outbound = direction === "outgoing" && "target" in e;
                  const id = outbound ? e.target : e.source;
                  const source = byId.get(id);
                  const available =
                    isOrdinaryNote(source) && visible.has(source.id);
                  const block = outbound
                    ? e.targetBlock
                    : "sourceBlock" in e
                      ? e.sourceBlock
                      : "blockId" in e
                        ? e.blockId
                        : undefined;
                  return (
                    <button
                      key={id + ":" + i}
                      type="button"
                      className="note-relation-row"
                      disabled={!available}
                      onClick={() =>
                        jumpToNote(
                          id,
                          available && block && findNoteBlock(source, block)
                            ? block
                            : undefined,
                        )
                      }
                    >
                      <span className="flex gap-2 items-center min-w-0">
                        <PageIcon item={available?source:undefined} size={14} fallback={<FileText size={14} className="shrink-0" />}/>
                        <strong className="truncate">
                          {available
                            ? source.title || tr("未命名")
                            : tr("引用不可用")}
                        </strong>
                        {available && (
                          <small className="truncate text-muted-foreground">
                            {libraryPath(source, byId)}
                          </small>
                        )}
                        <ArrowUpRight className="ml-auto shrink-0" size={14} />
                      </span>
                      <span className="text-muted-foreground text-xs line-clamp-2">
                        {direction === "mentions" && "matched" in e
                          ? e.matched + " · " + e.text
                          : "context" in e
                            ? e.context ||
                              (e.kind === "manual" ? tr("手工关联") : e.text)
                            : e.text}
                      </span>
                    </button>
                  );
                })}
                {direction === "incoming" &&
                  tableBacks.map((r) => (
                    <Button
                      key={r.id}
                      variant="outline"
                      className="justify-start"
                      onClick={() => open(r)}
                    >
                      <PageIcon item={r} fallback={<Link2 />}/> {r.title}
                    </Button>
                  ))}
                {!relevant[direction].length &&
                  !(direction === "incoming" && tableBacks.length) && (
                    <p className="p-2 text-xs text-muted-foreground">
                      {tr("暂无关系")}
                    </p>
                  )}
                {relevant[direction].length > limit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setLimit((v) => v + 30)}
                  >
                    {tr("加载更多")}
                  </Button>
                )}
              </div>
            </TabsContent>
          ))}
          <small className="text-xs text-muted-foreground">
            {tr("未链接提及仅供查看，不修改原文。")}
          </small>
        </Tabs>
      )}
    </section>
  );
}
