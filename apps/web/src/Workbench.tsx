import {PageIcon} from "./PageIcon";
import { Ellipsis } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { tr } from "./i18n";
import { useState, useMemo, useContext } from "react";
import {
  HOME_BOARD_ID,
  boardRows,
  digest,
  boardSchema,
  publicBoard,
  cellWire,
  primaryField,
  initialFields,
  plainText,
  remindersOf,
  type Resource,
  type Board,
  type BoardRow,
  type SheetResource,
  type Tile,
  type NoteResource,
} from "@luma/contracts";
import { Workspace } from "./References";
import { create } from "./data";
import { recentIds } from "./recentCache";
import { prefix } from "./spaces";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { templates, template } from "./boardModel";
import BoardAI from "./BoardAI";
import Settings from "./BoardSettings";
import { LinkSettings } from "./LinkSettings";
import BoardCanvas from "./BoardCanvas";
function Quick({ target }: { target?: Resource }) {
  const [v, set] = useState(""),
    [msg, notify] = useState("");
  const { save } = useContext(Workspace);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!target || !v.trim()) return;
        try {
          let ok;
          if (target.kind === "table") {
            const row = {
              id: crypto.randomUUID(),
              cells: { [primaryField(target).id]: v.trim() },
            };
            ok = await save(
              { ...target, rows: [...target.rows, row] },
              { op: "insert", row },
            );
          } else if (
            target.kind === "note" &&
            !target.pageStyle?.locked &&
            !target.pageStyle?.board
          ) {
            ok = await save(
              {
                ...target,
                doc: {
                  ...target.doc,
                  content: [
                    ...(target.doc.content ?? []),
                    {
                      type: "paragraph",
                      attrs: { block_id: crypto.randomUUID() },
                      content: [{ type: "text", text: v.trim() }],
                    },
                  ],
                },
              },
              { op: "command", label: tr("快速记录") },
            );
          }
          if (ok) {
            set("");
            notify(tr("已保存"));
          } else notify(tr("未写入，请检查目标与字段要求"));
        } catch {
          notify(tr("无法写入，请检查目标"));
        }
      }}
    >
      <textarea
        placeholder={
          target
            ? tr("写入") + " " + target.title
            : tr("编辑布局，选择目标笔记或表格")
        }
        value={v}
        onChange={(e) => set(e.target.value)}
      />
      <Button disabled={!target || !v.trim()}>{tr("保存记录")}</Button> {msg}
    </form>
  );
}
export default function Workbench({
  page,
  icon,
  title,
  insert,
}: {
  page: NoteResource;
  icon?: React.ReactNode;
  title?: React.ReactNode;
  insert: (r: Resource) => void;
}) {
  const { items, save, open, ready } = useContext(Workspace);
  const tables = items.filter((r): r is SheetResource => r.kind === "table");
  const boards = items.filter((r) => r.kind === "note" && r.pageStyle?.board);
  const base = useMemo(
    () => page.pageStyle?.board ?? template(0, tables),
    [page, ready, items],
  );
  const [draft, set] = useState<Board>(),
    [back, undo] = useState<Board[]>([]),
    [ahead, redo] = useState<Board[]>([]),
    [mode, dialog] = useState(""),
    [version, track] = useState(0),
    [error, warn] = useState(""),
    [preview, show] = useState(false);
  const board = draft ?? base;
  const config = useMemo(
    () => (preview ? publicBoard(board) : board),
    [board, preview],
  );
  const rows = useMemo(
    () => boardRows(config, items, preview),
    [config, items, preview],
  );
  const recent = recentIds(prefix);
  function change(b: Board) {
    const result = boardSchema.safeParse(b);
    if (!result.success)
      return warn(tr("请检查配置，最多 40 个组件和 10 个数据源"));
    warn("");
    dialog("");
    if (!draft) track(page.revision);
    undo([...back.slice(-39), board]);
    redo([]);
    set(result.data);
  }
  function exit() {
    set(undefined);
    undo([]);
    redo([]);
    warn("");
  }
  function make(title: string, b: Board) {
    const n = create("note", null, title);
    if (n.kind !== "note") return;
    n.pageStyle = { fullWidth: true, board: b };
    insert(n);
  }
  async function finish() {
    if (!draft) return;
    if (version !== page.revision || page.pageStyle?.locked)
      return warn(tr("页面已变化，请取消后重新编辑"));
    if (digest(base) === digest(draft)) return exit();
    const ok = await save(
      { ...page, pageStyle: { ...page.pageStyle, board: draft } },
      { op: "command", label: tr("更新工作台") },
    );
    if (ok) exit();
  }
  function patch(t: Tile, p: Partial<Tile>) {
    change({
      ...board,
      tiles: board.tiles.map((v) => (v === t ? { ...v, ...p } : v)),
    });
  }
  function record(r: BoardRow) {
    const target = tables.find((t) => t.id === r.table);
    if (target) {
      sessionStorage.setItem(prefix + "reminder-row:" + r.table, r.id);
      open(target);
    }
  }
  function toggle(r: BoardRow) {
    const s = board.sources.find((s) => s.table === r.table),
      raw = tables.find((t) => t.id === r.table);
    if (!s?.status || !raw) return;
    const t = raw,
      f = (t.fields ?? initialFields).find((f) => f.id === s.status);
    if (
      t.views?.find((v) => v.id === s.view)?.readOnly ||
      !f ||
      !["choice", "check"].includes(f.type)
    )
      return warn(tr("该视图或状态字段不可编辑"));
    const value =
      f.type === "check"
        ? r.done
          ? ""
          : "1"
        : ((r.done ? s.pending : s.done) ??
          f.options?.find(
            (_, i) =>
              f.statusGroups &&
              f.statusGroups[i] === (r.done ? "todo" : "done"),
          ));
    if (
      value === undefined ||
      (f.type === "choice" && !f.options?.includes(value))
    )
      return warn(tr("请先设置完成和取消完成的字段值"));
    const next = {
      ...t,
      rows: t.rows.map((x) =>
        x.id === r.id
          ? { ...x, cells: { ...x.cells, [f.id]: cellWire(f, value) } }
          : x,
      ),
    };
    save(next, { op: "command", label: tr("工作台更新任务") });
  }
  function extra(t: Tile) {
    const target = items.find((r) => r.id === t.target);
    const url = t.body?.match(/^https:\/\//i) ? t.body : "";
    const link = (r: Resource) => (
      <button className="wb-line" key={r.id} onClick={() => open(r)}>
        <span className="flex gap-2 items-center min-w-0"><PageIcon item={r}/>{r.title || tr("未命名")}</span>
        <span>↗</span>
      </button>
    );
    switch (t.type) {
      case "links":
        return (
          <div className="wb-tools">
            <button onClick={() => insert(create("note", null, ""))}>
              {tr("＋ 新建笔记") + " "}
            </button>
            <button onClick={() => insert(create("table", null, ""))}>
              {tr("＋ 新建表格") + " "}
            </button>
            {target && link(target)}
            {url && (
              <a href={url} target="_blank" rel="noreferrer">
                {t.title} ↗
              </a>
            )}
          </div>
        );
      case "quick":
        return <Quick target={target} />;
      case "favorites":
        return items.some((r) => r.favorite)
          ? items.filter((r) => r.favorite).map(link)
          : tr("收藏页面后会出现在这里");
      case "recent":
        return recent
          .filter((id) => id !== page.id)
          .map((id) => items.find((r) => r.id === id))
          .map((r) => r && link(r));
      case "inbox":
        return items.flatMap((r) =>
          remindersOf(r)
            .filter((m) => !m.archived)
            .map((m) => (
              <button
                className="wb-line"
                key={r.id + m.id}
                onClick={() => open(r)}
              >
                {m.title}
                <small>{new Date(m.due).toLocaleString()}</small>
              </button>
            )),
        );
      case "note":
        return target?.kind === "note" ? (
          <>
            {link(target)}
            <div style={{ whiteSpace: "pre-wrap" }}>
              {plainText(
                t.block
                  ? (target.doc.content?.find(
                      (n) => n.attrs?.block_id === t.block,
                    ) ?? { type: "paragraph" })
                  : target.doc,
              )}
            </div>
          </>
        ) : (
          tr("请选择笔记")
        );
      case "image":
        return (
          url && <img src={url} referrerPolicy="no-referrer" alt={t.title} />
        );
      case "web":
        return (
          url && (
            <iframe
              title={t.title}
              width="100%"
              height="100%"
              sandbox=""
              src={url}
              referrerPolicy="no-referrer"
            />
          )
        );
      case "button":
        return target?.kind === "table" &&
          target.workflows?.some(
            (f) => f.id === t.flow && f.enabled && f.live?.trigger === "manual",
          )
          ? target.rows.map((r) => (
              <button
                className="wb-line"
                key={r.id}
                onClick={() => {
                  if (confirm(tr("确认运行") + " " + t.title + "？"))
                    save(target, {
                      op: "command",
                      label: t.title,
                      runFlow: t.flow,
                      runRecord: r.id,
                    });
                }}
              >
                {r.cells[primaryField(target).id]} {tr("· 运行") + " "}
              </button>
            ))
          : tr("请选择已启用的手动工作流");
    }
  }
  const current = page.id === HOME_BOARD_ID ? "/desk" : page.id;
  const browsing = !draft && !preview;
  const heading = (
    <h1>
      {icon}
      {title ?? <span className="truncate">{tr("我的首页")}</span>}
    </h1>
  );
  return (
    <Tabs
      className="wb block"
      value={current}
      onValueChange={(value) => {
        if (value === "/desk") location.hash = "/desk";
        else {
          const target = boards.find((b) => b.id === value);
          if (target) open(target);
        }
      }}
    >
      {!browsing && heading}
      <div className={browsing ? "wb-tools wb-browse" : "wb-tools wb-top"}>
        {preview ? (
          <>
            <b>{tr("访客预览")}</b>
            <button onClick={() => show(false)}>{tr("退出预览")}</button>
          </>
        ) : draft ? (
          <>
            <Button onClick={() => dialog("add")}>{tr("＋ 添加组件")}</Button>
            <button onClick={() => dialog("sources")}>{tr("数据源")}</button>
            <LinkSettings
              board
              sources={board.tiles
                .filter((t) =>
                  [
                    "map",
                    "calendar",
                    "filter",
                    "tasks",
                    "metric",
                    "list",
                    "bar",
                    "line",
                    "pie",
                    "rank",
                    "pivot",
                    "timeline",
                  ].includes(t.type),
                )
                .map((t) => ({
                  ...t,
                  table: "board",
                  fields: [],
                  kind: t.type,
                }))}
              value={board.linkage}
              save={(linkage) => change({ ...board, linkage })}
            />
            <BoardAI
              title={page.title || tr("默认首页")}
              board={board}
              apply={change}
            />
            <button
              disabled={!back.length}
              onClick={() => {
                redo([...ahead, board]);
                set(back.at(-1));
                undo(back.slice(0, -1));
              }}
            >
              {tr("撤销") + " "}
            </button>
            <button
              disabled={!ahead.length}
              onClick={() => {
                undo([...back, board]);
                set(ahead.at(-1));
                redo(ahead.slice(0, -1));
              }}
            >
              {tr("重做") + " "}
            </button>
            <button onClick={() => dialog("share")}>{tr("公开范围")}</button>
            <button
              onClick={() =>
                change({ ...board, tiles: template(0, tables).tiles })
              }
            >
              {tr("恢复默认布局") + " "}
            </button>
            <button onClick={exit}>{tr("取消")}</button>
            <Button onClick={finish}>{tr("完成")}</Button>
          </>
        ) : (
          <>
            {heading}
            <button onClick={() => show(true)}>{tr("访客预览")}</button>
            <Button
              disabled={!ready || page.pageStyle?.locked}
              onClick={() => {
                track(page.revision);
                set(board);
              }}
            >
              {tr("编辑布局") + " "}
            </Button>
          </>
        )}
      </div>
      {browsing && (
        <div className="wb-switch">
          <TabsList aria-label={tr("切换工作台")}>
            <TabsTrigger value="/desk"><PageIcon item={items.find(x=>x.id===HOME_BOARD_ID)}/>{tr("默认首页")}</TabsTrigger>
            {boards.map((b) => (
              <TabsTrigger key={b.id} value={b.id}>
                <PageIcon item={b}/>{b.title.trim() || tr("未命名笔记")}
              </TabsTrigger>
            ))}
          </TabsList>
          <Button
            variant="ghost"
            size="sm"
            className="border border-dashed border-border text-muted-foreground"
            onClick={() => dialog("new")}
          >
            {tr("＋ 新建工作台")}
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {draft && <p>{tr("拖动标题调整顺序，拖动右下角调整大小。") + " "}</p>}
      {!board.sources.length && draft && (
        <small>{tr("编辑布局 → 数据源，选择表格并设置字段映射。")}</small>
      )}
      <TabsContent value={current}>
        <BoardCanvas
          key={String(preview)}
          board={config}
          rows={rows}
          notes={
            items.filter((r) => r.kind === "note" && !r.pageStyle?.board).length
          }
          open={preview ? undefined : record}
          toggle={preview || draft ? undefined : toggle}
          extra={preview ? undefined : extra}
          move={
            draft
              ? (id, target) => {
                  const tiles = board.tiles.slice(),
                    from = tiles.findIndex((t) => t.id === id),
                    to = tiles.findIndex((t) => t.id === target);
                  if (from >= 0 && from !== to) {
                    tiles.splice(to, 0, tiles.splice(from, 1)[0]);
                    change({ ...board, tiles });
                  }
                }
              : undefined
          }
          resize={draft ? (t, w, h) => patch(t, { w, h }) : undefined}
          edit={
            draft
              ? (t) => (
                  <>
                    <button onClick={() => dialog(t.id)}>{tr("设置")}</button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={tr("操作") + " " + t.title}
                        render={<Button variant="ghost" size="icon-xs" />}
                      >
                        <Ellipsis size={16} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {([-1, 1] as const).map((step) => {
                          const i = board.tiles.indexOf(t),
                            j = i + step;
                          return (
                            <DropdownMenuItem
                              key={step}
                              disabled={!board.tiles[j]}
                              onClick={() => {
                                const tiles = board.tiles.slice();
                                [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
                                change({ ...board, tiles });
                              }}
                            >
                              {step === -1 ? tr("前移") : tr("后移")}
                            </DropdownMenuItem>
                          );
                        })}
                        <DropdownMenuItem
                          onClick={() =>
                            change({
                              ...board,
                              tiles: [
                                ...board.tiles,
                                { ...t, id: crypto.randomUUID() },
                              ],
                            })
                          }
                        >
                          {tr("复制")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => patch(t, { hidden: !t.hidden })}
                        >
                          {t.hidden ? tr("显示") : tr("隐藏")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() =>
                            change({
                              ...board,
                              tiles: board.tiles.filter((x) => x !== t),
                            })
                          }
                        >
                          {tr("删除")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )
              : undefined
          }
        />
      </TabsContent>
      <Dialog
        open={mode === "new"}
        onOpenChange={(open) => !open && dialog("")}
      >
        <DialogContent>
          <DialogTitle>{tr("新建工作台")}</DialogTitle>
          {templates.map((name, i) => (
            <Button
              key={name}
              variant="outline"
              onClick={() => {
                dialog("");
                make(name, template(i, tables));
              }}
            >
              {name}
            </Button>
          ))}
        </DialogContent>
      </Dialog>
      {mode && mode !== "new" && (
        <Settings
          board={board}
          mode={mode}
          items={items}
          close={() => dialog("")}
          save={change}
        />
      )}
    </Tabs>
  );
}
